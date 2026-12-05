const express = require('express');
const router = express.Router();
const ctrl = require('./customers.controller');
const { authenticate, authorize } = require('../../middlewares/auth');

router.use(authenticate);

router.get('/me', ctrl.getMyProfile);
router.put('/me', ctrl.updateMyProfile);

router.get('/', authorize('Admin','Receptionist'), ctrl.getAllCustomers);
router.get('/:id', authorize('Admin','Receptionist','Customer'), ctrl.getCustomerById);
router.get('/:id/bookings', authorize('Admin','Receptionist','Customer'), ctrl.getCustomerBookings);
router.post('/', authorize('Admin','Receptionist'), ctrl.createCustomer);
router.put('/:id', ctrl.updateCustomer);
router.delete('/:id', authorize('Admin'), ctrl.deleteCustomer);

module.exports = router;
