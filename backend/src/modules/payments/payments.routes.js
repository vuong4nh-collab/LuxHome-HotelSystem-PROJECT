const express = require('express');
const router = express.Router();
const ctrl = require('./payments.controller');
const { optionalAuth, authenticate, authorize } = require('../../middlewares/auth');

// ── Public / Gateway IPN & Callback endpoints (không cần auth) ──
router.post('/webhook', ctrl.paymentWebhook);
router.post('/momo/ipn', express.json(), ctrl.momoIpn);
router.post('/zalopay/callback', express.json(), ctrl.zaloCallback);

// AUD-014: Enable sandbox only when explicitly opted in for development or tests.
if (process.env.NODE_ENV === 'test' ||
    (process.env.NODE_ENV === 'development' && process.env.ENABLE_PAYMENT_SANDBOX === 'true')) {
  router.post('/sandbox-confirm', authenticate, authorize('Admin', 'Manager'), ctrl.sandboxConfirm);
}

// ── Staff / Admin VietQR reconciliation endpoints ───────────────
router.get('/staff/pending', authenticate, authorize('Admin', 'Manager', 'Receptionist'), ctrl.listPendingPayments);
router.post('/staff/:paymentId/confirm', authenticate, authorize('Admin', 'Manager', 'Receptionist'), ctrl.confirmPaymentByStaff);

// ── Payment creation & status endpoints (hỗ trợ cả khách vãng lai & thành viên) ──
router.use(optionalAuth);

// Unified payment initiation (MoMo / ZaloPay / VietQR)
router.post('/create', ctrl.createPaymentSession);

// Tạo QR VietQR / NAPAS 247
router.post('/qr', ctrl.createQrPayment);

// Tạo thanh toán ví điện tử (MoMo / ZaloPay sandbox)
router.post('/wallet', ctrl.createWalletPayment);

// Poll trạng thái giao dịch (theo orderId hoặc txnRef/paymentId)
router.get('/status/:orderId', ctrl.getPaymentStatus);
router.get('/:paymentId/status', ctrl.getPaymentStatus);

module.exports = router;
