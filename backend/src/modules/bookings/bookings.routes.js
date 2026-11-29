const express = require('express');
const router = express.Router();
const ctrl = require('./bookings.controller');
const { authenticate, authorize, optionalAuth } = require('../../middlewares/auth');
const { rateLimit } = require('../../middlewares/rateLimiter');

const resendConfirmationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Bạn đã yêu cầu gửi lại email quá nhiều lần. Vui lòng thử lại sau.',
});

// Public / Optional Auth: Tạo đặt phòng (hỗ trợ cả khách vãng lai và thành viên)
router.post('/', optionalAuth, ctrl.createBooking);
router.post('/resend-confirmation', resendConfirmationLimiter, ctrl.resendBookingConfirmation);

// Staff booking lookup / arrivals
router.post('/lookup', authenticate, authorize('Admin','Manager','Receptionist'), ctrl.lookupBooking);
router.get('/arrivals', authenticate, authorize('Admin','Manager','Receptionist'), ctrl.getArrivals);

// Protected routes: Yêu cầu đăng nhập
router.use(authenticate);

router.get('/my', ctrl.getMyBookings);  // Must be before /:id
router.get('/', authorize('Admin','Manager','Receptionist'), ctrl.getAllBookings);
router.get('/:id', ctrl.getBookingById);
router.put('/:id/confirm', authorize('Admin','Manager','Receptionist'), ctrl.confirmBooking);
router.put('/:id/cancel', ctrl.cancelBooking);

module.exports = router;
