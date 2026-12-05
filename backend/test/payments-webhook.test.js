const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { paymentWebhook, getPaymentStatus, confirmPaymentByStaff } = require('../src/modules/payments/payments.controller');
const { sequelize, Payment, Order, Booking, Invoice, Notification, AuditLog } = require('../src/models');
const paymentService = require('../src/modules/payments/payment.service');

const runWebhook = async (body) => {
  const response = {
    json(payload) {
      this.payload = payload;
    },
  };
  let error;

  await paymentWebhook({ body }, response, (err) => {
    error = err;
  });

  return { response, error };
};

test('payment webhook rejects unsigned success callbacks in non-production', async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  process.env.NODE_ENV = 'development';
  process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret';

  try {
    const { error, response } = await runWebhook({
      paymentId: 'PAY-unsigned',
      status: 'success',
      orderId: 'ORD-1',
      amount: 100,
    });

    assert.equal(error.statusCode, 401);
    assert.equal(response.payload, undefined);
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
    else process.env.PAYMENT_WEBHOOK_SECRET = originalSecret;
  }
});

test('payment webhook accepts a valid HMAC in non-production', async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  const originalFindOne = Payment.findOne;
  const originalTransaction = sequelize.transaction;
  const secret = 'test-webhook-secret';
  const body = {
    paymentId: 'PAY-valid',
    status: 'failed',
    orderId: 'ORD-1',
    amount: 100,
  };
  const payload = `${body.paymentId}:${body.status}:${body.orderId}:${body.amount}`;
  body.signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const payment = {
    amount: 100,
    status: 'Pending',
    notes: JSON.stringify({ orderId: body.orderId, expiresAt: new Date(Date.now() + 60_000).toISOString() }),
    order_id: null,
    async update(values) {
      Object.assign(this, values);
    },
  };
  sequelize.transaction = async () => ({
    LOCK: { UPDATE: 'UPDATE' },
    finished: false,
    async commit() {
      this.finished = 'commit';
    },
    async rollback() {
      this.finished = 'rollback';
    },
  });
  Payment.findOne = async () => payment;
  process.env.NODE_ENV = 'development';
  process.env.PAYMENT_WEBHOOK_SECRET = secret;

  try {
    const { error, response } = await runWebhook(body);

    assert.equal(error, undefined);
    assert.deepEqual(response.payload, { success: true, message: 'Webhook received' });
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
    else process.env.PAYMENT_WEBHOOK_SECRET = originalSecret;
    Payment.findOne = originalFindOne;
    sequelize.transaction = originalTransaction;
  }
});

test('payment webhook fails closed when its secret is not configured', async () => {
  const originalSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  delete process.env.PAYMENT_WEBHOOK_SECRET;

  try {
    const { error, response } = await runWebhook({
      paymentId: 'PAY-unconfigured',
      status: 'success',
      signature: 'a'.repeat(64),
    });

    assert.equal(error.statusCode, 503);
    assert.equal(response.payload, undefined);
  } finally {
    if (originalSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
    else process.env.PAYMENT_WEBHOOK_SECRET = originalSecret;
  }
});

test('staff can manually confirm QR payment without a bank reference', async () => {
  const originals = {
    transaction: sequelize.transaction,
    paymentFindOne: Payment.findOne,
    orderFindByPk: Order.findByPk,
    bookingFindByPk: Booking.findByPk,
    invoiceFindOne: Invoice.findOne,
    notificationCreate: Notification.create,
    auditCreate: AuditLog.create,
  };
  const transaction = {
    LOCK: { UPDATE: 'UPDATE' },
    finished: false,
    async commit() {
      this.finished = 'commit';
    },
    async rollback() {
      this.finished = 'rollback';
    },
  };
  const booking = {
    id: 18,
    hotel_branch_id: 1,
    paid_amount: 0,
    async update(values) {
      Object.assign(this, values);
    },
  };
  const invoice = {
    id: 29,
    async update(values) {
      Object.assign(this, values);
    },
  };
  const payment = {
    id: 41,
    invoice_id: invoice.id,
    order_id: null,
    amount: 2400000,
    status: 'Pending',
    notes: JSON.stringify({ orderId: 'BK18', expiresAt: new Date(Date.now() - 60_000).toISOString() }),
    async update(values) {
      Object.assign(this, values);
    },
  };
  let responseBody;
  let statusResponseBody;

  sequelize.transaction = async () => transaction;
  Payment.findOne = async () => payment;
  Order.findByPk = async () => null;
  Booking.findByPk = async () => booking;
  Invoice.findOne = async () => invoice;
  Notification.create = async () => ({});
  AuditLog.create = async () => ({});

  try {
    await confirmPaymentByStaff(
      { params: { paymentId: 'PAY-verified' }, body: {}, user: { id: 7 } },
      { json(payload) { responseBody = payload; } },
      (error) => { throw error; }
    );

    assert.equal(responseBody.success, true);
    assert.equal(responseBody.data.status, 'Success');
    assert.equal(payment.status, 'Success');
    assert.equal(payment.paid_at instanceof Date, true);
    assert.equal(booking.paid_amount, 2400000);
    assert.equal(invoice.status, 'Paid');
    assert.equal(transaction.finished, 'commit');
    assert.equal(JSON.parse(payment.notes).staffVerifiedBy, 7);
    assert.equal(JSON.parse(payment.notes).staffVerifiedAt.length > 0, true);
    assert.equal(JSON.parse(payment.notes).bankReference, undefined);

    await getPaymentStatus(
      { params: { paymentId: 'PAY-verified' }, user: { id: 7, role: { name: 'Admin' } } },
      { json(payload) { statusResponseBody = payload; } },
      (error) => { throw error; }
    );
    assert.equal(statusResponseBody.data.status, 'success');
    assert.equal(statusResponseBody.data.orderId, 'BK18');
  } finally {
    sequelize.transaction = originals.transaction;
    Payment.findOne = originals.paymentFindOne;
    Order.findByPk = originals.orderFindByPk;
    Booking.findByPk = originals.bookingFindByPk;
    Invoice.findOne = originals.invoiceFindOne;
    Notification.create = originals.notificationCreate;
    AuditLog.create = originals.auditCreate;
  }
});

test('payment status endpoint exposes a staff-confirmed transfer as success', async () => {
  const originals = {
    findOne: Payment.findOne,
    resolve: paymentService.resolveOrderOrBooking,
  };
  Payment.findOne = async () => ({
    status: 'Success',
    payment_method: 'QRCode',
    amount: 2400000,
    notes: JSON.stringify({ orderId: 'BK20' }),
  });
  paymentService.resolveOrderOrBooking = async () => ({
    resourceType: 'booking',
    resourceId: 20,
    customerId: 5,
    orderCode: 'BK20',
  });
  let responseBody;

  try {
    await getPaymentStatus(
      { params: { paymentId: 'PAY-confirmed' }, user: { id: 7, role: { name: 'Admin' } } },
      { json(payload) { responseBody = payload; } },
      (error) => { throw error; }
    );

    assert.equal(responseBody.data.status, 'success');
    assert.equal(responseBody.data.orderId, 'BK20');
  } finally {
    Payment.findOne = originals.findOne;
    paymentService.resolveOrderOrBooking = originals.resolve;
  }
});

test('MoMo provider verifyIpn validates HMAC signature and momoIpn returns 204 on success', async () => {
  const { momoIpn } = require('../src/modules/payments/payments.controller');
  const momoProvider = require('../src/modules/payments/providers/momo.provider');
  const origEnv = {
    partner: process.env.MOMO_PARTNER_CODE,
    access: process.env.MOMO_ACCESS_KEY,
    secret: process.env.MOMO_SECRET_KEY,
  };
  const orig = {
    findOne: Payment.findOne,
    orderFindByPk: Order.findByPk,
    notifCreate: Notification.create,
    transaction: sequelize.transaction,
  };

  process.env.MOMO_PARTNER_CODE = 'MOMO_TEST';
  process.env.MOMO_ACCESS_KEY = 'ACCESS_TEST';
  process.env.MOMO_SECRET_KEY = 'SECRET_TEST_KEY';

  const ipnBody = {
    partnerCode: 'MOMO_TEST',
    orderId: 'PAY-101-ABC',
    requestId: 'PAY-101-ABC',
    amount: 1100000,
    orderInfo: 'Thanh toan don ORD-1',
    orderType: 'momo_wallet',
    transId: 987654321,
    resultCode: 0,
    message: 'Successful.',
    payType: 'qr',
    responseTime: 1700000000000,
    extraData: '',
  };
  const raw =
    `accessKey=${process.env.MOMO_ACCESS_KEY}&amount=${ipnBody.amount}&extraData=${ipnBody.extraData}` +
    `&message=${ipnBody.message}&orderId=${ipnBody.orderId}&orderInfo=${ipnBody.orderInfo}&orderType=${ipnBody.orderType}` +
    `&partnerCode=${ipnBody.partnerCode}&payType=${ipnBody.payType}&requestId=${ipnBody.requestId}` +
    `&responseTime=${ipnBody.responseTime}&resultCode=${ipnBody.resultCode}&transId=${ipnBody.transId}`;
  ipnBody.signature = crypto.createHmac('sha256', process.env.MOMO_SECRET_KEY).update(raw).digest('hex');

  assert.equal(momoProvider.verifyIpn(ipnBody), true);
  assert.equal(momoProvider.verifyIpn({ ...ipnBody, amount: 1 }), false);

  const mockOrder = {
    id: 55,
    order_code: 'ORD-1',
    async update(vals) { Object.assign(this, vals); },
  };
  const mockPayment = {
    id: 101,
    order_id: 55,
    hotel_branch_id: null,
    amount: 1100000,
    status: 'Pending',
    transaction_ref: 'PAY-101-ABC',
    notes: JSON.stringify({ orderId: 'ORD-1' }),
    async update(vals) { Object.assign(this, vals); },
  };

  sequelize.transaction = async () => ({
    LOCK: { UPDATE: 'UPDATE' },
    finished: false,
    async commit() { this.finished = 'commit'; },
    async rollback() { this.finished = 'rollback'; },
  });
  Payment.findOne = async () => mockPayment;
  Order.findByPk = async () => mockOrder;
  Notification.create = async () => ({});

  try {
    let statusCode;
    await momoIpn(
      { body: ipnBody },
      { sendStatus(code) { statusCode = code; } },
      (err) => { throw err; }
    );
    assert.equal(statusCode, 204);
    assert.equal(mockPayment.status, 'Success');
    assert.equal(mockPayment.provider_txn_id, '987654321');
    assert.equal(mockOrder.payment_status, 'PAID');
    assert.equal(mockOrder.order_status, 'CONFIRMED');

    let badCode;
    await momoIpn(
      { body: { ...ipnBody, signature: '0'.repeat(64) } },
      { sendStatus(code) { badCode = code; } },
      (err) => { throw err; }
    );
    assert.equal(badCode, 400);
  } finally {
    process.env.MOMO_PARTNER_CODE = origEnv.partner;
    process.env.MOMO_ACCESS_KEY = origEnv.access;
    process.env.MOMO_SECRET_KEY = origEnv.secret;
    Payment.findOne = orig.findOne;
    Order.findByPk = orig.orderFindByPk;
    Notification.create = orig.notifCreate;
    sequelize.transaction = orig.transaction;
  }
});

test('ZaloPay provider verifyCallback validates KEY2 MAC and zaloCallback marks payment paid', async () => {
  const { zaloCallback } = require('../src/modules/payments/payments.controller');
  const zaloProvider = require('../src/modules/payments/providers/zalopay.provider');
  const origKey2 = process.env.ZLP_KEY2;
  const orig = {
    findOne: Payment.findOne,
    orderFindByPk: Order.findByPk,
    notifCreate: Notification.create,
    transaction: sequelize.transaction,
  };

  process.env.ZLP_KEY2 = 'ZLP_KEY2_SECRET';
  assert.match(zaloProvider.makeTxnRef(42), /^\d{6}_42$/);

  const dataStr = JSON.stringify({
    app_trans_id: '261129_42',
    amount: 1700000,
    zp_trans_id: 555666777,
  });
  const mac = crypto.createHmac('sha256', process.env.ZLP_KEY2).update(dataStr).digest('hex');

  const mockOrder = {
    id: 77,
    order_code: 'ORD-77',
    async update(vals) { Object.assign(this, vals); },
  };
  const mockPayment = {
    id: 42,
    order_id: 77,
    hotel_branch_id: null,
    amount: 1700000,
    status: 'Pending',
    transaction_ref: '261129_42',
    notes: JSON.stringify({ orderId: 'ORD-77' }),
    async update(vals) { Object.assign(this, vals); },
  };

  sequelize.transaction = async () => ({
    LOCK: { UPDATE: 'UPDATE' },
    finished: false,
    async commit() { this.finished = 'commit'; },
    async rollback() { this.finished = 'rollback'; },
  });
  Payment.findOne = async () => mockPayment;
  Order.findByPk = async () => mockOrder;
  Notification.create = async () => ({});

  try {
    let badRes;
    await zaloCallback(
      { body: { data: dataStr, mac: 'f'.repeat(64) } },
      { json(p) { badRes = p; } }
    );
    assert.equal(badRes.return_code, -1);

    let okRes;
    await zaloCallback(
      { body: { data: dataStr, mac } },
      { json(p) { okRes = p; } }
    );
    assert.equal(okRes.return_code, 1);
    assert.equal(mockPayment.status, 'Success');
    assert.equal(mockPayment.provider_txn_id, '555666777');
    assert.equal(mockOrder.payment_status, 'PAID');
  } finally {
    if (origKey2 === undefined) delete process.env.ZLP_KEY2;
    else process.env.ZLP_KEY2 = origKey2;
    Payment.findOne = orig.findOne;
    Order.findByPk = orig.orderFindByPk;
    Notification.create = orig.notifCreate;
    sequelize.transaction = orig.transaction;
  }
});

test('VietQR provider generates dynamic QR URL with amount and transfer content', async () => {
  const vietqrProvider = require('../src/modules/payments/providers/vietqr.provider');
  const res = await vietqrProvider.create({ txnRef: 'ORD-20261129-ABC123', amount: 1100000 });
  assert.match(res.qrImageUrl, /^https:\/\/img\.vietqr\.io\/image\/\d+-\d+-compact2\.png\?amount=1100000/);
  assert.match(res.transferContent, /^HTL/);
});
