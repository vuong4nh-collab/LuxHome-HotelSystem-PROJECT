const test = require('node:test');
const assert = require('node:assert/strict');
const nodemailer = require('nodemailer');
const emailService = require('../src/services/email.service');

const smtpKeys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'SMTP_SECURE'];
const saveSmtpConfig = () => Object.fromEntries(
  smtpKeys.map((key) => [key, process.env[key]])
);
const restoreSmtpConfig = (config) => {
  for (const key of smtpKeys) {
    if (config[key] === undefined) delete process.env[key];
    else process.env[key] = config[key];
  }
};

test('order confirmation uses configured SMTP and escapes customer-provided content', async () => {
  const originalConfig = saveSmtpConfig();
  const originalCreateTransport = nodemailer.createTransport;
  let transportOptions;
  let message;

  Object.assign(process.env, {
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '587',
    SMTP_USER: 'mailer@example.test',
    SMTP_PASS: 'test-password',
    SMTP_FROM: 'LuxHome <mailer@example.test>',
    SMTP_SECURE: 'false',
  });
  nodemailer.createTransport = (options) => {
    transportOptions = options;
    return {
      async sendMail(mail) {
        message = mail;
        return { accepted: [mail.to], rejected: [] };
      },
    };
  };

  try {
    const result = await emailService.sendOrderConfirmation({
      to: 'guest@example.test',
      name: '<script>alert("x")</script>',
      orderCode: 'ORD-TEST-1',
      amount: 1250000,
      paymentPending: true,
      items: [{ item_name: '<img src=x>', total_price: 1250000 }],
    });

    assert.deepEqual(result, { sent: true });
    assert.equal(transportOptions.host, 'smtp.example.test');
    assert.equal(transportOptions.secure, false);
    assert.deepEqual(transportOptions.auth, {
      user: 'mailer@example.test',
      pass: 'test-password',
    });
    assert.equal(message.from, 'LuxHome <mailer@example.test>');
    assert.equal(message.to, 'guest@example.test');
    assert.match(message.html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
    assert.match(message.html, /&lt;img src=x&gt;/);
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    restoreSmtpConfig(originalConfig);
  }
});

test('email is explicitly skipped when SMTP is not configured', async () => {
  const originalConfig = saveSmtpConfig();
  const originalWarn = console.warn;
  const warnings = [];
  smtpKeys.forEach((key) => delete process.env[key]);
  console.warn = (...args) => warnings.push(args);

  try {
    const result = await emailService.sendPaymentConfirmation({
      to: 'guest@example.test',
      reference: 'ORD-TEST-2',
      amount: 500000,
    });

    assert.deepEqual(result, { sent: false, reason: 'smtp_not_configured' });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0][0], /SMTP is not configured/);
  } finally {
    console.warn = originalWarn;
    restoreSmtpConfig(originalConfig);
  }
});

test('email delivery reports SMTP recipient rejection as a failure', async () => {
  const originalConfig = saveSmtpConfig();
  const originalCreateTransport = nodemailer.createTransport;
  Object.assign(process.env, {
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '587',
    SMTP_USER: 'mailer@example.test',
    SMTP_PASS: 'test-password',
    SMTP_FROM: 'mailer@example.test',
  });
  nodemailer.createTransport = () => ({
    async sendMail() {
      return { accepted: [], rejected: ['guest@example.test'] };
    },
  });

  try {
    const result = await emailService.sendPaymentConfirmation({
      to: 'guest@example.test',
      reference: 'ORD-TEST-3',
      amount: 500000,
    });

    assert.deepEqual(result, { sent: false, reason: 'delivery_failed' });
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    restoreSmtpConfig(originalConfig);
  }
});

test('startup SMTP verification reports a successful connection', async () => {
  const originalConfig = saveSmtpConfig();
  const originalCreateTransport = nodemailer.createTransport;
  const originalInfo = console.info;
  let verified = false;
  Object.assign(process.env, {
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '587',
    SMTP_USER: 'mailer@example.test',
    SMTP_PASS: 'test-password',
    SMTP_FROM: 'mailer@example.test',
  });
  console.info = () => {};
  nodemailer.createTransport = () => ({
    async verify() {
      verified = true;
    },
  });

  try {
    assert.equal(await emailService.verifySmtpConnection(), true);
    assert.equal(verified, true);
  } finally {
    console.info = originalInfo;
    nodemailer.createTransport = originalCreateTransport;
    restoreSmtpConfig(originalConfig);
  }
});

test('startup SMTP verification logs a connection failure without crashing', async () => {
  const originalConfig = saveSmtpConfig();
  const originalCreateTransport = nodemailer.createTransport;
  const originalError = console.error;
  const errors = [];
  Object.assign(process.env, {
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '587',
    SMTP_USER: 'mailer@example.test',
    SMTP_PASS: 'test-password',
    SMTP_FROM: 'mailer@example.test',
  });
  console.error = (...args) => errors.push(args);
  nodemailer.createTransport = () => ({
    async verify() {
      throw new Error('EAUTH');
    },
  });

  try {
    assert.equal(await emailService.verifySmtpConnection(), false);
    assert.match(errors[0][0], /SMTP verification failed/);
    assert.equal(errors[0][1], 'EAUTH');
  } finally {
    console.error = originalError;
    nodemailer.createTransport = originalCreateTransport;
    restoreSmtpConfig(originalConfig);
  }
});
