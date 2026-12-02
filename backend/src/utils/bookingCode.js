const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SHORT_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateBookingCode(len = 10) {
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  }
  return out;
}

function generateShortCode() {
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += SHORT_CODE_ALPHABET[crypto.randomInt(SHORT_CODE_ALPHABET.length)];
  }
  return `LX-${suffix}`;
}

function hashQrToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function generateQrToken() {
  return crypto.randomBytes(32).toString('base64url');
}

module.exports = {
  ALPHABET,
  generateBookingCode,
  generateShortCode,
  hashQrToken,
  generateQrToken,
};
