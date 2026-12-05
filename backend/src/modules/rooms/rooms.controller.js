const { Op } = require('sequelize');
const { sequelize, Room, RoomType, Booking, HotelBranch } = require('../../models');
const { createError } = require('../../middlewares/errorHandler');
const { parseVndPrice } = require('../../utils/price');
const { writeAuditLog } = require('../../services/auditLog.service');

// GET /api/rooms
const getAllRooms = async (req, res, next) => {
  try {
    const { status, floor, type, hotel_branch_id, hotel_id, city } = req.query;
    const where = { is_active: true };
    if (status) where.status = status;
    if (floor) where.floor = parseInt(floor);
    if (hotel_branch_id) where.hotel_branch_id = parseInt(hotel_branch_id);
    if (hotel_id) {
      const branches = await HotelBranch.findAll({
        where: { hotel_id: parseInt(hotel_id, 10) },
        attributes: ['id'],
      });
      where.hotel_branch_id = where.hotel_branch_id || { [Op.in]: branches.map((branch) => branch.id) };
    }

    const include = [{ model: RoomType, as: 'roomType' }];
    if (type) include[0].where = { name: type };

    const rooms = await Room.findAll({ where, include, order: [['room_number', 'ASC']] });
    res.json({ success: true, data: rooms });
  } catch (err) { next(err); }
};

// GET /api/rooms/available  — search available rooms for date range
const getAvailableRooms = async (req, res, next) => {
  try {
    const { checkin_date, checkout_date, num_guests, type, hotel_branch_id } = req.query;
    if (!checkin_date || !checkout_date) throw createError('checkin_date and checkout_date are required', 400);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checkin_date) || !/^\d{4}-\d{2}-\d{2}$/.test(checkout_date)
      || checkout_date <= checkin_date) {
      throw createError('A valid check-in and check-out date range is required', 400);
    }

    const conflictingBookingWhere = {
      status: { [Op.in]: ['Pending','Confirmed','PreCheckedIn','CheckedIn'] },
      checkin_date: { [Op.lt]: checkout_date },
      checkout_date: { [Op.gt]: checkin_date },
    };
    if (hotel_branch_id) conflictingBookingWhere.hotel_branch_id = parseInt(hotel_branch_id);

    const conflictingBookings = await Booking.findAll({
      where: conflictingBookingWhere,
      attributes: ['room_id'],
    });
    const bookedRoomIds = conflictingBookings.map(b => b.room_id);

    const where = {
      is_active: true,
      status: { [Op.in]: ['Available', 'Reserved'] },
      id: { [Op.notIn]: bookedRoomIds.length ? bookedRoomIds : [0] },
    };
    if (hotel_branch_id) where.hotel_branch_id = parseInt(hotel_branch_id);

    const typeWhere = {};
    if (num_guests) typeWhere.max_guests = { [Op.gte]: parseInt(num_guests) };
    if (type) typeWhere.name = type;

    const rooms = await Room.findAll({
      where,
      include: [{ model: RoomType, as: 'roomType', where: Object.keys(typeWhere).length ? typeWhere : undefined }],
      order: [['floor', 'ASC'], ['room_number', 'ASC']],
    });

    res.json({ success: true, data: rooms, count: rooms.length });
  } catch (err) { next(err); }
};

// GET /api/rooms/:id
const getRoomById = async (req, res, next) => {
  try {
    const room = await Room.findByPk(req.params.id, {
      include: [{ model: RoomType, as: 'roomType' }],
    });
    if (!room) throw createError('Room not found', 404);
    res.json({ success: true, data: room });
  } catch (err) { next(err); }
};

// POST /api/rooms
const createRoom = async (req, res, next) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      throw createError('Room data must be an object', 400);
    }

    const allowedFields = [
      'room_type_id',
      'hotel_branch_id',
      'room_number',
      'floor',
      'status',
      'description',
      'image_url',
      'is_active',
      'notes',
    ];
    const roomData = {};
    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) roomData[field] = req.body[field];
    });

    const room = await Room.create(roomData);
    const fullRoom = await Room.findByPk(room.id, { include: [{ model: RoomType, as: 'roomType' }] });
    res.status(201).json({ success: true, message: 'Room created', data: fullRoom });
  } catch (err) { next(err); }
};

// PUT /api/rooms/:id
const updateRoom = async (req, res, next) => {
  try {
    const room = await Room.findByPk(req.params.id);
    if (!room) throw createError('Room not found', 404);
    await room.update(req.body);
    const updated = await Room.findByPk(room.id, { include: [{ model: RoomType, as: 'roomType' }] });
    res.json({ success: true, message: 'Room updated', data: updated });
  } catch (err) { next(err); }
};

// PATCH /api/rooms/:id/status
const updateRoomStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    const room = await Room.findByPk(req.params.id);
    if (!room) throw createError('Room not found', 404);
    await room.update({ status, last_cleaned_at: status === 'Available' ? new Date() : room.last_cleaned_at });

    // Emit socket event
    req.io?.emit('room:statusChanged', { roomId: room.id, room_number: room.room_number, status });
    res.json({ success: true, message: 'Room status updated', data: { id: room.id, status } });
  } catch (err) { next(err); }
};

// DELETE /api/rooms/:id
const deleteRoom = async (req, res, next) => {
  try {
    const room = await Room.findByPk(req.params.id);
    if (!room) throw createError('Room not found', 404);
    await room.update({ is_active: false });
    res.json({ success: true, message: 'Room deactivated' });
  } catch (err) { next(err); }
};

// GET /api/rooms/types
const getRoomTypes = async (req, res, next) => {
  try {
    const types = await RoomType.findAll({ order: [['base_price', 'ASC']] });
    res.json({ success: true, data: types });
  } catch (err) { next(err); }
};

// POST /api/rooms/types
const createRoomType = async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const body = req.body || {};
    const price = parseVndPrice(body.base_price);
    if (typeof body.name !== 'string' || body.name.trim().length < 1 || body.name.trim().length > 50) {
      throw createError('Tên loại phòng không hợp lệ', 400);
    }
    const allowedFields = ['name', 'description', 'max_guests', 'amenities', 'image_url'];
    const typeData = {};
    allowedFields.forEach((field) => {
      if (body[field] !== undefined) typeData[field] = field === 'name' ? body[field].trim() : body[field];
    });
    typeData.base_price = price;
    const type = await RoomType.create(typeData, { transaction });
    await writeAuditLog({
      actorId: req.user.id,
      actorRole: req.user.role?.name,
      action: 'CREATE_ROOM_TYPE',
      entityType: 'room_type',
      entityId: type.id,
      newValue: { name: type.name, base_price: price },
      ip: req.ip,
      transaction,
    });
    await transaction.commit();
    res.status(201).json({ success: true, message: 'Room type created', data: type });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

const updateRoomTypePrice = async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw createError('Mã loại phòng không hợp lệ', 400);
    const price = parseVndPrice(req.body?.price);
    const type = await RoomType.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!type) throw createError('Room type not found', 404);

    const oldPrice = Number(type.base_price);
    if (oldPrice !== price) {
      await type.update({ base_price: price }, { transaction });
      await writeAuditLog({
        actorId: req.user.id,
        actorRole: req.user.role?.name,
        action: 'UPDATE_ROOM_TYPE_PRICE',
        entityType: 'room_type',
        entityId: type.id,
        oldValue: { base_price: oldPrice },
        newValue: { base_price: price },
        ip: req.ip,
        transaction,
      });
    }
    await transaction.commit();
    res.json({ success: true, data: type });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

module.exports = {
  getAllRooms,
  getAvailableRooms,
  getRoomById,
  createRoom,
  updateRoom,
  updateRoomStatus,
  deleteRoom,
  getRoomTypes,
  createRoomType,
  updateRoomTypePrice,
};
