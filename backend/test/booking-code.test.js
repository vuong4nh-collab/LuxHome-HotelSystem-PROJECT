const test = require('node:test');
const assert = require('node:assert/strict');
const { generateShortCode } = require('../src/utils/bookingCode');

test('short codes use LX- plus six characters without ambiguous symbols', () => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const code = generateShortCode();
    assert.match(code, /^LX-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
  }
});
