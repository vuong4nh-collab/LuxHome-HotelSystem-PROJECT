const express = require('express');
const router = express.Router();
const ctrl = require('./services.controller');
const { authenticate, authorize } = require('../../middlewares/auth');

// Public catalog
router.get('/', ctrl.getAllServices);
router.get('/orders', authenticate, authorize('Admin','Receptionist'), ctrl.getAllOrders);
router.get('/admin/catalog', authenticate, authorize('Admin'), ctrl.getAdminServiceCatalog);
router.get('/:id', ctrl.getServiceById);

router.use(authenticate);
router.post('/orders', ctrl.createOrder);
router.patch('/orders/:id/status', authorize('Admin','Receptionist'), ctrl.updateOrderStatus);
router.post('/', authorize('Admin'), ctrl.createService);
router.patch('/:id/price', authorize('Admin'), ctrl.updateServicePrice);
router.put('/:id', authorize('Admin'), ctrl.updateService);
router.delete('/:id', authorize('Admin'), ctrl.deleteService);

module.exports = router;
