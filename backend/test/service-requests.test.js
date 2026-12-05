'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { canTransition, toOrderStatus } = require('../src/services/requestStatus');
const { validateServiceRequestInput } = require('../src/modules/service-requests/serviceRequests.validation');
const { createServiceRequestHandlers } = require('../src/modules/service-requests/serviceRequests.controller');
const { authorize } = require('../src/middlewares/auth');
const authController = require('../src/modules/auth/auth.controller');
const emailService = require('../src/services/email.service');
const { User, Role, Customer, AuthRefreshSession, EmailOtp } = require('../src/models');
const paymentsController = require('../src/modules/payments/payments.controller');
const paymentService = require('../src/modules/payments/payment.service');

const makeRes = () => {
  const cookies = {};
  const r = { _status: 200, _body: undefined, _cookies: cookies };
  r.status = (s) => { r._status = s; return r; };
  r.json = (b) => { r._body = b; return r; };
  r.cookie = (name, val) => { cookies[name] = val; };
  r.clearCookie = (name) => { delete cookies[name]; };
  return r;
};

const futureIso = (hoursAhead = 24) => new Date(Date.now() + hoursAhead * 3600 * 1000).toISOString();
const pastIso = (hoursAgo = 24) => new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString();

// ─── 1. State Machine ──────────────────────────────────────────────────────────
test('requestStatus: allows valid transitions and blocks invalid ones', () => {
  assert.equal(canTransition('requested', 'confirmed'), true);
  assert.equal(canTransition('requested', 'rejected'), true);
  assert.equal(canTransition('requested', 'cancelled'), true);
  assert.equal(canTransition('confirmed', 'completed'), true);
  assert.equal(canTransition('confirmed', 'cancelled'), true);

  assert.equal(canTransition('rejected', 'confirmed'), false);
  assert.equal(canTransition('cancelled', 'confirmed'), false);
  assert.equal(canTransition('completed', 'cancelled'), false);
  assert.equal(canTransition('requested', 'completed'), false);

  assert.equal(toOrderStatus('requested'), 'REQUESTED');
  assert.equal(toOrderStatus('rejected'), 'REJECTED');
  assert.equal(toOrderStatus('confirmed'), 'CONFIRMED');
});

// ─── 2. Input Validation ───────────────────────────────────────────────────────
test('validateServiceRequestInput: rejects past date, end_at <= start_at, missing people/pickup, invalid contact', () => {
  const tourSvc = { service_type: 'tour' };
  const carSvc = { service_type: 'car' };
  const validContact = { full_name: 'Nguyen Van A', email: 'a@example.com', phone: '0901234567' };

  const pastRes = validateServiceRequestInput(
    { start_at: pastIso(2), people_count: 2, contact: validContact },
    tourSvc
  );
  assert.ok(pastRes.errors.some((e) => /tương lai/i.test(e)));

  const badCarRange = validateServiceRequestInput(
    { start_at: futureIso(48), end_at: futureIso(24), pickup_location: 'Sân bay', contact: validContact },
    carSvc
  );
  assert.ok(badCarRange.errors.some((e) => /sau thời điểm nhận xe/i.test(e)));

  const missingPickup = validateServiceRequestInput(
    { start_at: futureIso(24), end_at: futureIso(48), pickup_location: '', contact: validContact },
    carSvc
  );
  assert.ok(missingPickup.errors.some((e) => /Địa điểm nhận xe/i.test(e)));

  const badPeople = validateServiceRequestInput(
    { start_at: futureIso(24), people_count: 0, contact: validContact },
    tourSvc
  );
  assert.ok(badPeople.errors.some((e) => /Số người/i.test(e)));

  const badEmailAndPhone = validateServiceRequestInput(
    { start_at: futureIso(24), people_count: 2, contact: { full_name: 'An', email: 'bad-email', phone: '123' } },
    tourSvc
  );
  assert.ok(badEmailAndPhone.errors.some((e) => /Email/i.test(e)));
  assert.ok(badEmailAndPhone.errors.some((e) => /Số điện thoại/i.test(e)));
});

// ─── 3. Guest Auto-Account Flow (new vs existing email) ────────────────────────
test('createServiceRequest: creates new account for new email and reuses existing account for known email', async () => {
  const usersByEmail = new Map();
  const customersByEmail = new Map();
  const createdOrders = [];
  const createdRequests = [];
  const sentEmails = [];

  const mockTransaction = {
    finished: false,
    async commit() { this.finished = true; },
    async rollback() { this.finished = true; },
  };

  const mockFindOrCreateGuest = async ({ full_name, email, phone }) => {
    const cleanEmail = email.toLowerCase();
    let user = usersByEmail.get(cleanEmail);
    if (!user) {
      user = { id: usersByEmail.size + 100, email: cleanEmail, full_name, phone, isNew: true };
      usersByEmail.set(cleanEmail, user);
    } else {
      user.isNew = false;
    }
    let customer = customersByEmail.get(cleanEmail);
    if (!customer) {
      customer = { id: customersByEmail.size + 200, user_id: user.id, email: cleanEmail, full_name, phone };
      customersByEmail.set(cleanEmail, customer);
    }
    return { user, customer };
  };

  const handlers = createServiceRequestHandlers({
    sequelize: { transaction: async () => mockTransaction },
    PartnerService: {
      findOne: async () => ({
        id: 1,
        partner_id: 10,
        service_type: 'tour',
        title: 'Tour Bà Nà Hills',
        price_from: 1250000,
        price_unit: 'người',
        partner: { id: 10, name: 'Đà Nẵng Discovery', cancel_policy: 'Hủy trước 24h miễn phí' },
      }),
    },
    Order: {
      create: async (data) => {
        const rec = { id: createdOrders.length + 1, ...data };
        createdOrders.push(rec);
        return rec;
      },
    },
    OrderItem: { create: async (data) => data },
    ServiceRequest: {
      create: async (data) => {
        const rec = { id: createdRequests.length + 50, ...data };
        createdRequests.push(rec);
        return rec;
      },
    },
    Notification: { create: async (data) => data },
    emailService: {
      sendServiceRequestReceived: async (payload) => {
        sentEmails.push(payload);
        return { sent: true };
      },
    },
    findOrCreateGuestCustomer: mockFindOrCreateGuest,
  });

  // 1st request with brand-new email
  const res1 = makeRes();
  await handlers.createServiceRequest(
    {
      body: {
        service_id: 1,
        start_at: futureIso(48),
        people_count: 3,
        pickup_location: 'Sảnh LuxHome',
        contact: { full_name: 'Khách Mới', email: 'newguest@example.com', phone: '0905123456' },
      },
    },
    res1,
    (err) => { throw err; }
  );

  assert.equal(res1._status, 201);
  assert.equal(res1._body.status, 'requested');
  assert.equal(createdOrders[0].user_id, 100);
  assert.equal(createdOrders[0].order_status, 'REQUESTED');
  assert.equal(createdOrders[0].payment_status, 'UNPAID');
  assert.equal(sentEmails.length, 1);

  // 2nd request with the same email -> reuses user 100
  const res2 = makeRes();
  await handlers.createServiceRequest(
    {
      body: {
        service_id: 1,
        start_at: futureIso(72),
        people_count: 2,
        contact: { full_name: 'Khách Mới', email: 'NEWGUEST@example.com', phone: '0905123456' },
      },
    },
    res2,
    (err) => { throw err; }
  );

  assert.equal(res2._status, 201);
  assert.equal(usersByEmail.size, 1);
  assert.equal(createdOrders[1].user_id, 100);
});

// ─── 4. Authorization & IDOR Protection ────────────────────────────────────────
test('IDOR & RBAC: customer cannot access other orders or staff/admin endpoints', async () => {
  const handlers = createServiceRequestHandlers({
    ServiceRequest: {
      findByPk: async () => ({
        id: 77,
        status: 'requested',
        order: { id: 10, user_id: 999, customer_id: 888, contact_email: 'other@example.com' },
      }),
    },
    Customer: { findOne: async () => ({ id: 42, user_id: 7 }) },
  });

  const res = makeRes();
  let capturedErr = null;
  await handlers.getMyServiceRequestById(
    { params: { id: 77 }, user: { id: 7, email: 'me@example.com', role: { name: 'Customer' } } },
    res,
    (err) => { capturedErr = err; }
  );
  assert.equal(capturedErr.statusCode, 403);

  // Customer blocked from staff route
  const staffGuard = authorize('Admin', 'Receptionist');
  const resStaff = makeRes();
  let staffNextCalled = false;
  staffGuard({ user: { id: 7, role: { name: 'Customer' } } }, resStaff, () => { staffNextCalled = true; });
  assert.equal(staffNextCalled, false);
  assert.equal(resStaff._status, 403);

  // Receptionist blocked from admin route
  const adminGuard = authorize('Admin');
  const resAdmin = makeRes();
  let adminNextCalled = false;
  adminGuard({ user: { id: 8, role: { name: 'Receptionist' } } }, resAdmin, () => { adminNextCalled = true; });
  assert.equal(adminNextCalled, false);
  assert.equal(resAdmin._status, 403);
});

// ─── 5. Staff Rejection Validation & Email + Invalid State Transition ──────────
test('updateServiceRequestStatus: requires reason on reject, sends email with reason, and blocks invalid transitions', async () => {
  const sentEmails = [];
  let currentSr = {
    id: 5,
    status: 'requested',
    staff_note: null,
    order: { id: 50, order_code: 'ORD-2026-TEST', contact_email: 'guest@example.com', contact_name: 'Lan', update: async () => {} },
    partner: { name: 'LuxDrive' },
    service: { title: 'Xe Fortuner 7 chỗ' },
    async update(patch) { Object.assign(this, patch); },
  };

  const handlers = createServiceRequestHandlers({
    ServiceRequest: { findByPk: async () => currentSr },
    emailService: {
      sendServiceRequestStatusChanged: async (payload) => {
        sentEmails.push(payload);
        return { sent: true };
      },
    },
  });

  // Reject without staff_note -> 400
  let missingNoteErr = null;
  await handlers.updateServiceRequestStatus(
    { params: { id: 5 }, body: { status: 'rejected', staff_note: '   ' }, user: { id: 2, role: { name: 'Receptionist' } } },
    makeRes(),
    (err) => { missingNoteErr = err; }
  );
  assert.equal(missingNoteErr.statusCode, 400);

  // Reject with staff_note -> 200 and sends email containing reason
  const resReject = makeRes();
  await handlers.updateServiceRequestStatus(
    { params: { id: 5 }, body: { status: 'rejected', staff_note: 'Đối tác báo hết xe ngày này' }, user: { id: 2, role: { name: 'Receptionist' } } },
    resReject,
    (err) => { throw err; }
  );
  assert.equal(resReject._body.status, 'rejected');
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].staffNote, 'Đối tác báo hết xe ngày này');

  // Invalid transition: rejected -> confirmed -> 409
  let invalidTransitionErr = null;
  await handlers.updateServiceRequestStatus(
    { params: { id: 5 }, body: { status: 'confirmed' }, user: { id: 2, role: { name: 'Receptionist' } } },
    makeRes(),
    (err) => { invalidTransitionErr = err; }
  );
  assert.equal(invalidTransitionErr.statusCode, 409);
});

// ─── 6. Customer Cancel Rules ──────────────────────────────────────────────────
test('cancelMyServiceRequest: allows cancelling requested/confirmed and blocks completed', async () => {
  let srState = {
    id: 9,
    status: 'confirmed',
    staff_note: null,
    order: { user_id: 7, customer_id: 42, order_code: 'ORD-9', contact_email: 'me@example.com', contact_name: 'Me', update: async () => {} },
    partner: { name: 'Discovery' },
    service: { title: 'Tour Hội An' },
    async update(patch) { Object.assign(this, patch); },
  };

  const handlers = createServiceRequestHandlers({
    ServiceRequest: { findByPk: async () => srState },
    Customer: { findOne: async () => ({ id: 42, user_id: 7 }) },
    emailService: { sendServiceRequestStatusChanged: async () => ({ sent: true }) },
  });

  const resCancel = makeRes();
  await handlers.cancelMyServiceRequest(
    { params: { id: 9 }, body: {}, user: { id: 7, email: 'me@example.com', role: { name: 'Customer' } } },
    resCancel,
    (err) => { throw err; }
  );
  assert.equal(resCancel._body.status, 'cancelled');

  // Completed cannot be cancelled (409)
  srState.status = 'completed';
  let completedErr = null;
  await handlers.cancelMyServiceRequest(
    { params: { id: 9 }, body: {}, user: { id: 7, email: 'me@example.com', role: { name: 'Customer' } } },
    makeRes(),
    (err) => { completedErr = err; }
  );
  assert.equal(completedErr.statusCode, 409);
});

// ─── 7. Email OTP Security ─────────────────────────────────────────────────────
test('OTP Auth: stores hashed OTP, blocks staff emails, enforces max attempts, and issues cookies on valid verify', async () => {
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-otp-secret';

  const origUserFindOne = User.findOne;
  const origOtpUpdate = EmailOtp.update;
  const origOtpCreate = EmailOtp.create;
  const origOtpFindOne = EmailOtp.findOne;
  const origRoleFindOne = Role.findOne;
  const origCustFindOne = Customer.findOne;
  const origSessionCreate = AuthRefreshSession.create;
  const origSendOtpEmail = emailService.sendOtpEmail;

  const storedOtps = [];
  try {
    // Staff email blocked from OTP login
    User.findOne = async () => ({ id: 1, email: 'staff@luxstay.vn', is_active: true, role: { name: 'Admin' } });
    let staffOtpErr = null;
    await authController.requestEmailOtp(
      { body: { email: 'staff@luxstay.vn' } },
      makeRes(),
      (err) => { staffOtpErr = err; }
    );
    assert.equal(staffOtpErr.statusCode, 403);

    // Customer OTP stored as SHA-256 hash
    User.findOne = async () => ({
      id: 11,
      full_name: 'Khách OTP',
      email: 'otp@example.com',
      phone: '0901234567',
      is_active: true,
      role: { name: 'Customer' },
      update: async () => {},
    });
    EmailOtp.update = async () => [0];
    EmailOtp.create = async (data) => {
      const rec = {
        id: storedOtps.length + 1,
        ...data,
        async update(patch) { Object.assign(this, patch); },
      };
      storedOtps.push(rec);
      return rec;
    };
    let emailedOtp;
    emailService.sendOtpEmail = async ({ otp }) => {
      emailedOtp = otp;
      return { sent: true };
    };

    const reqOtpRes = makeRes();
    await authController.requestEmailOtp(
      { body: { email: 'otp@example.com' } },
      reqOtpRes,
      (err) => { throw err; }
    );
    assert.equal(storedOtps.length, 1);
    const emailOtp = emailedOtp;
    assert.equal(reqOtpRes._body.devOtp, undefined);
    assert.match(emailOtp, /^\d{6}$/);
    assert.notEqual(storedOtps[0].otp_hash, emailOtp);
    assert.equal(storedOtps[0].otp_hash, authController.hashOtp('otp@example.com', emailOtp));

    emailService.sendOtpEmail = async () => ({ sent: false });
    const failedMailRes = makeRes();
    let mailErr = null;
    await authController.requestEmailOtp(
      { body: { email: 'otp@example.com' } },
      failedMailRes,
      (err) => { mailErr = err; }
    );
    assert.equal(mailErr.statusCode, 503);
    assert.equal(failedMailRes._body, undefined);
    assert.ok(storedOtps[1].used_at);

    // Wrong OTP increments attempts; valid OTP succeeds once and consumes record
    EmailOtp.findOne = async () => storedOtps[0];
    let wrongErr = null;
    await authController.verifyEmailOtp(
      { body: { email: 'otp@example.com', otp: '000000' } },
      makeRes(),
      (err) => { wrongErr = err; }
    );
    assert.equal(wrongErr.statusCode, 401);
    assert.equal(storedOtps[0].attempts, 1);

    Role.findOne = async () => ({ id: 3, name: 'Customer' });
    Customer.findOne = async () => ({ id: 55, user_id: 11, update: async () => {} });
    AuthRefreshSession.create = async (d) => ({ id: d.id });

    const verifyRes = makeRes();
    await authController.verifyEmailOtp(
      { body: { email: 'otp@example.com', otp: emailOtp } },
      verifyRes,
      (err) => { throw err; }
    );
    assert.equal(verifyRes._body.success, true);
    assert.ok(verifyRes._cookies.luxhome_access);
    assert.ok(storedOtps[0].used_at);
  } finally {
    process.env.JWT_SECRET = prevSecret;
    User.findOne = origUserFindOne;
    EmailOtp.update = origOtpUpdate;
    EmailOtp.create = origOtpCreate;
    EmailOtp.findOne = origOtpFindOne;
    Role.findOne = origRoleFindOne;
    Customer.findOne = origCustFindOne;
    AuthRefreshSession.create = origSessionCreate;
    emailService.sendOtpEmail = origSendOtpEmail;
  }
});

// ─── 8. Online Payment Guard for Partner Tour/Car Orders ───────────────────────
test('paymentsController: blocks online payment creation for tour/car partner orders', async () => {
  const origResolve = paymentService.resolveOrderOrBooking;
  paymentService.resolveOrderOrBooking = async () => ({
    orderDbId: 99,
    orderCode: 'ORD-2026-TOUR',
    amount: 0,
    order: { id: 99, service_type: 'tour', payment_status: 'UNPAID', order_status: 'REQUESTED' },
  });

  try {
    let payErr = null;
    await paymentsController.createPaymentSession(
      { body: { orderId: 'ORD-2026-TOUR', method: 'vietqr' } },
      makeRes(),
      (err) => { payErr = err; }
    );
    assert.equal(payErr.statusCode, 400);
    assert.match(payErr.message, /trực tiếp cho đối tác/i);
  } finally {
    paymentService.resolveOrderOrBooking = origResolve;
  }
});
