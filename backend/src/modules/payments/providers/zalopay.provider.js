const crypto = require('crypto');
const { createError } = require('../../../middlewares/errorHandler');

const DEFAULT_CREATE_ENDPOINT = 'https://sb-openapi.zalopay.vn/v2/create';
const DEFAULT_QUERY_ENDPOINT = 'https://sb-openapi.zalopay.vn/v2/query';
const ZLP_TIMEOUT_MS = 30_000;

const getConfig = () => ({
  appId: (process.env.ZLP_APP_ID || '').trim(),
  key1: (process.env.ZLP_KEY1 || '').trim(),
  key2: (process.env.ZLP_KEY2 || '').trim(),
  endpoint: (process.env.ZLP_ENDPOINT || DEFAULT_CREATE_ENDPOINT).trim(),
  queryEndpoint: (process.env.ZLP_QUERY_ENDPOINT || DEFAULT_QUERY_ENDPOINT).trim(),
  publicApiUrl: (process.env.PUBLIC_API_URL || 'http://localhost:5000').replace(/\/+$/, ''),
  pwaUrl: (process.env.PWA_URL || process.env.CLIENT_CUSTOMER_URL || 'http://localhost:3000').replace(/\/+$/, ''),
});

const hmacSha256 = (key, data) =>
  crypto.createHmac('sha256', key).update(data).digest('hex');

const safeEqualHex = (expectedHex, actualHex) => {
  if (typeof actualHex !== 'string' || !/^[a-f\d]{64}$/i.test(actualHex)) return false;
  return crypto.timingSafeEqual(
    Buffer.from(expectedHex.toLowerCase(), 'hex'),
    Buffer.from(actualHex.toLowerCase(), 'hex')
  );
};

// Theo tài liệu ZaloPay: ngày yymmdd tính theo giờ Việt Nam (UTC+7)
const yymmddVN = () =>
  new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(2, 10).replace(/-/g, '');

exports.makeTxnRef = (paymentId) => `${yymmddVN()}_${paymentId}`;

exports.create = async ({ txnRef, amount, orderInfo, userId }) => {
  const cfg = getConfig();
  if (!cfg.appId || !cfg.key1) {
    throw createError(
      'Cổng thanh toán ZaloPay chưa được cấu hình (thiếu ZLP_APP_ID / ZLP_KEY1 trong .env)',
      503
    );
  }

  const intAmount = Math.round(Number(amount));
  if (!Number.isFinite(intAmount) || intAmount <= 0) {
    throw createError('Số tiền thanh toán ZaloPay không hợp lệ', 400);
  }

  const order = {
    app_id: Number(cfg.appId),
    app_user: String(userId || 'guest'),
    app_trans_id: String(txnRef),
    app_time: Date.now(),
    amount: intAmount,
    item: '[]',
    embed_data: JSON.stringify({
      redirecturl: `${cfg.pwaUrl}/payment/result?ref=${encodeURIComponent(txnRef)}`,
    }),
    description: String(orderInfo || `Thanh toan don ${txnRef}`).slice(0, 255),
    bank_code: '',
    callback_url: `${cfg.publicApiUrl}/api/payments/zalopay/callback`,
  };

  const data = [
    order.app_id,
    order.app_trans_id,
    order.app_user,
    order.amount,
    order.app_time,
    order.embed_data,
    order.item,
  ].join('|');

  order.mac = hmacSha256(cfg.key1, data);

  const formBody = new URLSearchParams(
    Object.entries(order).map(([k, v]) => [k, String(v)])
  );

  const response = await fetch(cfg.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString(),
    signal: AbortSignal.timeout(ZLP_TIMEOUT_MS),
  });

  const resData = await response.json().catch(() => ({}));
  if (!response.ok || resData.return_code !== 1 || !resData.order_url) {
    throw createError(`ZaloPay: ${resData.return_message || resData.sub_return_message || `HTTP ${response.status}`}`, 502);
  }

  return {
    payUrl: resData.order_url,
    zpTransToken: resData.zp_trans_token || null,
    raw: resData,
  };
};

exports.verifyCallback = ({ data, mac }) => {
  const cfg = getConfig();
  if (!cfg.key2 || typeof data !== 'string' || typeof mac !== 'string') {
    return false;
  }
  const expected = hmacSha256(cfg.key2, data);
  return safeEqualHex(expected, mac);
};

exports.queryTransaction = async ({ txnRef }) => {
  const cfg = getConfig();
  if (!cfg.appId || !cfg.key1) {
    throw createError('ZaloPay chưa được cấu hình', 503);
  }

  const appId = Number(cfg.appId);
  const raw = `${appId}|${txnRef}|${cfg.key1}`;
  const formBody = new URLSearchParams({
    app_id: String(appId),
    app_trans_id: String(txnRef),
    mac: hmacSha256(cfg.key1, raw),
  });

  const response = await fetch(cfg.queryEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString(),
    signal: AbortSignal.timeout(ZLP_TIMEOUT_MS),
  });

  return response.json().catch(() => ({}));
};

exports.isConfigured = () => {
  const cfg = getConfig();
  return Boolean(cfg.appId && cfg.key1 && cfg.key2);
};
