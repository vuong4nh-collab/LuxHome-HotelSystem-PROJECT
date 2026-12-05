'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const paymentService = require('../src/modules/payments/payment.service');
const roomController = require('../src/modules/rooms/rooms.controller');
const serviceController = require('../src/modules/services/services.controller');
const { sequelize, Booking, Order, Invoice, RoomType, Service, AuditLog } = require('../src/models');

const makeRes = () => ({
  json(body) { this.body = body; },
});

const makeTransaction = () => ({
  LOCK: { UPDATE: 'UPDATE' },
  finished: false,
  async commit() { this.finished = 'commit'; },
  async rollback() { this.finished = 'rollback'; },
});

test('payment target uses the persisted booking price snapshot, not current room catalog price', async () => {
  const originals = {
    orderFindByPk: Order.findByPk,
    bookingFindByPk: Booking.findByPk,
    invoiceFindOne: Invoice.findOne,
  };
  const booking = {
    id: 21,
    customer_id: 4,
    hotel_branch_id: 2,
    room_price_total: '1450000.00',
  };
  Order.findByPk = async () => null;
  Booking.findByPk = async () => booking;
  Invoice.findOne = async () => null;

  try {
    const target = await paymentService.resolveOrderOrBooking('BK21');
    assert.equal(target.amount, 1450000);
    assert.equal(target.booking, booking);
  } finally {
    Order.findByPk = originals.orderFindByPk;
    Booking.findByPk = originals.bookingFindByPk;
    Invoice.findOne = originals.invoiceFindOne;
  }
});

test('payment target uses the persisted order total snapshot', async () => {
  const originals = {
    orderFindByPk: Order.findByPk,
    bookingFindOne: Booking.findOne,
  };
  const order = {
    id: 31,
    order_code: 'ORD-20261201-ABC123',
    customer_id: 7,
    final_amount: '2825000.00',
  };
  Order.findByPk = async () => order;
  Booking.findOne = async () => null;

  try {
    const target = await paymentService.resolveOrderOrBooking('31');
    assert.equal(target.amount, 2825000);
    assert.equal(target.order, order);
  } finally {
    Order.findByPk = originals.orderFindByPk;
    Booking.findOne = originals.bookingFindOne;
  }
});

test('room-type price updates validate VND and write audit data in the same transaction', async () => {
  const originals = {
    transaction: sequelize.transaction,
    roomTypeFindByPk: RoomType.findByPk,
    auditCreate: AuditLog.create,
  };
  const transaction = makeTransaction();
  const roomType = {
    id: 3,
    base_price: '1000000.00',
    async update(values) { Object.assign(this, values); },
  };
  let audit;
  let auditOptions;
  sequelize.transaction = async () => transaction;
  RoomType.findByPk = async () => roomType;
  AuditLog.create = async (entry, options) => {
    audit = entry;
    auditOptions = options;
    return { id: 4 };
  };

  try {
    const res = makeRes();
    await roomController.updateRoomTypePrice({
      params: { id: '3' },
      body: { price: 1250000 },
      user: { id: 1, role: { name: 'Admin' } },
      ip: '127.0.0.1',
    }, res, (error) => { throw error; });

    assert.equal(roomType.base_price, 1250000);
    assert.equal(audit.action, 'UPDATE_ROOM_TYPE_PRICE');
    assert.equal(audit.old_value.base_price, 1000000);
    assert.equal(audit.new_value.base_price, 1250000);
    assert.equal(auditOptions.transaction, transaction);
    assert.equal(transaction.finished, 'commit');
  } finally {
    sequelize.transaction = originals.transaction;
    RoomType.findByPk = originals.roomTypeFindByPk;
    AuditLog.create = originals.auditCreate;
  }
});

test('service price updates use the same validated and audited transaction pattern', async () => {
  const originals = {
    transaction: sequelize.transaction,
    serviceFindByPk: Service.findByPk,
    auditCreate: AuditLog.create,
  };
  const transaction = makeTransaction();
  const service = {
    id: 6,
    price: '250000.00',
    async update(values) { Object.assign(this, values); },
  };
  let audit;
  let auditOptions;
  sequelize.transaction = async () => transaction;
  Service.findByPk = async () => service;
  AuditLog.create = async (entry, options) => {
    audit = entry;
    auditOptions = options;
    return { id: 5 };
  };

  try {
    await serviceController.updateServicePrice({
      params: { id: '6' },
      body: { price: 300000 },
      user: { id: 1, role: { name: 'Admin' } },
      ip: '127.0.0.1',
    }, makeRes(), (error) => { throw error; });

    assert.equal(service.price, 300000);
    assert.equal(audit.action, 'UPDATE_SERVICE_PRICE');
    assert.equal(audit.old_value.price, '250000.00');
    assert.equal(audit.new_value.price, 300000);
    assert.equal(auditOptions.transaction, transaction);
    assert.equal(transaction.finished, 'commit');
  } finally {
    sequelize.transaction = originals.transaction;
    Service.findByPk = originals.serviceFindByPk;
    AuditLog.create = originals.auditCreate;
  }
});

test('unchanged service price does not create an audit record', async () => {
  const originals = {
    transaction: sequelize.transaction,
    serviceFindByPk: Service.findByPk,
    auditCreate: AuditLog.create,
  };
  const transaction = makeTransaction();
  const service = {
    id: 6,
    price: '300000.00',
    async update(values) { Object.assign(this, values); },
  };
  let auditCalled = false;
  sequelize.transaction = async () => transaction;
  Service.findByPk = async () => service;
  AuditLog.create = async () => { auditCalled = true; return { id: 6 }; };

  try {
    const res = makeRes();
    await serviceController.updateServicePrice({
      params: { id: '6' },
      body: { price: 300000 },
      user: { id: 1, role: { name: 'Admin' } },
    }, res, (error) => { throw error; });
    assert.equal(res.body.success, true);
    assert.equal(auditCalled, false);
    assert.equal(transaction.finished, 'commit');
  } finally {
    sequelize.transaction = originals.transaction;
    Service.findByPk = originals.serviceFindByPk;
    AuditLog.create = originals.auditCreate;
  }
});
