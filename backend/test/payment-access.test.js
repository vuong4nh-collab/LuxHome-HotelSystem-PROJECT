const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sequelize,
  Payment,
  Customer,
  GuestPaymentToken,
} = require('../src/models');
const paymentController = require('../src/modules/payments/payments.controller');
const paymentService = require('../src/modules/payments/payment.service');
const guestPaymentAccess = require('../src/services/guestPaymentAccess.service');

const target = {
  resourceType: 'booking',
  resourceId: 12,
  customerId: 4,
};

test('guest payment access rejects missing, expired, and resource-mismatched tokens', async () => {
  const originalFindOne = GuestPaymentToken.findOne;
  const req = { headers: {} };

  try {
    GuestPaymentToken.findOne = async () => null;
    await assert.rejects(
      guestPaymentAccess.assertGuestPaymentAccess(req, target),
      (error) => error.statusCode === 403
    );

    req.headers['x-payment-access-token'] = 'random-token';
    await assert.rejects(
      guestPaymentAccess.assertGuestPaymentAccess(req, target),
      (error) => error.statusCode === 403
    );
  } finally {
    GuestPaymentToken.findOne = originalFindOne;
  }
});

test('guest payment access accepts only a valid token bound to the exact resource', async () => {
  const originalFindOne = GuestPaymentToken.findOne;
  const token = 'guest-payment-capability';
  let lookup;
  GuestPaymentToken.findOne = async (options) => {
    lookup = options.where;
    return { id: 1 };
  };

  try {
    assert.equal(
      await guestPaymentAccess.assertGuestPaymentAccess({
        headers: { 'x-payment-access-token': token },
      }, target),
      true
    );
    assert.equal(lookup.token_hash, guestPaymentAccess.hashAccessToken(token));
    assert.equal(lookup.resource_type, 'booking');
    assert.equal(lookup.resource_id, 12);
    assert.ok(lookup.expires_at);
  } finally {
    GuestPaymentToken.findOne = originalFindOne;
  }
});

test('authenticated customers can access only their own payment resource', async () => {
  const originalFindOne = Customer.findOne;
  Customer.findOne = async () => ({ id: 4 });

  try {
    assert.equal(
      await guestPaymentAccess.assertGuestPaymentAccess({
        user: { id: 20, role: { name: 'Customer' } },
        headers: {},
      }, target),
      true
    );
    Customer.findOne = async () => ({ id: 99 });
    await assert.rejects(
      guestPaymentAccess.assertGuestPaymentAccess({
        user: { id: 21, role: { name: 'Customer' } },
        headers: {},
      }, target),
      (error) => error.statusCode === 403
    );
  } finally {
    Customer.findOne = originalFindOne;
  }
});

test('guest payment capability tokens are stored as scoped hashes with an expiry', async () => {
  const originalCreate = GuestPaymentToken.create;
  const values = [];
  GuestPaymentToken.create = async (data, options) => {
    values.push({ data, options });
  };
  const transaction = {};

  try {
    const token = await guestPaymentAccess.issueGuestPaymentAccessToken({
      resourceType: 'order',
      resourceId: 73,
      transaction,
    });
    assert.equal(typeof token, 'string');
    assert.notEqual(values[0].data.token_hash, token);
    assert.equal(values[0].data.token_hash, guestPaymentAccess.hashAccessToken(token));
    assert.equal(values[0].data.resource_type, 'order');
    assert.equal(values[0].data.resource_id, 73);
    assert.ok(values[0].data.expires_at.getTime() > Date.now());
    assert.equal(values[0].options.transaction, transaction);
  } finally {
    GuestPaymentToken.create = originalCreate;
  }
});

test('payment create and status endpoints reject guests without the matching capability', async () => {
  const originals = {
    resolve: paymentService.resolveOrderOrBooking,
    paymentFindOne: Payment.findOne,
  };
  paymentService.resolveOrderOrBooking = async () => target;
  Payment.findOne = async () => ({
    status: 'Pending',
    payment_method: 'Momo',
    amount: 100,
    notes: JSON.stringify({ orderId: 'BK12' }),
  });

  try {
    let createError;
    await paymentController.createPaymentSession(
      { body: { orderId: 'BK12', method: 'momo' }, headers: {} },
      { json() {} },
      (error) => { createError = error; }
    );
    assert.equal(createError.statusCode, 403);

    let statusError;
    await paymentController.getPaymentStatus(
      { params: { paymentId: 'PAY-guest' }, headers: {} },
      { json() {} },
      (error) => { statusError = error; }
    );
    assert.equal(statusError.statusCode, 403);
  } finally {
    paymentService.resolveOrderOrBooking = originals.resolve;
    Payment.findOne = originals.paymentFindOne;
  }
});
