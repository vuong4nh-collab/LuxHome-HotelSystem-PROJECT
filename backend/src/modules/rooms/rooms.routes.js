const express = require('express');
const router = express.Router();
const ctrl = require('./rooms.controller');
const { authenticate, authorize } = require('../../middlewares/auth');

// Public
router.get('/types', ctrl.getRoomTypes);
router.get('/available', ctrl.getAvailableRooms);
router.get('/', ctrl.getAllRooms);
router.get('/:id', ctrl.getRoomById);

// Staff only
router.use(authenticate);
router.post('/types', authorize('Admin'), ctrl.createRoomType);
router.patch('/types/:id/price', authorize('Admin'), ctrl.updateRoomTypePrice);
router.post('/', authorize('Admin'), ctrl.createRoom);
router.post('/thumbnail', authorize('Admin'), ctrl.uploadRoomThumbnail);
router.put('/:id', authorize('Admin'), ctrl.updateRoom);
router.patch('/:id/status', authorize('Admin','Receptionist'), ctrl.updateRoomStatus);
router.delete('/:id', authorize('Admin'), ctrl.deleteRoom);

module.exports = router;
