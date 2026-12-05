const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { validateRuntimeConfig } = require('../src/app');

test('JWT startup validation rejects missing, weak, and placeholder secrets', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSecret = process.env.JWT_SECRET;
  process.env.NODE_ENV = 'production';

  try {
    for (const secret of ['', 'short', 'supersecretjwtkey2024hotelmanagement', 'a'.repeat(64)]) {
      process.env.JWT_SECRET = secret;
      assert.throws(validateRuntimeConfig, /JWT_SECRET/);
    }
    process.env.JWT_SECRET = 'replace_with_a_random_secret_value_which_is_long';
    assert.throws(validateRuntimeConfig, /JWT_SECRET/);
    process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
    assert.doesNotThrow(validateRuntimeConfig);
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
