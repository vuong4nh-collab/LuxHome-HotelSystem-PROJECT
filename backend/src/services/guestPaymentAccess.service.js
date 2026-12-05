const crypto = require('crypto');
const { Op } = require('sequelize');
const { Customer, GuestPaymentToken } = require('../models');
const { createError } = require('../middlewares/errorHandler');
const { isStaffUser } = require('../middlewares/auth');

const GUEST_PAYMENT_ACCESS_TTL_MS = 24 * 60 * 60 * 1000;

const hashAccessToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const issueGuestPaymentAccessToken = async ({ resourceType, resourceId, transaction }) => {
  const token = crypto.randomBytes(32).toString('base64url');
  await GuestPaymentToken.create({
    token_hash: hashAccessToken(token),
    resource_type: resourceType,
    resource_id: resourceId,
    expires_at: new Date(Date.now() + GUEST_PAYMENT_ACCESS_TTL_MS),
  }, { transaction });
  return token;
};

const assertGuestResourceAccess = async (req, target, resourceLabel) => {
  if (isStaffUser(req.user)) return true;

  if (req.user?.role?.name === 'Customer') {
    const customer = await Customer.findOne({ where: { user_id: req.user.id } });
    if (customer && Number(customer.id) === Number(target.customerId)) return true;
  }

  const token = req.get?.('x-payment-access-token') ||
    req.headers?.['x-payment-access-token'];
  if (typeof token === 'string' && token.length > 0) {
    const access = await GuestPaymentToken.findOne({
      where: {
        token_hash: hashAccessToken(token),
        resource_type: target.resourceType,
        resource_id: target.resourceId,
        expires_at: { [Op.gt]: new Date() },
      },
    });
    if (access) return true;
  }

  throw createError(`Bạn không có quyền truy cập ${resourceLabel} này`, 403);
};

const assertGuestPaymentAccess = (req, target) =>
  assertGuestResourceAccess(req, target, 'giao dịch thanh toán');

const assertGuestOrderAccess = (req, target) =>
  assertGuestResourceAccess(req, target, 'đơn hàng');

module.exports = {
  GUEST_PAYMENT_ACCESS_TTL_MS,
  hashAccessToken,
  issueGuestPaymentAccessToken,
  assertGuestPaymentAccess,
  assertGuestOrderAccess,
};
