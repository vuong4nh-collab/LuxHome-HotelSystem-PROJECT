const crypto = require('crypto');
const { createError } = require('../../../middlewares/errorHandler');

const DEFAULT_CREATE_ENDPOINT = 'https://test-payment.momo.vn/v2/gateway/api/create';
const DEFAULT_QUERY_ENDPOINT = 'https://test-payment.momo.vn/v2/gateway/api/query';
const MOMO_TIMEOUT_MS = 30_000; // Tài liệu MoMo yêu cầu timeout tối thiểu 30s

const getConfig = () => ({
  partnerCode: (process.env.MOMO_PARTNER_CODE || '').trim(),
  accessKey: (process.env.MOMO_ACCESS_KEY || '').trim(),
  secretKey: (process.env.MOMO_SECRET_KEY || '').trim(),
  endpoint: (process.env.MOMO_ENDPOINT || DEFAULT_CREATE_ENDPOINT).trim(),
  queryEndpoint: (process.env.MOMO_QUERY_ENDPOINT || DEFAULT_QUERY_ENDPOINT).trim(),
  publicApiUrl: (process.env.PUBLIC_API_URL || 'http://localhost:5000').replace(/\/+$/, ''),
  pwaUrl: (process.env.PWA_URL || process.env.CLIENT_CUSTOMER_URL || 'http://localhost:3000').replace(/\/+$/, ''),
});

const assertConfigured = (cfg) => {
  if (!cfg.partnerCode || !cfg.accessKey || !cfg.secretKey) {
    throw createError(
      'Cổng thanh toán MoMo chưa được cấu hình (thiếu MOMO_PARTNER_CODE / MOMO_ACCESS_KEY / MOMO_SECRET_KEY trong .env)',
      503
    );
  }
};

const hmacSha256 = (secretKey, raw) =>
  crypto.createHmac('sha256', secretKey).update(raw).digest('hex');

const safeEqualHex = (expectedHex, actualHex) => {
  if (typeof actualHex !== 'string' || !/^[a-f\d]{64}$/i.test(actualHex)) return false;
  return crypto.timingSafeEqual(
    Buffer.from(expectedHex.toLowerCase(), 'hex'),
    Buffer.from(actualHex.toLowerCase(), 'hex')
  );
};

exports.create = async ({ txnRef, amount, orderInfo }) => {
  const cfg = getConfig();
  assertConfigured(cfg);

  const intAmount = Math.round(Number(amount));
  if (!Number.isFinite(intAmount) || intAmount <= 0) {
    throw createError('Số tiền thanh toán MoMo không hợp lệ', 400);
  }

  const params = {
    accessKey: cfg.accessKey,
    amount: String(intAmount),
    extraData: '',
    ipnUrl: `${cfg.publicApiUrl}/api/payments/momo/ipn`,
    orderId: String(txnRef),
    orderInfo: String(orderInfo || `Thanh toan don ${txnRef}`).slice(0, 255),
    partnerCode: cfg.partnerCode,
    redirectUrl: `${cfg.pwaUrl}/payment/result?ref=${encodeURIComponent(txnRef)}`,
    requestId: String(txnRef),
    requestType: 'captureWallet',
  };

  // Chuỗi ký: sắp xếp key theo alphabet, nối key=value bằng &
  const rawSignature = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');

  const body = {
    ...params,
    signature: hmacSha256(cfg.secretKey, rawSignature),
    lang: 'vi',
  };
  delete body.accessKey; // accessKey chỉ dùng để ký, không gửi trong body

  const response = await fetch(cfg.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(MOMO_TIMEOUT_MS),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.resultCode !== 0 || !data.payUrl) {
    throw createError(`MoMo: ${data.message || `HTTP ${response.status}`}`, 502);
  }

  return {
    payUrl: data.payUrl,
    deeplink: data.deeplink || data.payUrl,
    qrCodeUrl: data.qrCodeUrl || null,
    raw: data,
  };
};

exports.verifyIpn = (body) => {
  const cfg = getConfig();
  if (!cfg.accessKey || !cfg.secretKey || !body || typeof body !== 'object') {
    return false;
  }

  const raw =
    `accessKey=${cfg.accessKey}` +
    `&amount=${body.amount ?? ''}` +
    `&extraData=${body.extraData ?? ''}` +
    `&message=${body.message ?? ''}` +
    `&orderId=${body.orderId ?? ''}` +
    `&orderInfo=${body.orderInfo ?? ''}` +
    `&orderType=${body.orderType ?? ''}` +
    `&partnerCode=${body.partnerCode ?? ''}` +
    `&payType=${body.payType ?? ''}` +
    `&requestId=${body.requestId ?? ''}` +
    `&responseTime=${body.responseTime ?? ''}` +
    `&resultCode=${body.resultCode ?? ''}` +
    `&transId=${body.transId ?? ''}`;

  const expected = hmacSha256(cfg.secretKey, raw);
  return safeEqualHex(expected, body.signature);
};

exports.queryTransaction = async ({ txnRef }) => {
  const cfg = getConfig();
  assertConfigured(cfg);

  const requestId = `Q-${txnRef}-${Date.now()}`.slice(0, 50);
  const raw =
    `accessKey=${cfg.accessKey}` +
    `&orderId=${txnRef}` +
    `&partnerCode=${cfg.partnerCode}` +
    `&requestId=${requestId}`;

  const response = await fetch(cfg.queryEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      partnerCode: cfg.partnerCode,
      requestId,
      orderId: String(txnRef),
      signature: hmacSha256(cfg.secretKey, raw),
      lang: 'vi',
    }),
    signal: AbortSignal.timeout(MOMO_TIMEOUT_MS),
  });

  return response.json().catch(() => ({}));
};

exports.isConfigured = () => {
  const cfg = getConfig();
  return Boolean(cfg.partnerCode && cfg.accessKey && cfg.secretKey);
};
