const test = require('node:test');
const assert = require('node:assert/strict');
const { Booking } = require('../src/models');
const { preCheckIn } = require('../src/modules/bookings/bookings.controller');

const makeResponse = () => ({ json() {} });
const customerUser = { id: 21, role: { name: 'Customer' } };
const receptionistUser = { id: 3, role: { name: 'Receptionist' } };

test('preCheckIn rejects customers before database access', async () => {
  const originalFindByPk = Booking.findByPk;
  let bookingQueries = 0;
  Booking.findByPk = async () => {
    bookingQueries += 1;
    return null;
  };

  try {
    let caughtError;
    await preCheckIn({
      params: { id: '100' },
      user: customerUser,
      body: {
        guests: [{ full_name: 'Nguyen Van A', id_type: 'cccd', id_number: '001201019999' }],
        eta: '14:00',
        agreed: true,
      },
    }, makeResponse(), (error) => { caughtError = error; });

    assert.equal(caughtError.statusCode, 403);
    assert.equal(bookingQueries, 0);
  } finally {
    Booking.findByPk = originalFindByPk;
  }
});

test('preCheckIn still validates input for receptionists', async () => {
  const originalFindByPk = Booking.findByPk;
  let bookingQueries = 0;
  Booking.findByPk = async () => {
    bookingQueries += 1;
    return null;
  };

  try {
    let caughtError;
    await preCheckIn({
      params: { id: '100' },
      user: receptionistUser,
      body: {
        guests: [{ full_name: 'Nguyen Van A', id_type: 'cccd', id_number: '1234' }],
        eta: '14:00',
        agreed: true,
      },
    }, makeResponse(), (error) => { caughtError = error; });

    assert.equal(caughtError.statusCode, 400);
    assert.equal(bookingQueries, 0);
  } finally {
    Booking.findByPk = originalFindByPk;
  }
});
