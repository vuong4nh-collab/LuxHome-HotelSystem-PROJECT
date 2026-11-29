const { Op } = require('sequelize');
const { Payment } = require('../models');
const paymentService = require('../modules/payments/payment.service');
const momoProvider = require('../modules/payments/providers/momo.provider');
const zalopayProvider = require('../modules/payments/providers/zalopay.provider');

const EXPIRY_CHECK_INTERVAL_MS = 5 * 60 * 1000;  // 5 phút
const QUERY_CHECK_INTERVAL_MS = 10 * 60 * 1000;  // 10 phút

let runningExpiry = false;
let runningQuery = false;

const expireOverduePayments = async () => {
  if (runningExpiry) return;
  runningExpiry = true;
  try {
    const overdue = await Payment.findAll({
      where: {
        status: 'Pending',
        expires_at: { [Op.lt]: new Date() },
      },
      order: [['id', 'ASC']],
      limit: 50,
    });

    for (const payment of overdue) {
      // Nếu là MoMo/ZaloPay, thử query lần cuối trước khi hủy để tránh miss IPN
      if (payment.payment_method === 'Momo' && momoProvider.isConfigured() && !String(payment.transaction_ref).startsWith('TXN-')) {
        try {
          const res = await momoProvider.queryTransaction({ txnRef: payment.transaction_ref });
          if (Number(res.resultCode) === 0) {
            await paymentService.markPaid(payment.transaction_ref, {
              providerTxnId: res.transId ? String(res.transId) : null,
              raw: res,
            });
            continue;
          }
        } catch (err) {
          console.warn(`[paymentExpiry] MoMo pre-expire query failed for ${payment.transaction_ref}:`, err.message);
        }
      } else if (payment.payment_method === 'ZaloPay' && zalopayProvider.isConfigured() && !String(payment.transaction_ref).startsWith('TXN-')) {
        try {
          const res = await zalopayProvider.queryTransaction({ txnRef: payment.transaction_ref });
          if (Number(res.return_code) === 1) {
            await paymentService.markPaid(payment.transaction_ref, {
              providerTxnId: res.zp_trans_id ? String(res.zp_trans_id) : null,
              raw: res,
            });
            continue;
          }
        } catch (err) {
          console.warn(`[paymentExpiry] ZaloPay pre-expire query failed for ${payment.transaction_ref}:`, err.message);
        }
      }

      await paymentService.expirePaymentAndReleaseOrder(payment.id);
    }
  } catch (err) {
    console.error('[paymentExpiry] Error expiring overdue payments:', err.message);
  } finally {
    runningExpiry = false;
  }
};

const reconcilePendingGatewayPayments = async () => {
  if (runningQuery) return;
  runningQuery = true;
  try {
    if (!momoProvider.isConfigured() && !zalopayProvider.isConfigured()) {
      return;
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const pending = await Payment.findAll({
      where: {
        status: 'Pending',
        payment_method: ['Momo', 'ZaloPay'],
        transaction_ref: { [Op.notLike]: 'TXN-%' },
        paid_at: { [Op.gte]: since },
      },
      order: [['id', 'ASC']],
      limit: 30,
    });

    for (const payment of pending) {
      try {
        if (payment.payment_method === 'Momo' && momoProvider.isConfigured()) {
          const res = await momoProvider.queryTransaction({ txnRef: payment.transaction_ref });
          if (Number(res.resultCode) === 0) {
            await paymentService.markPaid(payment.transaction_ref, {
              providerTxnId: res.transId ? String(res.transId) : null,
              raw: res,
            });
          } else if (res.resultCode !== undefined && ![1000, 7000, 7002].includes(Number(res.resultCode))) {
            await paymentService.markFailed(payment.transaction_ref, res);
          }
        } else if (payment.payment_method === 'ZaloPay' && zalopayProvider.isConfigured()) {
          const res = await zalopayProvider.queryTransaction({ txnRef: payment.transaction_ref });
          if (Number(res.return_code) === 1) {
            await paymentService.markPaid(payment.transaction_ref, {
              providerTxnId: res.zp_trans_id ? String(res.zp_trans_id) : null,
              raw: res,
            });
          } else if (Number(res.return_code) === 2) {
            await paymentService.markFailed(payment.transaction_ref, res);
          }
        }
      } catch (err) {
        console.warn(`[paymentQuery] Query failed for ${payment.transaction_ref}:`, err.message);
      }
    }
  } catch (err) {
    console.error('[paymentQuery] Error reconciling pending payments:', err.message);
  } finally {
    runningQuery = false;
  }
};

const startPaymentJobs = () => {
  const expiryTimer = setInterval(expireOverduePayments, EXPIRY_CHECK_INTERVAL_MS);
  const queryTimer = setInterval(reconcilePendingGatewayPayments, QUERY_CHECK_INTERVAL_MS);
  if (typeof expiryTimer.unref === 'function') expiryTimer.unref();
  if (typeof queryTimer.unref === 'function') queryTimer.unref();

  return () => {
    clearInterval(expiryTimer);
    clearInterval(queryTimer);
  };
};

module.exports = {
  expireOverduePayments,
  reconcilePendingGatewayPayments,
  startPaymentJobs,
};
