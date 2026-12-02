const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { encryptIdNumber, decryptIdNumber } = require('../src/utils/idEncryption');

test('encrypts identity numbers and decrypts them using AES-256-GCM', () => {
  const previousKey = process.env.ID_ENC_KEY;
  process.env.ID_ENC_KEY = crypto.randomBytes(32).toString('hex');
  try {
    const encrypted = encryptIdNumber('001201019999');
    assert.notEqual(encrypted, '001201019999');
    assert.equal(decryptIdNumber(encrypted), '001201019999');
  } finally {
    if (previousKey === undefined) delete process.env.ID_ENC_KEY;
    else process.env.ID_ENC_KEY = previousKey;
  }
});

test('rejects encrypted identity numbers when the key is not configured', () => {
  const previousKey = process.env.ID_ENC_KEY;
  delete process.env.ID_ENC_KEY;
  try {
    assert.throws(() => encryptIdNumber('001201019999'), {
      code: 'ID_ENCRYPTION_UNAVAILABLE',
    });
  } finally {
    if (previousKey !== undefined) process.env.ID_ENC_KEY = previousKey;
  }
});

test('rejects modified ciphertext', () => {
  const previousKey = process.env.ID_ENC_KEY;
  process.env.ID_ENC_KEY = crypto.randomBytes(32).toString('hex');
  try {
    const payload = Buffer.from(encryptIdNumber('001201019999'), 'base64');
    payload[payload.length - 1] ^= 1;
    assert.throws(() => decryptIdNumber(payload.toString('base64')));
  } finally {
    if (previousKey === undefined) delete process.env.ID_ENC_KEY;
    else process.env.ID_ENC_KEY = previousKey;
  }
});
