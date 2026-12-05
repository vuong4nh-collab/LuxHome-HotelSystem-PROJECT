const test = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');
const { Booking } = require('../src/models');
const { getStaffLookup, lookupBooking } = require('../src/modules/bookings/bookings.controller');
const { generateShortCode } = require('../src/utils/bookingCode');

const makeResponse = () => ({
  json(payload) {
    this.body = payload;
  },
});

test('short codes use six unambiguous random characters', () => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    assert.match(generateShortCode(), /^LX-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
  }
});

test('manual lookup returns all name and phone matches for staff to confirm', async () => {
  const originalFindAll = Booking.findAll;
  let queryOptions;
  Booking.findAll = async (options) => {
    queryOptions = options;
    return [
      {
        id: 21,
        booking_code: 'LH000021',
        short_code: 'LX-ABC234',
        status: 'Confirmed',
        booking_date: '2026-11-01',
        checkin_date: '2026-12-10',
        checkout_date: '2026-12-12',
        guest_name: 'Nguyen Van A',
        booker_phone: '0901234567',
        customer: { full_name: 'Nguyen Van A', phone: '0901234567' },
        room: { room_number: '601', roomType: { name: 'Deluxe' } },
      },
      {
        id: 22,
        booking_code: 'LH000022',
        short_code: 'LX-DEF345',
        status: 'PreCheckedIn',
        booking_date: '2026-11-03',
        checkin_date: '2026-12-14',
        checkout_date: '2026-12-16',
        guest_name: 'Nguyen Van A',
        booker_phone: '0901234567',
        customer: { full_name: 'Nguyen Van A', phone: '0901234567' },
        room: { room_number: '702', roomType: { name: 'Suite' } },
      },
    ];
  };

  try {
    const response = makeResponse();
    let forwardedError;
    await lookupBooking(
      {
        body: { guestName: 'Nguyen Van A', phone: '0901234567' },
        user: { id: 3, role: { name: 'Receptionist' } },
      },
      response,
      (error) => { forwardedError = error; }
    );

    assert.equal(forwardedError, undefined);
    assert.equal(response.body.data.length, 2);
    assert.equal(response.body.data[0].room_type, 'Deluxe');
    assert.equal(response.body.data[1].checkin_date, '2026-12-14');
    assert.equal(queryOptions.where.status[Op.in].includes('Confirmed'), true);
    assert.equal(queryOptions.where[Op.and].length, 2);
  } finally {
    Booking.findAll = originalFindAll;
  }
});

test('manual lookup no longer accepts a QR token', async () => {
  const originalFindAll = Booking.findAll;
  let queryCount = 0;
  Booking.findAll = async () => {
    queryCount += 1;
    return [];
  };

  try {
    let forwardedError;
    await lookupBooking(
      { body: { qrToken: 'legacy-token' }, user: { id: 3, role: { name: 'Receptionist' } } },
      makeResponse(),
      (error) => { forwardedError = error; }
    );

    assert.equal(forwardedError.statusCode, 400);
    assert.equal(queryCount, 0);
  } finally {
    Booking.findAll = originalFindAll;
  }
});

test('staff search supports code, phone, name, and email filters', async () => {
  const originalFindAll = Booking.findAll;
  const searchCases = [
    { bookingCode: 'LH000021' },
    { shortCode: 'LX-ABC234' },
    { phone: '0901234567' },
    { guestName: 'Nguyen Van A' },
    { email: 'guest@example.test' },
  ];
  const capturedOptions = [];
  Booking.findAll = async (options) => {
    capturedOptions.push(options);
    return [];
  };

  try {
    for (const body of searchCases) {
      let forwardedError;
      await lookupBooking(
        { body, user: { id: 3, role: { name: 'Receptionist' } } },
        makeResponse(),
        (error) => { forwardedError = error; }
      );
      assert.equal(forwardedError, undefined);
    }

    assert.equal(capturedOptions.length, searchCases.length);
    assert.equal(capturedOptions.every((options) => options.where[Op.and].length === 1), true);
  } finally {
    Booking.findAll = originalFindAll;
  }
});

test('staff search returns a candidate list for the check-in screen', async () => {
  const originalFindAll = Booking.findAll;
  Booking.findAll = async () => [{
    id: 21,
    booking_code: 'LH000021',
    short_code: 'LX-ABC234',
    status: 'Confirmed',
    booking_date: '2026-11-01',
    checkin_date: '2026-12-10',
    checkout_date: '2026-12-12',
    customer: { full_name: 'Nguyen Van A', phone: '0901234567' },
    room: { room_number: '601', roomType: { name: 'Deluxe' } },
  }];

  try {
    const response = makeResponse();
    await getStaffLookup({ query: { q: 'guest@example.test' } }, response, (error) => { throw error; });
    assert.equal(response.body.data.length, 1);
    assert.equal(response.body.data[0].short_code, 'LX-ABC234');
    assert.equal(response.body.data[0].room_type, 'Deluxe');
    assert.equal(response.body.data[0].checkin_date, '2026-12-10');
  } finally {
    Booking.findAll = originalFindAll;
  }
});
