const test = require('node:test');
const assert = require('node:assert/strict');
const nodemailer = require('nodemailer');
const { Booking } = require('../src/models');
const emailService = require('../src/services/email.service');
const { resendBookingConfirmation } = require('../src/modules/bookings/bookings.controller');

test('resend confirmation reports when SMTP delivery was not successful', async () => {
  const originalFindOne = Booking.findOne;
  const originalSend = emailService.sendBookingConfirmation;
  let lookup;
  let responseBody;
  let confirmation;
  Booking.findOne = async (options) => {
    lookup = options.where;
    return {
      booking_code: 'LH006-1234',
      short_code: 'LX-ABC234',
      guest_name: 'Guest',
      guest_email: 'guest@example.test',
      checkin_date: '2026-12-01',
      checkout_date: '2026-12-03',
      room_price_total: 2500000,
      room: { room_number: '601', roomType: { name: 'Deluxe' } },
    };
  };
  emailService.sendBookingConfirmation = async (options) => {
    confirmation = options;
    return { sent: false, reason: 'smtp_not_configured' };
  };

  try {
    await resendBookingConfirmation(
      { body: { bookingCode: 'lh006-1234', email: ' Guest@Example.test ' } },
      { json(payload) { responseBody = payload; } },
      (error) => { throw error; }
    );

    assert.equal(lookup.booking_code, 'LH006-1234');
    assert.equal(lookup[require('sequelize').Op.or][0].guest_email, 'guest@example.test');
    assert.equal(confirmation.shortCode, 'LX-ABC234');
    assert.deepEqual(responseBody, { success: true, emailSent: false });
  } finally {
    Booking.findOne = originalFindOne;
    emailService.sendBookingConfirmation = originalSend;
  }
});

test('booking confirmation email includes both codes and manual check-in guidance', async () => {
  const originalCreateTransport = nodemailer.createTransport;
  const previousEnv = Object.fromEntries(
    ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM']
      .map((key) => [key, process.env[key]])
  );
  let sentMessage;
  nodemailer.createTransport = () => ({
    sendMail: async (message) => {
      sentMessage = message;
      return { accepted: ['guest@example.test'], rejected: [] };
    },
  });
  Object.assign(process.env, {
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '587',
    SMTP_USER: '',
    SMTP_PASS: '',
    SMTP_FROM: 'hotel@example.test',
  });

  try {
    const result = await emailService.sendBookingConfirmation({
      to: 'guest@example.test',
      name: 'Guest',
      bookingCode: 'LH006-1234',
      shortCode: 'LX-ABC234',
      checkIn: '2026-12-10',
      checkOut: '2026-12-12',
      roomName: 'Deluxe',
      amount: 2500000,
    });

    assert.equal(result.sent, true);
    assert.match(sentMessage.text, /Mã đơn: LH006-1234/);
    assert.match(sentMessage.text, /Short code: LX-ABC234/);
    assert.match(sentMessage.text, /Đưa mã này hoặc SĐT đặt phòng cho lễ tân khi nhận phòng/);
    assert.match(sentMessage.html, /LH006-1234/);
    assert.match(sentMessage.html, /LX-ABC234/);
    assert.match(sentMessage.html, /Đưa mã này hoặc SĐT đặt phòng cho lễ tân khi nhận phòng/);
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('resend confirmation does not disclose bookings for mismatched emails', async () => {
  const originalFindOne = Booking.findOne;
  Booking.findOne = async () => null;

  try {
    let forwardedError;
    await resendBookingConfirmation(
      { body: { bookingCode: 'LH006-1234', email: 'wrong@example.test' } },
      { json() {} },
      (error) => { forwardedError = error; }
    );

    assert.equal(forwardedError.statusCode, 404);
    assert.equal(forwardedError.code, 'BOOKING_NOT_FOUND');
  } finally {
    Booking.findOne = originalFindOne;
  }
});
