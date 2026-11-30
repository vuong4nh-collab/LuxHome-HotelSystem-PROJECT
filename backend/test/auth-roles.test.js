const test = require('node:test');
const assert = require('node:assert/strict');
const { STAFF_ROLES, isStaffUser } = require('../src/middlewares/auth');

test('only Admin and Receptionist are staff roles', () => {
  assert.deepEqual(STAFF_ROLES, ['Admin', 'Receptionist']);
  assert.equal(isStaffUser({ role: { name: 'Admin' } }), true);
  assert.equal(isStaffUser({ role: { name: 'Receptionist' } }), true);
  assert.equal(isStaffUser({ role: { name: 'Customer' } }), false);
  assert.equal(isStaffUser({ role: { name: 'Manager' } }), false);
  assert.equal(isStaffUser(null), false);
});
