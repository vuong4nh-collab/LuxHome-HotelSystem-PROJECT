'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getCustomerById, getCustomerBookings } = require('../src/modules/customers/customers.controller');
const { Customer, Booking } = require('../src/models');

const makeRes = () => {
  const res = {};
  res.json = (body) => { res.body = body; };
  return res;
};

test('Customer cannot read another customer profile by ID', async () => {
  const originals = { findOne: Customer.findOne, findByPk: Customer.findByPk };
  let targetLookupCalled = false;
  Customer.findOne = async () => ({ id: 42 });
  Customer.findByPk = async () => {
    targetLookupCalled = true;
    return { id: 99 };
  };

  try {
    let caughtError;
    await getCustomerById(
      { params: { id: '99' }, user: { id: 7, role: { name: 'Customer' } } },
      makeRes(),
      (error) => { caughtError = error; }
    );

    assert.equal(caughtError.statusCode, 403);
    assert.equal(targetLookupCalled, false);
  } finally {
    Customer.findOne = originals.findOne;
    Customer.findByPk = originals.findByPk;
  }
});

test('Customer cannot read another customer booking list by ID', async () => {
  const originals = { findOne: Customer.findOne, findAll: Booking.findAll };
  let bookingsLookupCalled = false;
  Customer.findOne = async () => ({ id: 42 });
  Booking.findAll = async () => {
    bookingsLookupCalled = true;
    return [];
  };

  try {
    let caughtError;
    await getCustomerBookings(
      { params: { id: '99' }, user: { id: 7, role: { name: 'Customer' } } },
      makeRes(),
      (error) => { caughtError = error; }
    );

    assert.equal(caughtError.statusCode, 403);
    assert.equal(bookingsLookupCalled, false);
  } finally {
    Customer.findOne = originals.findOne;
    Booking.findAll = originals.findAll;
  }
});

test('Customer can read their own profile and booking list', async () => {
  const originals = {
    findOne: Customer.findOne,
    findByPk: Customer.findByPk,
    findAll: Booking.findAll,
  };
  Customer.findOne = async () => ({ id: 42 });
  Customer.findByPk = async () => ({ id: 42, full_name: 'Customer 42' });
  Booking.findAll = async (options) => {
    assert.equal(options.where.customer_id, '42');
    return [{ id: 1 }];
  };

  try {
    const user = { id: 7, role: { name: 'Customer' } };
    const profileRes = makeRes();
    await getCustomerById({ params: { id: '42' }, user }, profileRes, (error) => { throw error; });
    assert.equal(profileRes.body.data.id, 42);

    const bookingsRes = makeRes();
    await getCustomerBookings({ params: { id: '42' }, user }, bookingsRes, (error) => { throw error; });
    assert.deepEqual(bookingsRes.body.data, [{ id: 1 }]);
  } finally {
    Customer.findOne = originals.findOne;
    Customer.findByPk = originals.findByPk;
    Booking.findAll = originals.findAll;
  }
});
