const crypto = require('crypto');

const getKey = () => {
  const keyHex = process.env.ID_ENC_KEY || '';
  if (!/^[\da-fA-F]{64}$/.test(keyHex)) {
    const error = new Error('ID_ENC_KEY must be configured as 64 hexadecimal characters');
    error.isOperational = true;
    error.statusCode = 503;
    error.code = 'ID_ENCRYPTION_UNAVAILABLE';
    throw error;
  }
  return Buffer.from(keyHex, 'hex');
};

const encryptIdNumber = (value) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(String(value), 'utf8'),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
};

const decryptIdNumber = (value) => {
  const payload = Buffer.from(String(value), 'base64');
  if (payload.length < 28) throw new Error('Encrypted identity number is invalid');

  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), payload.subarray(0, 12));
  decipher.setAuthTag(payload.subarray(12, 28));
  return Buffer.concat([
    decipher.update(payload.subarray(28)),
    decipher.final(),
  ]).toString('utf8');
};

module.exports = { encryptIdNumber, decryptIdNumber };
