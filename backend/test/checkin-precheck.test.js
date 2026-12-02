const test = require('node:test');
const assert = require('node:assert/strict');
const { Booking, Customer } = require('../src/models');
const { preCheckIn } = require('../src/modules/bookings/bookings.controller');

const makeResponse = () => ({ json() {} });
const customerUser = { id: 21, role: { name: 'Customer' } };

test('preCheckIn rejects an invalid identity number before database access', async () => {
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

test('preCheckIn returns 404 when the booking belongs to another customer', async () => {
  const originals = { bookingFindByPk: Booking.findByPk, customerFindOne: Customer.findOne };
  Booking.findByPk = async () => ({ id: 100, customer_id: 8, checkin_date: '2027-01-01' });
  Customer.findOne = async () => ({ id: 9 });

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

    assert.equal(caughtError.statusCode, 404);
  } finally {
    Booking.findByPk = originals.bookingFindByPk;
    Customer.findOne = originals.customerFindOne;
  }
});
