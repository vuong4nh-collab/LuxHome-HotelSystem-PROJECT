const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../../middlewares/auth');
const {
  listStaff,
  createStaff,
  updateStaff,
  updateStaffStatus,
  resetStaffPassword,
} = require('./staff.controller');

router.use(authenticate, authorize('Admin'));
router.get('/', listStaff);
router.post('/', createStaff);
router.patch('/:id/status', updateStaffStatus);
router.post('/:id/reset-password', resetStaffPassword);
router.patch('/:id', updateStaff);

module.exports = router;
