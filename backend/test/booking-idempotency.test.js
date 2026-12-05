const test = require('node:test');
const assert = require('node:assert/strict');
const { sequelize, CheckoutIdempotency, GuestPaymentToken } = require('../src/models');
const { createBooking } = require('../src/modules/bookings/bookings.controller');
const { createError, errorHandler } = require('../src/middlewares/errorHandler');

const makeTransaction = () => ({
  finished: false,
  async rollback() {
    this.finished = 'rollback';
  },
  async commit() {
    this.finished = 'commit';
  },
});

const makeResponse = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test('createBooking returns the cached booking for a repeated idempotency key', async () => {
  const originals = {
    transaction: sequelize.transaction,
    findOrCreate: CheckoutIdempotency.findOrCreate,
    tokenCreate: GuestPaymentToken.create,
  };
  const transaction = makeTransaction();
  const cachedResponse = {
    success: true,
    bookingCode: 'LH006-1234',
    data: { id: 12 },
  };
  sequelize.transaction = async () => transaction;
  CheckoutIdempotency.findOrCreate = async () => [{
    expires_at: new Date(Date.now() + 60_000),
    request_hash: require('node:crypto').createHash('sha256')
      .update(JSON.stringify({ userId: null, body: { room_id: 6 } }))
      .digest('hex'),
    response_json: cachedResponse,
  }, false];
  GuestPaymentToken.create = async () => ({ id: 1 });

  try {
    const response = makeResponse();
    let forwardedError;
    await createBooking(
      { headers: { 'idempotency-key': 'booking-attempt-1' }, body: { room_id: 6 } },
      response,
      (error) => { forwardedError = error; }
    );

    assert.equal(forwardedError, undefined);
    assert.equal(transaction.finished, 'commit');
    assert.equal(response.statusCode, 201);
    assert.equal(response.body.bookingCode, cachedResponse.bookingCode);
    assert.equal(response.body.paymentAccessToken.length > 0, true);
  } finally {
    sequelize.transaction = originals.transaction;
    CheckoutIdempotency.findOrCreate = originals.findOrCreate;
    GuestPaymentToken.create = originals.tokenCreate;
  }
});

test('createBooking rejects reuse of an idempotency key with a different payload', async () => {
  const originals = {
    transaction: sequelize.transaction,
    findOrCreate: CheckoutIdempotency.findOrCreate,
  };
  const transaction = makeTransaction();
  sequelize.transaction = async () => transaction;
  CheckoutIdempotency.findOrCreate = async () => [{
    expires_at: new Date(Date.now() + 60_000),
    request_hash: 'different-request-hash',
    response_json: null,
  }, false];

  try {
    let forwardedError;
    await createBooking(
      { headers: { 'idempotency-key': 'booking-attempt-2' }, body: { room_id: 6 } },
      makeResponse(),
      (error) => { forwardedError = error; }
    );

    assert.equal(transaction.finished, 'rollback');
    assert.equal(forwardedError.statusCode, 409);
    assert.equal(forwardedError.code, 'IDEMPOTENCY_KEY_REUSED');
  } finally {
    sequelize.transaction = originals.transaction;
    CheckoutIdempotency.findOrCreate = originals.findOrCreate;
  }
});

test('error handler includes stable codes for business conflicts', () => {
  const response = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  errorHandler(
    createError('Room is already booked for the selected dates', 409, 'ROOM_NOT_AVAILABLE'),
    {},
    response,
    () => {}
  );

  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.body, {
    success: false,
    code: 'ROOM_NOT_AVAILABLE',
    message: 'Room is already booked for the selected dates',
  });
});
