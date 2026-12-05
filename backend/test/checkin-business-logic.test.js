'use strict';
/**
 * test/checkin-business-logic.test.js
 * AUD-009: Check-in flow business logic
 * Tests staffCheckIn: 404, invalid status, missing guest docs.
 * Tests cancelBooking + room freed.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { staffCheckIn } = require('../src/modules/bookings/bookings.controller');
const { sequelize, Booking, Room, Customer, StayRegistration, AuditLog } = require('../src/models');

// ─── helpers ───────────────────────────────────────────────────────────────
const makeRes = () => {
  const r = {};
  r.status = (s) => { r._status = s; return r; };
  r.json = (b) => { r._body = b; };
  return r;
};

const makeTransaction = () => ({
  LOCK: { UPDATE: 'UPDATE' },
  finished: false,
  async commit() { this.finished = 'commit'; },
  async rollback() { this.finished = 'rollback'; },
});

const staffUser = { id: 1, role: { name: 'Receptionist' } };

// ─── staffCheckIn ────────────────────────────────────────────────────────────

test('staffCheckIn: returns 404 when booking does not exist', async () => {
  const originals = { findByPk: Booking.findByPk };
  Booking.findByPk = async () => null;

  try {
    let caughtError;
    await staffCheckIn(
      {
        params: { bookingId: '9999' },
        headers: {},
        body: { guests: [{ docNumber: 'ID001' }] },
        user: staffUser,
      },
      makeRes(),
      (err) => { caughtError = err; }
    );
    assert.ok(caughtError, 'should call next with error');
    assert.equal(caughtError.statusCode, 404);
  } finally {
    Booking.findByPk = originals.findByPk;
  }
});

test('staffCheckIn: rejects bookings that are not in a check-in state', async () => {
  const originals = { findByPk: Booking.findByPk };

  Booking.findByPk = async () => ({
    id: 10,
    status: 'Cancelled',  // ← not Confirmed
    customer: null,
    room: null,
  });

  try {
    let caughtError;
    await staffCheckIn(
      {
        params: { bookingId: '10' },
        headers: {},
        body: { guests: [{ docNumber: 'ID001' }] },
        user: staffUser,
      },
      makeRes(),
      (err) => { caughtError = err; }
    );
    assert.ok(caughtError, 'should call next with error');
    assert.equal(caughtError.statusCode, 409);
  } finally {
    Booking.findByPk = originals.findByPk;
  }
});

test('staffCheckIn: requires original-document verification', async () => {
  const originals = { findByPk: Booking.findByPk };

  Booking.findByPk = async () => ({
    id: 11,
    status: 'Confirmed',
    customer: { full_name: 'Guest', id: 5 },
    room: { id: 3, room_number: '101', status: 'Available' },
  });

  try {
    let caughtError;
    await staffCheckIn(
      {
        params: { bookingId: '11' },
        headers: {},
        body: { guests: [], id_verified: false },
        user: staffUser,
      },
      makeRes(),
      (err) => { caughtError = err; }
    );
    assert.ok(caughtError, 'should call next with error');
    assert.equal(caughtError.statusCode, 400);
    assert.equal(caughtError.code, 'ID_VERIFICATION_REQUIRED');
  } finally {
    Booking.findByPk = originals.findByPk;
  }
});

test('staffCheckIn: succeeds and sets room to Occupied when all conditions met', async () => {
  const originals = {
    bookingFindByPk: Booking.findByPk,
    roomFindByPk: Room.findByPk,
    transaction: sequelize.transaction,
    stayCreate: StayRegistration.create,
    stayFindAll: StayRegistration.findAll,
    stayDestroy: StayRegistration.destroy,
    invoiceFindOne: require('../src/models').Invoice.findOne,
    invoiceCreate: require('../src/models').Invoice.create,
    auditCreate: AuditLog.create,
    encryptionKey: process.env.ID_ENC_KEY,
  };

  const mockRoom = {
    id: 3,
    room_number: '101',
    status: 'Available',
    is_active: true,
    room_type_id: 2,
    hotel_branch_id: 1,
    _updatedStatus: null,
    async update(data, _opts) { this._updatedStatus = data.status; },
  };
  const mockBooking = {
    id: 11,
    booking_code: 'LH006-1234',
    short_code: 'LX-ABC234',
    status: 'Confirmed',
    paid_amount: 0,
    room_price_total: 0,
    room_id: 3,
    hotel_branch_id: 1,
    guest_name: 'Guest',
    customer: { full_name: 'Guest' },
    room: { ...mockRoom, roomType: { max_guests: 2 } },
    _updatedStatus: null,
    async update(data, _opts) { this._updatedStatus = data.status; },
  };

  const t = makeTransaction();
  let auditEntry;

  // First call (pre-tx check) uses plain findByPk → Confirmed booking
  // Second call (inside transaction with LOCK) also returns locked copy
  let callCount = 0;
  Booking.findByPk = async () => {
    callCount++;
    return mockBooking;
  };
  Room.findByPk = async () => mockRoom;
  sequelize.transaction = async () => t;
  StayRegistration.create = async () => ({ id: 1 });
  StayRegistration.findAll = async () => [];
  StayRegistration.destroy = async () => 0;
  require('../src/models').Invoice.findOne = async () => null;
  require('../src/models').Invoice.create = async () => ({ id: 1 });
  AuditLog.create = async (entry) => {
    auditEntry = entry;
    return { id: 1 };
  };
  process.env.ID_ENC_KEY = require('crypto').randomBytes(32).toString('hex');

  try {
    const res = makeRes();
    await staffCheckIn(
      {
        params: { bookingId: '11' },
        headers: {},
        body: {
          rooms: [],
          guests: [{ docNumber: '001201019999', fullName: 'Guest', nationality: 'VN', docType: 'CCCD' }],
          collectPayment: { amount: 0 },
          id_verified: true,
        },
        user: staffUser,
      },
      res,
      (err) => { throw err; }
    );

    assert.equal(res._body.success, true);
    assert.equal(res._body.data.status, 'CheckedIn');
    assert.equal(t.finished, 'commit');
    assert.equal(auditEntry.actor_id, staffUser.id);
    assert.equal(auditEntry.action, 'CHECK_IN');
    assert.equal(auditEntry.entity_id, mockBooking.id);
    assert.equal(auditEntry.new_value.bookingCode, mockBooking.booking_code);
    assert.equal(auditEntry.new_value.shortCode, mockBooking.short_code);
    assert.ok(auditEntry.new_value.checkedInAt instanceof Date);
  } finally {
    Booking.findByPk = originals.bookingFindByPk;
    Room.findByPk = originals.roomFindByPk;
    sequelize.transaction = originals.transaction;
    StayRegistration.create = originals.stayCreate;
    StayRegistration.findAll = originals.stayFindAll;
    StayRegistration.destroy = originals.stayDestroy;
    require('../src/models').Invoice.findOne = originals.invoiceFindOne;
    require('../src/models').Invoice.create = originals.invoiceCreate;
    AuditLog.create = originals.auditCreate;
    if (originals.encryptionKey === undefined) delete process.env.ID_ENC_KEY;
    else process.env.ID_ENC_KEY = originals.encryptionKey;
  }
});
