const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sequelize,
  Payment,
  Invoice,
  Booking,
  Room,
} = require('../src/models');
const { expirePaymentAndReleaseOrder } = require('../src/modules/payments/payment.service');

const createTransaction = () => ({
  LOCK: { UPDATE: 'UPDATE' },
  finished: false,
  async commit() { this.finished = 'commit'; },
  async rollback() { this.finished = 'rollback'; },
});

const setupExpiredPayment = (otherPayment) => {
  const transaction = createTransaction();
  const payment = {
    id: 6,
    invoice_id: 8,
    order_id: null,
    status: 'Pending',
    notes: JSON.stringify({ orderId: 'BK15' }),
    async update(values) { Object.assign(this, values); },
  };
  const invoice = {
    id: 8,
    booking_id: 15,
    status: 'Issued',
    async update(values) { Object.assign(this, values); },
  };
  const booking = {
    id: 15,
    room_id: 3,
    status: 'Confirmed',
    paid_amount: 0,
    async update(values) { Object.assign(this, values); },
  };
  const room = {
    id: 3,
    status: 'Reserved',
    async update(values) { Object.assign(this, values); },
  };
  const originals = {
    transaction: sequelize.transaction,
    paymentFindByPk: Payment.findByPk,
    paymentFindOne: Payment.findOne,
    invoiceFindByPk: Invoice.findByPk,
    bookingFindByPk: Booking.findByPk,
    bookingFindOne: Booking.findOne,
    roomFindByPk: Room.findByPk,
  };

  sequelize.transaction = async () => transaction;
  Payment.findByPk = async () => payment;
  Payment.findOne = async () => otherPayment;
  Invoice.findByPk = async () => invoice;
  Booking.findByPk = async () => booking;
  Booking.findOne = async () => null;
  Room.findByPk = async () => room;

  return {
    transaction,
    payment,
    invoice,
    booking,
    room,
    restore() {
      sequelize.transaction = originals.transaction;
      Payment.findByPk = originals.paymentFindByPk;
      Payment.findOne = originals.paymentFindOne;
      Invoice.findByPk = originals.invoiceFindByPk;
      Booking.findByPk = originals.bookingFindByPk;
      Booking.findOne = originals.bookingFindOne;
      Room.findByPk = originals.roomFindByPk;
    },
  };
};

test('expired booking payment cancels the booking and releases its reserved room', async () => {
  const fixture = setupExpiredPayment(null);
  try {
    assert.equal(await expirePaymentAndReleaseOrder(6), true);
    assert.equal(fixture.payment.status, 'Expired');
    assert.equal(fixture.booking.status, 'Cancelled');
    assert.equal(fixture.booking.cancellation_reason, 'Hết hạn thanh toán');
    assert.equal(fixture.invoice.status, 'Cancelled');
    assert.equal(fixture.room.status, 'Available');
    assert.equal(fixture.transaction.finished, 'commit');
  } finally {
    fixture.restore();
  }
});

test('expiry does not release a booking while another payment attempt is pending', async () => {
  const fixture = setupExpiredPayment({ id: 9, status: 'Pending' });
  try {
    assert.equal(await expirePaymentAndReleaseOrder(6), true);
    assert.equal(fixture.payment.status, 'Expired');
    assert.equal(fixture.booking.status, 'Confirmed');
    assert.equal(fixture.invoice.status, 'Issued');
    assert.equal(fixture.room.status, 'Reserved');
  } finally {
    fixture.restore();
  }
});
