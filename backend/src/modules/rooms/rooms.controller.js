const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize, Room, RoomType, Booking, HotelBranch, Hotel, City } = require('../../models');
const { createError } = require('../../middlewares/errorHandler');
const { parseVndPrice } = require('../../utils/price');
const { writeAuditLog } = require('../../services/auditLog.service');

const ROOM_ALLOWED_FIELDS = [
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

const ROOM_UPLOAD_DIR = path.resolve(__dirname, '../../../uploads/rooms');
const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const normalizeRoomImageUrl = (value) => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw createError('Đường dẫn ảnh thumbnail không hợp lệ', 400);
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 255) {
    throw createError('Đường dẫn ảnh thumbnail không được vượt quá 255 ký tự', 400);
  }
  if (trimmed.startsWith('/uploads/')) {
    if (trimmed.includes('..') || trimmed.includes('\\')) {
      throw createError('Đường dẫn ảnh thumbnail không hợp lệ', 400);
    }
    return trimmed;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw createError('URL ảnh thumbnail không hợp lệ (chỉ chấp nhận http://, https:// hoặc ảnh tải lên)', 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw createError('URL ảnh thumbnail chỉ chấp nhận giao thức http:// hoặc https://', 400);
  }
  return trimmed;
};

const matchesImageSignature = (buffer, ext) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  if (ext === 'jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === 'png') {
    return (
      buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
      buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
    );
  }
  if (ext === 'webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
};

const pickAllowedRoomFields = (body) => {
  const roomData = {};
  ROOM_ALLOWED_FIELDS.forEach((field) => {
    if (body[field] !== undefined) {
      roomData[field] = field === 'image_url' ? normalizeRoomImageUrl(body[field]) : body[field];
    }
  });
  return roomData;
};

const buildRoomInclude = (typeWhere) => [
  { model: RoomType, as: 'roomType', ...(typeWhere ? { where: typeWhere } : {}) },
  {
    model: HotelBranch,
    as: 'branch',
    attributes: ['id', 'hotel_id', 'name', 'code', 'city', 'region', 'address'],
    include: [
      {
        model: Hotel,
        as: 'hotel',
        attributes: ['id', 'name', 'city', 'city_id', 'address'],
        include: [
          { model: City, as: 'cityDetails', attributes: ['id', 'name', 'slug'] },
        ],
      },
    ],
  },
];

// GET /api/rooms
const getAllRooms = async (req, res, next) => {
  try {
    const { status, floor, type, hotel_branch_id, hotel_id, city_id, city } = req.query;
    const where = { is_active: true };
    if (status) where.status = status;
    if (floor) where.floor = parseInt(floor, 10);
    if (hotel_branch_id) where.hotel_branch_id = parseInt(hotel_branch_id, 10);

    if (hotel_id || city_id || city) {
      const branchWhere = {};
      if (hotel_id) branchWhere.hotel_id = parseInt(hotel_id, 10);
      if (city_id) {
        const hotelsInCity = await Hotel.findAll({
          where: { city_id: parseInt(city_id, 10) },
          attributes: ['id'],
        });
        const hotelIds = hotelsInCity.map((h) => h.id);
        branchWhere.hotel_id = hotel_id
          ? (hotelIds.includes(parseInt(hotel_id, 10)) ? parseInt(hotel_id, 10) : -1)
          : { [Op.in]: hotelIds.length ? hotelIds : [-1] };
      } else if (city) {
        branchWhere.city = city;
      }
      const branches = await HotelBranch.findAll({
        where: branchWhere,
        attributes: ['id'],
      });
      const branchIds = branches.map((b) => b.id);
      if (where.hotel_branch_id) {
        if (!branchIds.includes(where.hotel_branch_id)) {
          return res.json({ success: true, data: [] });
        }
      } else {
        where.hotel_branch_id = { [Op.in]: branchIds.length ? branchIds : [-1] };
      }
    }

    const typeWhere = type ? { name: type } : undefined;
    const rooms = await Room.findAll({
      where,
      include: buildRoomInclude(typeWhere),
      order: [['hotel_branch_id', 'ASC'], ['floor', 'ASC'], ['room_number', 'ASC']],
    });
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
      include: buildRoomInclude(),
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

    const roomData = pickAllowedRoomFields(req.body);

    const room = await Room.create(roomData);
    const fullRoom = await Room.findByPk(room.id, { include: buildRoomInclude() });
    res.status(201).json({ success: true, message: 'Room created', data: fullRoom });
  } catch (err) { next(err); }
};

// PUT /api/rooms/:id
const updateRoom = async (req, res, next) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      throw createError('Room data must be an object', 400);
    }
    const room = await Room.findByPk(req.params.id);
    if (!room) throw createError('Room not found', 404);
    const roomData = pickAllowedRoomFields(req.body);
    await room.update(roomData);
    const updated = await Room.findByPk(room.id, { include: buildRoomInclude() });
    res.json({ success: true, message: 'Room updated', data: updated });
  } catch (err) { next(err); }
};

// POST /api/rooms/thumbnail
const uploadRoomThumbnail = async (req, res, next) => {
  try {
    const dataUrl = req.body?.image_data;
    if (typeof dataUrl !== 'string') {
      throw createError('Vui lòng chọn tệp ảnh hợp lệ (JPG, PNG, WEBP)', 400);
    }
    const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
    if (!match) {
      throw createError('Định dạng ảnh không được hỗ trợ. Chỉ chấp nhận JPG, PNG hoặc WEBP.', 400);
    }
    const mime = match[1].toLowerCase();
    const ext = ALLOWED_IMAGE_MIME[mime];
    const base64Body = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(base64Body, 'base64');
    if (!buffer.length || buffer.length > MAX_THUMBNAIL_BYTES) {
      throw createError('Kích thước ảnh phải lớn hơn 0 và không vượt quá 5 MB.', 400);
    }
    if (!matchesImageSignature(buffer, ext)) {
      throw createError('Nội dung tệp ảnh không hợp lệ.', 400);
    }

    fs.mkdirSync(ROOM_UPLOAD_DIR, { recursive: true });
    const filename = `${crypto.randomUUID()}.${ext}`;
    const fullPath = path.join(ROOM_UPLOAD_DIR, filename);
    fs.writeFileSync(fullPath, buffer);

    res.status(201).json({
      success: true,
      message: 'Đã tải lên ảnh thumbnail',
      data: { image_url: `/uploads/rooms/${filename}` },
    });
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
  uploadRoomThumbnail,
  updateRoomStatus,
  deleteRoom,
  getRoomTypes,
  createRoomType,
  updateRoomTypePrice,
};
