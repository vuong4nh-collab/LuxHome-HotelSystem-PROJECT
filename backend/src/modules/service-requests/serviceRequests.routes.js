'use strict';

const express = require('express');
const router = express.Router();
const ctrl = require('./serviceRequests.controller');
const { authenticate, authorize, optionalAuth } = require('../../middlewares/auth');
const { rateLimit } = require('../../middlewares/rateLimiter');

const serviceRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 phút
  max: 15,
  message: 'Quá nhiều yêu cầu đặt dịch vụ từ địa chỉ IP này. Vui lòng thử lại sau ít phút.',
});

// ── Public: Gửi yêu cầu tour / thuê xe (khách vãng lai hoặc đã đăng nhập) ──
router.post('/service-requests', serviceRequestLimiter, optionalAuth, ctrl.createServiceRequest);

// ── Customer (đã đăng nhập OTP hoặc mật khẩu) ───────────────────────────────
router.get('/me/orders', authenticate, ctrl.getMyOrders);
router.get('/me/service-requests/:id', authenticate, ctrl.getMyServiceRequestById);
router.post('/me/service-requests/:id/cancel', authenticate, ctrl.cancelMyServiceRequest);

// ── Staff / Admin xử lý yêu cầu đối tác ───────────────────────────────────────
router.get('/staff/service-requests', authenticate, authorize('Admin', 'Receptionist'), ctrl.listStaffServiceRequests);
router.patch('/staff/service-requests/:id/status', authenticate, authorize('Admin', 'Receptionist'), ctrl.updateServiceRequestStatus);

// ── Admin CRUD Đối tác & Dịch vụ Tour/Xe ─────────────────────────────────────
router.get('/admin/partners', authenticate, authorize('Admin'), ctrl.listAdminPartners);
router.post('/admin/partners', authenticate, authorize('Admin'), ctrl.createAdminPartner);
router.put('/admin/partners/:id', authenticate, authorize('Admin'), ctrl.updateAdminPartner);
router.patch('/admin/partners/:id', authenticate, authorize('Admin'), ctrl.updateAdminPartner);
router.delete('/admin/partners/:id', authenticate, authorize('Admin'), ctrl.deleteAdminPartner);

router.get('/admin/services', authenticate, authorize('Admin'), ctrl.listAdminServices);
router.post('/admin/services', authenticate, authorize('Admin'), ctrl.createAdminService);
router.put('/admin/services/:id', authenticate, authorize('Admin'), ctrl.updateAdminService);
router.patch('/admin/services/:id', authenticate, authorize('Admin'), ctrl.updateAdminService);
router.delete('/admin/services/:id', authenticate, authorize('Admin'), ctrl.deleteAdminService);

module.exports = router;
