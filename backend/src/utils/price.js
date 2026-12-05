const { createError } = require('../middlewares/errorHandler');

const MAX_PRICE_VND = 100_000_000;

const parseVndPrice = (value) => {
  if ((typeof value !== 'number' && typeof value !== 'string') ||
      !/^[1-9]\d*$/.test(String(value).trim())) {
    throw createError('Giá phải là số nguyên dương tính bằng VND', 400);
  }
  const price = Number(value);
  if (!Number.isSafeInteger(price) || price > MAX_PRICE_VND) {
    throw createError(`Giá không được vượt quá ${MAX_PRICE_VND} VND`, 400);
  }
  return price;
};

module.exports = { MAX_PRICE_VND, parseVndPrice };
