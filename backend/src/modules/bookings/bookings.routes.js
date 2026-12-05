const express = require('express');
const router = express.Router();
const ctrl = require('./bookings.controller');
const { authenticate, authorize, optionalAuth } = require('../../middlewares/auth');
const { rateLimit } = require('../../middlewares/rateLimiter');

const staffLookupLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Bạn đã tra cứu quá nhiều lần. Vui lòng thử lại sau.',
});

const resendConfirmationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Bạn đã yêu cầu gửi lại email quá nhiều lần. Vui lòng thử lại sau.',
});

// Public / Optional Auth: Tạo đặt phòng (hỗ trợ cả khách vãng lai và thành viên)
router.post('/', optionalAuth, ctrl.createBooking);
router.post('/resend-confirmation', resendConfirmationLimiter, ctrl.resendBookingConfirmation);

// Staff booking lookup / arrivals
router.post('/lookup', authenticate, authorize('Admin','Receptionist'), staffLookupLimiter, ctrl.lookupBooking);
router.get('/arrivals', authenticate, authorize('Admin','Receptionist'), ctrl.getArrivals);
router.get('/staff/lookup', authenticate, authorize('Admin','Receptionist'), staffLookupLimiter, ctrl.getStaffLookup);
router.get('/staff/arrivals', authenticate, authorize('Admin','Receptionist'), ctrl.getArrivals);
router.get('/staff/:id/rooms', authenticate, authorize('Admin','Receptionist'), ctrl.getStaffAvailableRooms);
router.get('/staff/:id', authenticate, authorize('Admin','Receptionist'), ctrl.getStaffBookingDetails);
router.post('/staff/:id/reveal-id', authenticate, authorize('Admin','Receptionist'), ctrl.revealGuestId);

// Protected routes: Yêu cầu đăng nhập
router.use(authenticate);

router.get('/my', ctrl.getMyBookings);  // Must be before /:id
router.get('/:id/checkin-info', ctrl.getCheckinInfo);
router.post('/:id/pre-checkin', authorize('Admin','Receptionist'), ctrl.preCheckIn);
router.post('/:id/checkout-request', ctrl.requestCheckOut);
router.get('/', authorize('Admin','Receptionist'), ctrl.getAllBookings);
router.get('/:id', ctrl.getBookingById);
router.put('/:id/confirm', authorize('Admin','Receptionist'), ctrl.confirmBooking);
router.put('/:id/cancel', ctrl.cancelBooking);

module.exports = router;
