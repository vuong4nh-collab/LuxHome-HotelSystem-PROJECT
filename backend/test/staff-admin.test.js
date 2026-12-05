'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const staffRoutes = require('../src/modules/staff/staff.routes');
const auditRoutes = require('../src/modules/audit/audit.routes');
const roomRoutes = require('../src/modules/rooms/rooms.routes');
const serviceRoutes = require('../src/modules/services/services.routes');
const {
  sequelize,
  User,
  Role,
  AuthRefreshSession,
  AuditLog,
} = require('../src/models');
const {
  createStaff,
  updateStaff,
  updateStaffStatus,
  resetStaffPassword,
} = require('../src/modules/staff/staff.controller');

const makeRes = () => {
  const res = {};
  res.status = (status) => { res.statusCode = status; return res; };
  res.json = (body) => { res.body = body; };
  return res;
};

const makeTransaction = () => ({
  LOCK: { UPDATE: 'UPDATE' },
  finished: false,
  async commit() { this.finished = 'commit'; },
  async rollback() { this.finished = 'rollback'; },
});

test('staff management routes require Admin and deny Customer/Receptionist', () => {
  const guard = staffRoutes.stack[1].handle;
  for (const role of ['Customer', 'Receptionist']) {
    let status;
    let passed = false;
    guard(
      { user: { role: { name: role } } },
      { status(value) { status = value; return this; }, json() {} },
      () => { passed = true; }
    );
    assert.equal(status, 403);
    assert.equal(passed, false);
  }

  const protectedRoutes = [
    { router: roomRoutes, path: '/types/:id/price', method: 'patch' },
    { router: serviceRoutes, path: '/:id/price', method: 'patch' },
  ];
  for (const { router, path, method } of protectedRoutes) {
    const layer = router.stack.find((entry) => entry.route?.path === path && entry.route.methods[method]);
    assert.ok(layer, `${method.toUpperCase()} ${path} must exist`);
    for (const role of ['Customer', 'Receptionist']) {
      let status;
      layer.route.stack[0].handle(
        { user: { role: { name: role } } },
        { status(value) { status = value; return this; }, json() {} },
        () => assert.fail(`${role} must not reach the protected handler`)
      );
      assert.equal(status, 403);
    }
  }

  const auditMethods = auditRoutes.stack
    .filter((entry) => entry.route)
    .flatMap((entry) => Object.keys(entry.route.methods));
  assert.deepEqual(auditMethods, ['get']);
  const auditGuard = auditRoutes.stack[1].handle;
  for (const role of ['Customer', 'Receptionist']) {
    let status;
    auditGuard(
      { user: { role: { name: role } } },
      { status(value) { status = value; return this; }, json() {} },
      () => assert.fail(`${role} must not read audit logs`)
    );
    assert.equal(status, 403);
  }
});

test('staff creation rejects Customer role and ignores injected fields', async () => {
  const originals = {
    transaction: sequelize.transaction,
    roleFindOne: Role.findOne,
    userCreate: User.create,
    auditCreate: AuditLog.create,
  };
  const transaction = makeTransaction();
  let created;
  let audit;
  sequelize.transaction = async () => transaction;
  Role.findOne = async ({ where }) => ({ id: where.name === 'Admin' ? 1 : 2, name: where.name });
  User.create = async (data) => {
    created = data;
    return { id: 8, ...data, last_login: null };
  };
  AuditLog.create = async (entry) => { audit = entry; return { id: 1 }; };

  try {
    let invalidRoleError;
    await createStaff({
      body: { full_name: 'Guest', email: 'guest@example.com', role: 'Customer' },
      user: { id: 1, role: { name: 'Admin' } },
    }, makeRes(), (error) => { invalidRoleError = error; });
    assert.equal(invalidRoleError.statusCode, 400);
    assert.equal(created, undefined);
    assert.equal(transaction.finished, 'rollback');

    const successTransaction = makeTransaction();
    sequelize.transaction = async () => successTransaction;
    const res = makeRes();
    await createStaff({
      body: {
        full_name: 'New Staff',
        email: '  Staff@Example.com ',
        phone: '0912345678',
        role: 'Receptionist',
        password_hash: 'attacker-value',
        is_active: false,
      },
      user: { id: 1, role: { name: 'Admin' } },
      ip: '127.0.0.1',
    }, res, (error) => { throw error; });

    assert.equal(res.statusCode, 201);
    assert.equal(created.email, 'staff@example.com');
    assert.equal(created.is_active, true);
    assert.equal(created.must_change_password, true);
    assert.notEqual(created.password_hash, 'attacker-value');
    assert.equal(await bcrypt.compare(res.body.data.temporary_password, created.password_hash), true);
    assert.equal(successTransaction.finished, 'commit');
    assert.equal(audit.actor_role, 'Admin');
    assert.equal(audit.new_value.role, 'Receptionist');
    assert.equal(JSON.stringify(audit).includes(res.body.data.temporary_password), false);
  } finally {
    sequelize.transaction = originals.transaction;
    Role.findOne = originals.roleFindOne;
    User.create = originals.userCreate;
    AuditLog.create = originals.auditCreate;
  }
});

test('staff update rejects password and other non-whitelisted fields', async () => {
  const originals = {
    transaction: sequelize.transaction,
    userFindByPk: User.findByPk,
    roleFindByPk: Role.findByPk,
  };
  const transaction = makeTransaction();
  sequelize.transaction = async () => transaction;
  User.findByPk = async () => ({ id: 7, role_id: 2, is_active: true });
  Role.findByPk = async () => ({ id: 2, name: 'Receptionist' });

  try {
    let caughtError;
    await updateStaff({
      params: { id: '7' },
      body: { password_hash: 'not-allowed' },
      user: { id: 1, role: { name: 'Admin' } },
    }, makeRes(), (error) => { caughtError = error; });

    assert.equal(caughtError.statusCode, 400);
    assert.equal(transaction.finished, 'rollback');
  } finally {
    sequelize.transaction = originals.transaction;
    User.findByPk = originals.userFindByPk;
    Role.findByPk = originals.roleFindByPk;
  }
});

test('Admin cannot disable their own account or the last active Admin', async () => {
  const originals = {
    transaction: sequelize.transaction,
    userFindByPk: User.findByPk,
    roleFindByPk: Role.findByPk,
    roleFindOne: Role.findOne,
    userFindAll: User.findAll,
  };
  const target = { id: 1, role_id: 1, is_active: true };
  const role = { id: 1, name: 'Admin' };
  sequelize.transaction = async () => makeTransaction();
  User.findByPk = async () => target;
  Role.findByPk = async () => role;
  Role.findOne = async () => role;
  User.findAll = async () => [{ id: 1 }];

  try {
    let selfError;
    await updateStaffStatus({
      params: { id: '1' },
      body: { is_active: false },
      user: { id: 1, role: { name: 'Admin' } },
    }, makeRes(), (error) => { selfError = error; });
    assert.equal(selfError.code, 'SELF_DEACTIVATION_BLOCKED');

    let lastAdminError;
    await updateStaffStatus({
      params: { id: '2' },
      body: { is_active: false },
      user: { id: 9, role: { name: 'Admin' } },
    }, makeRes(), (error) => { lastAdminError = error; });
    assert.equal(lastAdminError.code, 'LAST_ADMIN_REQUIRED');
  } finally {
    sequelize.transaction = originals.transaction;
    User.findByPk = originals.userFindByPk;
    Role.findByPk = originals.roleFindByPk;
    Role.findOne = originals.roleFindOne;
    User.findAll = originals.userFindAll;
  }
});

test('password reset revokes sessions and returns a one-time temporary password without auditing it', async () => {
  const originals = {
    transaction: sequelize.transaction,
    userFindByPk: User.findByPk,
    roleFindByPk: Role.findByPk,
    sessionUpdate: AuthRefreshSession.update,
    auditCreate: AuditLog.create,
  };
  const transaction = makeTransaction();
  const target = {
    id: 9,
    role_id: 2,
    email: 'staff@example.com',
    must_change_password: false,
    password_hash: 'old-hash',
    async update(values) { Object.assign(this, values); },
  };
  let revoked = false;
  let audit;
  sequelize.transaction = async () => transaction;
  User.findByPk = async () => target;
  Role.findByPk = async () => ({ id: 2, name: 'Receptionist' });
  AuthRefreshSession.update = async (values, options) => {
    revoked = values.revoked_at instanceof Date && options.where.user_id === target.id;
  };
  AuditLog.create = async (entry) => { audit = entry; return { id: 1 }; };

  try {
    const res = makeRes();
    await resetStaffPassword({
      params: { id: '9' },
      body: {},
      user: { id: 1, role: { name: 'Admin' } },
      ip: '127.0.0.1',
    }, res, (error) => { throw error; });

    assert.equal(res.body.success, true);
    assert.equal(target.must_change_password, true);
    assert.equal(await bcrypt.compare(res.body.data.temporary_password, target.password_hash), true);
    assert.equal(revoked, true);
    assert.equal(transaction.finished, 'commit');
    assert.equal(JSON.stringify(audit).includes(res.body.data.temporary_password), false);
    assert.deepEqual(audit.new_value, { must_change_password: true });
  } finally {
    sequelize.transaction = originals.transaction;
    User.findByPk = originals.userFindByPk;
    Role.findByPk = originals.roleFindByPk;
    AuthRefreshSession.update = originals.sessionUpdate;
    AuditLog.create = originals.auditCreate;
  }
});
