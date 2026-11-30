'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');
const { Booking } = require('../src/models');
const { getAllBookings } = require('../src/modules/bookings/bookings.controller');

const makeRes = () => {
  const res = {};
  res.json = (body) => { res.body = body; };
  return res;
};

test('getAllBookings applies search, date, status, and pagination filters', async () => {
  const originalFindAndCountAll = Booking.findAndCountAll;
  let queryOptions;
  Booking.findAndCountAll = async (options) => {
    queryOptions = options;
    return { count: 21, rows: [{ id: 11 }] };
  };

  try {
    const res = makeRes();
    await getAllBookings({
      query: {
        q: 'LUX-123',
        status: 'Confirmed',
        from: '2026-03-01',
        to: '2026-03-31',
        page: '2',
        limit: '10',
      },
    }, res, (error) => { throw error; });

    assert.equal(queryOptions.where.status, 'Confirmed');
    assert.equal(queryOptions.where.checkin_date[Op.gte], '2026-03-01');
    assert.equal(queryOptions.where.checkin_date[Op.lte], '2026-03-31');
    assert.equal(queryOptions.where[Op.or][0].booking_code[Op.like], '%LUX-123%');
    assert.equal(queryOptions.limit, 10);
    assert.equal(queryOptions.offset, 10);
    assert.deepEqual(res.body, {
      success: true,
      data: [{ id: 11 }],
      total: 21,
      page: 2,
      totalPages: 3,
    });
  } finally {
    Booking.findAndCountAll = originalFindAndCountAll;
  }
});

test('getAllBookings rejects invalid date ranges before querying', async () => {
  const originalFindAndCountAll = Booking.findAndCountAll;
  let queried = false;
  Booking.findAndCountAll = async () => {
    queried = true;
    return { count: 0, rows: [] };
  };

  try {
    let caughtError;
    await getAllBookings({
      query: { from: '2026-02-30', to: '2026-03-01' },
    }, makeRes(), (error) => { caughtError = error; });

    assert.equal(caughtError.statusCode, 400);
    assert.equal(queried, false);
  } finally {
    Booking.findAndCountAll = originalFindAndCountAll;
  }
});
