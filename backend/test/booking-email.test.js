const test = require('node:test');
const assert = require('node:assert/strict');
const { Booking } = require('../src/models');
const emailService = require('../src/services/email.service');
const { resendBookingConfirmation } = require('../src/modules/bookings/bookings.controller');

test('resend confirmation reports when SMTP delivery was not successful', async () => {
  const originalFindOne = Booking.findOne;
  const originalSend = emailService.sendBookingConfirmation;
  let lookup;
  let responseBody;
  Booking.findOne = async (options) => {
    lookup = options.where;
    return {
      booking_code: 'LH006-1234',
      guest_name: 'Guest',
      guest_email: 'guest@example.test',
      checkin_date: '2026-12-01',
      checkout_date: '2026-12-03',
      room_price_total: 2500000,
      room: { room_number: '601', roomType: { name: 'Deluxe' } },
    };
  };
  emailService.sendBookingConfirmation = async () => ({ sent: false, reason: 'smtp_not_configured' });

  try {
    await resendBookingConfirmation(
      { body: { bookingCode: 'lh006-1234', email: ' Guest@Example.test ' } },
      { json(payload) { responseBody = payload; } },
      (error) => { throw error; }
    );

    assert.equal(lookup.booking_code, 'LH006-1234');
    assert.equal(lookup[require('sequelize').Op.or][0].guest_email, 'guest@example.test');
    assert.deepEqual(responseBody, { success: true, emailSent: false });
  } finally {
    Booking.findOne = originalFindOne;
    emailService.sendBookingConfirmation = originalSend;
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
