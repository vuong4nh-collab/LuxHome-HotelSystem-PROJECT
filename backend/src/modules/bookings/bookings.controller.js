const crypto = require('crypto');
const { Op, literal } = require('sequelize');
const {
  sequelize,
  Booking,
  Customer,
  Room,
  RoomType,
  Invoice,
  Notification,
  StayRegistration,
  CheckoutIdempotency,
} = require('../../models');
const { createError } = require('../../middlewares/errorHandler');
const { isStaffUser } = require('../../middlewares/auth');
const {
  generateBookingCode,
  generateShortCode,
} = require('../../utils/bookingCode');
const { encryptIdNumber, decryptIdNumber } = require('../../utils/idEncryption');
const emailService = require('../../services/email.service');
const { issueGuestPaymentAccessToken } = require('../../services/guestPaymentAccess.service');
const { writeAuditLog } = require('../../services/auditLog.service');

const lookupIdempotency = new Map();
const BOOKING_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

const safeModelCreate = async (Model, payload, options = {}) => {
  try {
    return await Model.create(payload, options);
  } catch (err) {
    const message = err?.parent?.message || err?.message || '';
    const missingColumns = [...message.matchAll(/Unknown column '([^']+)'/g)].map((match) => match[1]);
    if (missingColumns.length > 0) {
      const safePayload = Object.fromEntries(
        Object.entries(payload).filter(([key]) => !missingColumns.includes(key))
      );
      if (Object.keys(safePayload).length === 0) {
        return null;
      }
      return Model.create(safePayload, options);
    }

    if (/Unknown table|doesn't exist/.test(message)) {
      return null;
    }

    throw err;
  }
};

const isValidDateOnly = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const isPreCheckInWindowOpen = (checkinDate) => {
  const checkinStart = new Date(`${checkinDate}T00:00:00+07:00`).getTime();
  return Number.isFinite(checkinStart) && Date.now() >= checkinStart - 24 * 60 * 60 * 1000;
};

const isBookingOwner = async (booking, userId) => {
  const customer = await Customer.findOne({ where: { user_id: userId }, attributes: ['id'] });
  return Boolean(customer && booking.customer_id === customer.id);
};

const writeBookingAudit = (req, action, bookingId, newValue, transaction) =>
  writeAuditLog({
    actorId: req.user.id,
    actorRole: req.user.role?.name,
    action,
    entityType: 'booking',
    entityId: bookingId,
    newValue,
    ip: req.ip,
    transaction,
  });

const generateUniqueShortCode = async (transaction) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const shortCode = generateShortCode();
    const existing = await Booking.findOne({
      where: { short_code: shortCode },
      attributes: ['id'],
      transaction,
    });
    if (!existing) return shortCode;
  }
  throw createError('Không thể tạo mã nhận phòng duy nhất, vui lòng thử lại', 503, 'SHORT_CODE_UNAVAILABLE');
};

const getVietnamDate = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
}).format(new Date());

const normalizeLookupPayload = (reqBody = {}) => {
  const clean = { ...reqBody };
  clean.query = String(clean.query || clean.q || '').trim();
  clean.guestName = String(clean.guestName || clean.guest_name || '').trim();
  clean.phone = String(clean.phone || '').trim();
  clean.bookingCode = String(clean.bookingCode || clean.booking_code || '').trim().toUpperCase();
  clean.shortCode = String(clean.shortCode || clean.short_code || '').trim().toUpperCase();
  clean.email = String(clean.email || '').trim().toLowerCase();
  return clean;
};

const escapeLikePattern = (value) => value.replace(/[\\%_]/g, '\\$&');

const buildPhoneConditions = (phone) => {
  const digits = phone.replace(/\D/g, '');
  const variants = new Set([digits]);
  if (digits.startsWith('0')) variants.add(`84${digits.slice(1)}`);
  if (digits.startsWith('84')) variants.add(`0${digits.slice(2)}`);

  return {
    [Op.or]: [...variants].filter(Boolean).flatMap((variant) => [
      { '$customer.phone$': { [Op.like]: `%${variant}%` } },
      { booker_phone: { [Op.like]: `%${variant}%` } },
    ]),
  };
};

const findStaffBookingCandidates = async (filters) => {
  const conditions = [];
  const codeValues = [filters.bookingCode, filters.shortCode].filter(Boolean);

  if (codeValues.length) {
    conditions.push({
      [Op.or]: codeValues.flatMap((code) => {
        const normalizedCode = code.replace(/[\s\-_/]/g, '');
        return [
          { booking_code: code },
          { booking_code: normalizedCode },
          { short_code: code },
          { short_code: normalizedCode },
        ];
      }),
    });
  }
  if (filters.email) {
    conditions.push({
      [Op.or]: [
        { '$customer.email$': filters.email },
        { booker_email: filters.email },
        { guest_email: filters.email },
      ],
    });
  }
  if (filters.phone) {
    const digits = filters.phone.replace(/\D/g, '');
    if (digits.length < 3) throw createError('Số điện thoại cần ít nhất 3 chữ số', 400);
    conditions.push(buildPhoneConditions(filters.phone));
  }
  if (filters.guestName) {
    const namePattern = `%${escapeLikePattern(filters.guestName)}%`;
    conditions.push({
      [Op.or]: [
        { '$customer.full_name$': { [Op.like]: namePattern } },
        { guest_name: { [Op.like]: namePattern } },
        { booker_name: { [Op.like]: namePattern } },
      ],
    });
  }
  if (filters.query) {
    const query = filters.query;
    const upperQuery = query.toUpperCase();
    const normalizedCode = upperQuery.replace(/[\s\-_/]/g, '');
    const pattern = `%${escapeLikePattern(query)}%`;
    const searchConditions = [
      { short_code: upperQuery },
      { short_code: normalizedCode },
      { booking_code: upperQuery },
      { booking_code: normalizedCode },
      { short_code: { [Op.like]: `%${escapeLikePattern(normalizedCode)}%` } },
      { '$customer.full_name$': { [Op.like]: pattern } },
      { guest_name: { [Op.like]: pattern } },
      { booker_name: { [Op.like]: pattern } },
      { '$customer.email$': query.toLowerCase() },
      { booker_email: query.toLowerCase() },
      { guest_email: query.toLowerCase() },
      { '$room.room_number$': { [Op.like]: pattern } },
    ];
    if (/^\d+$/.test(query)) searchConditions.push({ id: Number(query) });
    if (query.replace(/\D/g, '').length >= 3) searchConditions.push(buildPhoneConditions(query));
    conditions.push({ [Op.or]: searchConditions });
  }
  if (!conditions.length) throw createError('Vui lòng nhập mã đơn, SĐT, họ tên hoặc email', 400);

  const bookings = await Booking.findAll({
    where: {
      status: { [Op.in]: ['Confirmed', 'PreCheckedIn', 'CheckedIn'] },
      [Op.and]: conditions,
    },
    attributes: [
      'id', 'booking_code', 'short_code', 'status', 'checkin_date', 'checkout_date',
      'booking_date', 'num_guests', 'checkout_requested_at', 'guest_name', 'booker_name',
      'guest_email', 'booker_email', 'booker_phone',
    ],
    include: [
      { model: Customer, as: 'customer', attributes: ['full_name', 'email', 'phone'] },
      {
        model: Room,
        as: 'room',
        attributes: ['room_number'],
        include: [{ model: RoomType, as: 'roomType', attributes: ['name'] }],
      },
    ],
    order: [['checkin_date', 'ASC']],
    limit: 20,
  });

  return bookings.map((booking) => {
    const phone = booking.customer?.phone || booking.booker_phone || '';
    return {
      id: booking.id,
      booking_code: booking.booking_code,
      short_code: booking.short_code,
      status: booking.status,
      booking_date: booking.booking_date,
      checkin_date: booking.checkin_date,
      checkout_date: booking.checkout_date,
      guest_name: booking.guest_name || booking.customer?.full_name || booking.booker_name,
      room_type: booking.room?.roomType?.name || null,
      room_number: booking.room?.room_number || null,
      phone_last4: phone.slice(-4),
    };
  });
};

// GET /api/bookings
const getAllBookings = async (req, res, next) => {
  try {
    const { status, customer_id, room_id, page = 1, limit = 20, from, to, q = '' } = req.query;
    const pageNumber = Number.parseInt(page, 10);
    const pageSize = Number.parseInt(limit, 10);
    const search = String(q).trim();
    if (!Number.isInteger(pageNumber) || pageNumber < 1
      || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw createError('page and limit must be positive integers; limit cannot exceed 100', 400);
    }
    if (search.length > 100) throw createError('Search query is too long', 400);
    if ((from && !isValidDateOnly(String(from))) || (to && !isValidDateOnly(String(to)))) {
      throw createError('from and to must be valid dates in YYYY-MM-DD format', 400);
    }
    if (from && to && from > to) throw createError('from must be on or before to', 400);

    const where = {};
    if (status) where.status = status;
    if (customer_id) where.customer_id = customer_id;
    if (room_id) where.room_id = room_id;
    if (from || to) {
      where.checkin_date = {
        ...(from ? { [Op.gte]: from } : {}),
        ...(to ? { [Op.lte]: to } : {}),
      };
    }
    if (search) {
      const like = { [Op.like]: `%${search}%` };
      where[Op.or] = [
        { booking_code: like },
        { booker_name: like },
        { booker_phone: like },
        { guest_name: like },
        { guest_phone: like },
        { '$customer.full_name$': like },
        { '$customer.phone$': like },
        ...( /^\d+$/.test(search) ? [{ id: Number(search) }] : []),
      ];
    }

    const offset = (pageNumber - 1) * pageSize;
    const { count, rows } = await Booking.findAndCountAll({
      where,
      include: [
        { model: Customer, as: 'customer', attributes: ['id','full_name','email','phone'] },
        { model: Room, as: 'room', include: [{ model: RoomType, as: 'roomType' }] },
      ],
      order: [
        [literal('CASE WHEN checkin_date >= CURDATE() THEN 0 ELSE 1 END'), 'ASC'],
        [literal('CASE WHEN checkin_date >= CURDATE() THEN checkin_date END'), 'ASC'],
        [literal('CASE WHEN checkin_date < CURDATE() THEN checkin_date END'), 'DESC'],
        ['booking_date', 'DESC'],
      ],
      limit: pageSize, offset,
    });
    res.json({ success: true, data: rows, total: count, page: pageNumber, totalPages: Math.ceil(count / pageSize) });
  } catch (err) { next(err); }
};

// GET /api/bookings/:id
const getBookingById = async (req, res, next) => {
  try {
    const booking = await Booking.findByPk(req.params.id, {
      include: [
        { model: Customer, as: 'customer' },
        { model: Room, as: 'room', include: [{ model: RoomType, as: 'roomType' }] },
        { model: Invoice, as: 'invoice' },
      ],
    });
    if (!booking) throw createError('Booking not found', 404);

    // AUD-008: Chống IDOR — Khách hàng chỉ được xem/hủy booking của chính mình
    const isStaff = isStaffUser(req.user);
    if (!isStaff) {
      const cust = await Customer.findOne({ where: { user_id: req.user.id } });
      if (!cust || booking.customer_id !== cust.id) {
        throw createError('Bạn không có quyền truy cập đặt phòng này', 403);
      }
    }

    res.json({ success: true, data: booking });
  } catch (err) { next(err); }
};

const getCheckinInfo = async (req, res, next) => {
  try {
    const booking = await Booking.findByPk(req.params.id, {
      attributes: [
        'id', 'booking_code', 'short_code', 'status', 'checkin_date', 'checkout_date',
        'num_guests', 'eta', 'special_requests', 'checkout_requested_at',
        'checkout_request_note', 'late_checkout_requested', 'room_id', 'room_price_total',
      ],
      include: [
        {
          model: Room,
          as: 'room',
          attributes: ['id', 'room_number'],
          include: [{ model: RoomType, as: 'roomType', attributes: ['name', 'max_guests'] }],
        },
        {
          model: StayRegistration,
          as: 'stayRegistrations',
          attributes: ['id', 'full_name', 'doc_type', 'id_number_last4', 'phone', 'is_primary'],
        },
        {
          model: Invoice,
          as: 'invoice',
          attributes: ['invoice_number', 'total_amount', 'status', 'issued_at'],
        },
      ],
    });
    if (!booking) throw createError('Booking not found', 404);
    if (!isStaffUser(req.user) && !(await isBookingOwner(booking, req.user.id))) {
      throw createError('Bạn không có quyền truy cập đặt phòng này', 404);
    }

    res.json({
      success: true,
      data: {
        ...booking.toJSON(),
        stayRegistrations: (booking.stayRegistrations || []).map((guest) => ({
          id: guest.id,
          full_name: guest.full_name,
          doc_type: guest.doc_type,
          id_number_masked: guest.id_number_last4 ? `****${guest.id_number_last4}` : '****',
          phone: guest.phone,
          is_primary: guest.is_primary,
          can_reveal: Boolean(guest.id_number_last4),
        })),
      },
    });
  } catch (err) { next(err); }
};

const preCheckIn = async (req, res, next) => {
  let transaction;
  try {
    if (!['Admin', 'Receptionist'].includes(req.user?.role?.name)) {
      throw createError('Chỉ lễ tân hoặc admin được khai báo thông tin nhận phòng', 403);
    }

    const { guests, eta, special_requests: specialRequests, agreed } = req.body || {};
    if (agreed !== true) throw createError('Cần xác nhận cam kết thông tin chính xác', 400);
    if (!Array.isArray(guests) || guests.length < 1 || guests.length > 10) {
      throw createError('Cần khai báo từ 1 đến 10 khách lưu trú', 400);
    }
    if (!['12:00', '14:00', '16:00', '18:00', '20:00'].includes(eta)) {
      throw createError('Giờ đến dự kiến không hợp lệ', 400);
    }
    if (specialRequests != null && (typeof specialRequests !== 'string' || specialRequests.trim().length > 255)) {
      throw createError('Yêu cầu tiện ích tối đa 255 ký tự', 400);
    }

    const normalizedGuests = guests.map((guest) => {
      const fullName = String(guest?.full_name || '').trim();
      const idNumber = String(guest?.id_number || '').trim();
      const idTypeInput = String(guest?.id_type || '').trim().toLowerCase();
      const phone = String(guest?.phone || '').trim();
      const idType = idTypeInput === 'cccd' ? 'CCCD'
        : idTypeInput === 'passport' ? 'PASSPORT'
          : null;
      if (!fullName || fullName.length > 120 || !idType) {
        throw createError('Họ tên hoặc loại giấy tờ không hợp lệ', 400);
      }
      if ((idType === 'CCCD' && !/^\d{12}$/.test(idNumber))
        || (idType === 'PASSPORT' && !/^[a-zA-Z0-9]{6,9}$/.test(idNumber))) {
        throw createError('Số CCCD hoặc hộ chiếu không đúng định dạng', 400);
      }
      if (phone && !/^(?:\+?84|0)\d{9,10}$/.test(phone)) {
        throw createError('Số điện thoại Việt Nam không hợp lệ', 400);
      }
      return { fullName, idNumber, idType, phone };
    });

    const booking = await Booking.findByPk(req.params.id);
    if (!booking) throw createError('Booking not found', 404);
    transaction = await sequelize.transaction();
    const lockedBooking = await Booking.findByPk(req.params.id, {
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
    if (!lockedBooking || !['Confirmed', 'PreCheckedIn'].includes(lockedBooking.status)) {
      throw createError('Đơn chưa đủ điều kiện khai báo trước', 409);
    }
    if (!isPreCheckInWindowOpen(lockedBooking.checkin_date)) {
      throw createError('Chỉ có thể khai báo trong vòng 24 giờ trước ngày nhận phòng', 409);
    }

    const room = await Room.findByPk(lockedBooking.room_id, {
      include: [{ model: RoomType, as: 'roomType', attributes: ['max_guests'] }],
      transaction,
    });
    if (!room?.roomType || normalizedGuests.length > Number(room.roomType.max_guests || 1)) {
      throw createError('Số khách vượt quá sức chứa của loại phòng đã đặt', 400);
    }

    await StayRegistration.destroy({ where: { booking_id: lockedBooking.id }, transaction });
    for (const [index, guest] of normalizedGuests.entries()) {
      await StayRegistration.create({
        booking_id: lockedBooking.id,
        booking_room_id: lockedBooking.room_id,
        full_name: guest.fullName,
        doc_type: guest.idType,
        doc_number_enc: encryptIdNumber(guest.idNumber),
        id_number_last4: guest.idNumber.slice(-4),
        phone: guest.phone || null,
        is_primary: index === 0,
        registered_by: req.user.id,
      }, { transaction });
    }

    await lockedBooking.update({
      status: 'PreCheckedIn',
      eta,
      special_requests: specialRequests?.trim() || null,
    }, { transaction });
    await writeBookingAudit(req, 'PRE_CHECK_IN', lockedBooking.id, {
      guest_count: normalizedGuests.length,
    }, transaction);
    await transaction.commit();

    res.json({ success: true, data: { status: 'PreCheckedIn', short_code: lockedBooking.short_code } });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

const requestCheckOut = async (req, res, next) => {
  let transaction;
  try {
    const booking = await Booking.findByPk(req.params.id);
    if (!booking) throw createError('Booking not found', 404);
    if (!(await isBookingOwner(booking, req.user.id))) {
      throw createError('Bạn không có quyền truy cập đặt phòng này', 404);
    }
    if (booking.status !== 'CheckedIn') throw createError('Đơn chưa check-in', 409);

    const note = String(req.body?.note || '').trim();
    if (note.length > 255) throw createError('Ghi chú tối đa 255 ký tự', 400);
    if (req.body?.late_checkout != null && typeof req.body.late_checkout !== 'boolean') {
      throw createError('Yêu cầu trả muộn không hợp lệ', 400);
    }

    transaction = await sequelize.transaction();
    const lockedBooking = await Booking.findByPk(req.params.id, {
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
    if (!lockedBooking || lockedBooking.status !== 'CheckedIn') {
      throw createError('Đơn chưa check-in hoặc đã check-out', 409);
    }

    const requestedAt = lockedBooking.checkout_requested_at || new Date();
    await lockedBooking.update({
      checkout_requested_at: requestedAt,
      checkout_request_note: note || null,
      late_checkout_requested: req.body?.late_checkout === true,
    }, { transaction });
    await writeBookingAudit(req, 'CHECK_OUT_REQUEST', lockedBooking.id, {
      late_checkout_requested: req.body?.late_checkout === true,
      note: note || null,
    }, transaction);
    await transaction.commit();

    res.json({ success: true, data: { status: 'CheckedIn', checkout_requested_at: requestedAt } });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

const getStaffLookup = async (req, res, next) => {
  try {
    const query = String(req.query.q || '').trim();
    if (query.length < 3) return res.json({ success: true, data: [] });
    if (query.length > 100) throw createError('Từ khóa tìm kiếm quá dài', 400);
    const data = await findStaffBookingCandidates({ query });
    res.json({ success: true, data });
  } catch (err) { next(err); }
};

const getStaffBookingDetails = async (req, res, next) => {
  try {
    const booking = await Booking.findByPk(req.params.id, {
      attributes: [
        'id', 'booking_code', 'short_code', 'status', 'checkin_date', 'checkout_date',
        'num_guests', 'eta', 'special_requests', 'checkout_requested_at',
        'checkout_request_note', 'late_checkout_requested', 'room_id',
      ],
      include: [
        { model: Customer, as: 'customer', attributes: ['full_name', 'email', 'phone'] },
        {
          model: Room,
          as: 'room',
          attributes: ['id', 'room_number'],
          include: [{ model: RoomType, as: 'roomType', attributes: ['id', 'name', 'max_guests'] }],
        },
        {
          model: StayRegistration,
          as: 'stayRegistrations',
          attributes: ['id', 'full_name', 'doc_type', 'id_number_last4', 'phone', 'is_primary'],
        },
      ],
    });
    if (!booking) throw createError('Booking not found', 404);
    res.json({
      success: true,
      data: {
        ...booking.toJSON(),
        stayRegistrations: (booking.stayRegistrations || []).map((guest) => ({
          id: guest.id,
          full_name: guest.full_name,
          doc_type: guest.doc_type,
          id_number_masked: guest.id_number_last4 ? `****${guest.id_number_last4}` : '****',
          phone: guest.phone,
          is_primary: guest.is_primary,
          can_reveal: Boolean(guest.id_number_last4),
        })),
      },
    });
  } catch (err) { next(err); }
};

const getStaffAvailableRooms = async (req, res, next) => {
  try {
    const booking = await Booking.findByPk(req.params.id, {
      attributes: ['id', 'room_id', 'hotel_branch_id'],
      include: [{ model: Room, as: 'room', attributes: ['room_type_id'] }],
    });
    if (!booking) throw createError('Booking not found', 404);

    const rooms = await Room.findAll({
      where: {
        room_type_id: booking.room?.room_type_id || -1,
        hotel_branch_id: booking.hotel_branch_id,
        is_active: true,
        [Op.or]: [
          { status: 'Available' },
          { id: booking.room_id, status: 'Reserved' },
        ],
      },
      attributes: ['id', 'room_number', 'floor', 'status'],
      include: [{ model: RoomType, as: 'roomType', attributes: ['name'] }],
      order: [['room_number', 'ASC']],
    });
    res.json({ success: true, data: rooms });
  } catch (err) { next(err); }
};

const revealGuestId = async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    const guestId = Number(req.body?.guest_id);
    if (!Number.isInteger(bookingId) || !Number.isInteger(guestId)) {
      throw createError('Booking hoặc khách lưu trú không hợp lệ', 400);
    }
    const guest = await StayRegistration.findOne({
      where: { id: guestId, booking_id: bookingId },
      attributes: ['id', 'doc_number_enc', 'id_number_last4'],
    });
    if (!guest) throw createError('Không tìm thấy khách lưu trú', 404);
    if (!guest.id_number_last4) {
      throw createError('Giấy tờ cũ cần được khai báo lại để bảo đảm an toàn', 409);
    }

    await writeBookingAudit(req, 'VIEW_GUEST_ID', bookingId, { guest_id: guest.id });
    res.json({ success: true, data: { id_number: decryptIdNumber(guest.doc_number_enc) } });
  } catch (err) { next(err); }
};

// POST /api/bookings
const createBooking = async (req, res, next) => {
  const rawIdempotencyKey = req.headers['idempotency-key'];
  if (rawIdempotencyKey !== undefined &&
      (typeof rawIdempotencyKey !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/.test(rawIdempotencyKey))) {
    return next(createError('Idempotency-Key không hợp lệ', 400, 'INVALID_IDEMPOTENCY_KEY'));
  }

  let transaction;
  try {
    transaction = await sequelize.transaction();
    let idempotencyRecord = null;
    if (rawIdempotencyKey) {
      const requestHash = crypto.createHash('sha256')
        .update(JSON.stringify({ userId: req.user?.id || null, body: req.body || {} }))
        .digest('hex');
      const scopedKey = `booking:${crypto.createHash('sha256')
        .update(`${req.user?.id || 'guest'}:${rawIdempotencyKey}`)
        .digest('hex')}`;
      const [record, created] = await CheckoutIdempotency.findOrCreate({
        where: { idempotency_key: scopedKey },
        defaults: {
          request_hash: requestHash,
          expires_at: new Date(Date.now() + BOOKING_IDEMPOTENCY_TTL_MS),
        },
        transaction,
      });

      if (!created) {
        if (new Date(record.expires_at).getTime() <= Date.now()) {
          await transaction.rollback();
          return next(createError(
            'Idempotency key đã hết hạn; vui lòng gửi yêu cầu mới',
            409,
            'IDEMPOTENCY_KEY_EXPIRED'
          ));
        }
        if (record.request_hash !== requestHash) {
          await transaction.rollback();
          return next(createError(
            'Idempotency key đã được dùng cho yêu cầu khác',
            409,
            'IDEMPOTENCY_KEY_REUSED'
          ));
        }
        if (!record.response_json) {
          await transaction.rollback();
          return next(createError(
            'Yêu cầu đặt phòng với khóa này đang được xử lý',
            409,
            'BOOKING_IN_PROGRESS'
          ));
        }

        const cachedResponse = { ...record.response_json };
        delete cachedResponse.paymentAccessToken;
        if (!req.user && cachedResponse.data?.id) {
          cachedResponse.paymentAccessToken = await issueGuestPaymentAccessToken({
            resourceType: 'booking',
            resourceId: cachedResponse.data.id,
            transaction,
          });
          await transaction.commit();
        } else {
          await transaction.rollback();
        }
        return res.status(201).json(cachedResponse);
      }

      idempotencyRecord = record;
    }

    const {
      customer_id,
      room_id,
      room_type_id,
      hotel_branch_id,
      checkin_date,
      checkout_date,
      num_guests,
      special_requests,
      guest_name,
      guest_email,
      guest_phone,
      booker_name,
      booker_email,
      booker_phone,
    } = req.body;

    const normalizedGuestName = String(guest_name || booker_name || req.user?.full_name || 'Khách vãng lai').trim();
    const normalizedGuestEmail = String(guest_email || booker_email || req.user?.email || '').trim().toLowerCase();
    const normalizedGuestPhone = String(guest_phone || booker_phone || req.user?.phone || '').trim();
    const normalizedBookerName = String(booker_name || req.user?.full_name || normalizedGuestName).trim();
    const normalizedBookerEmail = String(booker_email || req.user?.email || normalizedGuestEmail).trim().toLowerCase();
    const normalizedBookerPhone = String(booker_phone || guest_phone || req.user?.phone || '').trim();

    if (isStaffUser(req.user) && !/^0\d{9}$/.test(normalizedBookerPhone)) {
      throw createError(
        'Số điện thoại phải gồm 10 chữ số và bắt đầu bằng 0',
        400,
        'INVALID_PHONE'
      );
    }

    let targetCustomerId = customer_id;
    if (!targetCustomerId) {
      if (normalizedGuestEmail) {
        let customer = await Customer.findOne({ where: { email: normalizedGuestEmail }, transaction });
        if (!customer) {
          customer = await Customer.create({
            full_name: normalizedGuestName,
            email: normalizedGuestEmail,
            phone: normalizedGuestPhone || '',
            id_type: 'Other',
            id_number: `GUEST-${Date.now()}`,
            nationality: 'Vietnamese',
          }, { transaction });
        }
        targetCustomerId = customer.id;
      } else if (req.user) {
        const cust = await Customer.findOne({ where: { user_id: req.user.id }, transaction });
        if (cust) targetCustomerId = cust.id;
      }
    }

    if (!targetCustomerId) throw createError('Thông tin khách hàng là bắt buộc', 400);

    let room = null;
    let resolvedRoomId = room_id;

    if (!resolvedRoomId && room_type_id) {
      room = await Room.findOne({
        where: {
          room_type_id,
          status: { [Op.in]: ['Available', 'Reserved'] },
          is_active: true,
          hotel_branch_id: hotel_branch_id || 1,
        },
        include: [{ model: RoomType, as: 'roomType' }],
        order: [['id', 'ASC']],
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (!room) {
        throw createError(
          'Room is already booked for the selected dates',
          409,
          'ROOM_NOT_AVAILABLE'
        );
      }
      resolvedRoomId = room.id;
    }

    if (!resolvedRoomId) throw createError('Room selection is required', 400);

    room = await Room.findByPk(resolvedRoomId, {
      include: [{ model: RoomType, as: 'roomType' }],
      lock: transaction.LOCK.UPDATE,
      transaction,
    });

    if (!room) throw createError('Room not found', 404);
    if (!room.is_active || !['Available', 'Reserved'].includes(room.status)) {
      throw createError(
        'Room is already booked for the selected dates',
        409,
        'ROOM_NOT_AVAILABLE'
      );
    }

    const conflict = await Booking.findOne({
      where: {
        room_id: resolvedRoomId,
        status: { [Op.in]: ['Pending','Confirmed','PreCheckedIn','CheckedIn'] },
        checkin_date: { [Op.lt]: checkout_date },
        checkout_date: { [Op.gt]: checkin_date },
      },
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
    if (conflict) {
      throw createError(
        'Room is already booked for the selected dates',
        409,
        'ROOM_NOT_AVAILABLE'
      );
    }

    const cin = new Date(checkin_date);
    const cout = new Date(checkout_date);
    const nights = Math.ceil((cout - cin) / (1000 * 60 * 60 * 24));
    if (Number.isNaN(nights) || nights < 1) throw createError('Checkout must be after checkin', 400);

    const pricePerNight = parseFloat(room.roomType?.base_price ?? 0) || 0;
    const roomPriceTotal = pricePerNight * nights;
    const bookingCode = generateBookingCode();
    const shortCode = await generateUniqueShortCode(transaction);
    const policySnapshot = {
      checkInDate: checkin_date,
      checkOutDate: checkout_date,
      roomType: room.roomType?.name || room_type_id || 'room',
      numGuests: num_guests || 1,
      earlyCheckIn: 'subject to availability',
      lateCheckOut: 'subject to availability',
      cancellationPolicy: 'standard',
    };

    const bookingPayload = {
      customer_id: targetCustomerId,
      hotel_branch_id: hotel_branch_id || room.hotel_branch_id,
      room_id: resolvedRoomId,
      booking_code: bookingCode,
      short_code: shortCode,
      booker_name: normalizedBookerName,
      booker_email: normalizedBookerEmail,
      booker_phone: normalizedBookerPhone,
      guest_name: normalizedGuestName,
      guest_email: normalizedGuestEmail || null,
      checkin_date,
      checkout_date,
      num_guests: num_guests || 1,
      special_requests,
      status: 'Confirmed',
      room_price_per_night: pricePerNight,
      room_price_total: roomPriceTotal,
      paid_amount: 0,
      policy_snapshot: policySnapshot,
      booking_source: req.user?.role?.name === 'Customer' ? 'Web' : 'Staff',
    };

    let booking;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        booking = await safeModelCreate(Booking, bookingPayload, { transaction });
        if (!booking?.short_code) {
          throw createError(
            'Cần áp dụng migration check-in mới trước khi tạo đặt phòng',
            503,
            'CHECKIN_MIGRATION_REQUIRED'
          );
        }
        break;
      } catch (error) {
        const duplicateShortCode = error.name === 'SequelizeUniqueConstraintError'
          && error.errors?.some((item) => item.path === 'short_code');
        if (!duplicateShortCode || attempt === 4) throw error;
        bookingPayload.short_code = await generateUniqueShortCode(transaction);
      }
    }

    await room.update({ status: 'Reserved' }, { transaction });

    await Notification.create({
      user_id: null,
      type: 'Booking',
      title: 'Đặt phòng mới',
      message: `Có booking mới cho phòng ${room.room_number} (${checkin_date} → ${checkout_date})`,
      related_id: booking.id,
      related_type: 'booking',
    }, { transaction });

    const fullBooking = await Booking.findByPk(booking.id, {
      include: [
        { model: Customer, as: 'customer', attributes: ['id','full_name','email','phone'] },
        { model: Room, as: 'room', include: [{ model: RoomType, as: 'roomType' }] },
      ],
      transaction,
    });

    const responsePayload = {
      success: true,
      message: 'Booking created successfully',
      bookingCode: booking?.booking_code || bookingCode,
      ...(req.user ? {} : {
        paymentAccessToken: await issueGuestPaymentAccessToken({
          resourceType: 'booking',
          resourceId: booking.id,
          transaction,
        }),
      }),
      data: fullBooking,
      emailSent: false,
    };

    const idempotencyResponse = { ...responsePayload };
    delete idempotencyResponse.paymentAccessToken;
    if (idempotencyRecord) {
      await idempotencyRecord.update({ response_json: idempotencyResponse }, { transaction });
    }

    await transaction.commit();

    req.io?.emit('booking:new', { bookingId: booking.id, room_number: room.room_number });
    const emailResult = await emailService.sendBookingConfirmation({
      to: fullBooking?.guest_email || fullBooking?.booker_email || normalizedGuestEmail,
      name: fullBooking?.guest_name || normalizedGuestName,
      bookingCode: fullBooking?.booking_code || bookingCode,
      shortCode: fullBooking?.short_code || booking.short_code,
      checkIn: fullBooking?.checkin_date || checkin_date,
      checkOut: fullBooking?.checkout_date || checkout_date,
      roomName: fullBooking?.room?.roomType?.name || fullBooking?.room?.room_number,
      amount: fullBooking?.room_price_total || roomPriceTotal,
    });
    responsePayload.emailSent = emailResult.sent === true;
    if (idempotencyRecord) {
      try {
        idempotencyResponse.emailSent = responsePayload.emailSent;
        await idempotencyRecord.update({ response_json: idempotencyResponse });
      } catch (error) {
        console.error('[bookings] Failed to persist email delivery status:', error.message);
      }
    }

    res.status(201).json(responsePayload);
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

// POST /api/bookings/resend-confirmation
const resendBookingConfirmation = async (req, res, next) => {
  try {
    const bookingCode = String(req.body?.bookingCode || '').trim().toUpperCase();
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[A-Z0-9-]{4,32}$/.test(bookingCode) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 100) {
      throw createError('Mã đặt phòng hoặc email không hợp lệ', 400, 'INVALID_RESEND_REQUEST');
    }

    const booking = await Booking.findOne({
      where: {
        booking_code: bookingCode,
        status: { [Op.in]: ['Pending', 'Confirmed', 'PreCheckedIn', 'CheckedIn'] },
        [Op.or]: [{ guest_email: email }, { booker_email: email }],
      },
      include: [{ model: Room, as: 'room', include: [{ model: RoomType, as: 'roomType' }] }],
    });
    if (!booking) {
      throw createError('Không tìm thấy đặt phòng khớp với email đã nhập', 404, 'BOOKING_NOT_FOUND');
    }

    const emailResult = await emailService.sendBookingConfirmation({
      to: email,
      name: booking.guest_name || booking.booker_name,
      bookingCode: booking.booking_code,
      shortCode: booking.short_code,
      checkIn: booking.checkin_date,
      checkOut: booking.checkout_date,
      roomName: booking.room?.roomType?.name || booking.room?.room_number,
      amount: booking.room_price_total,
    });

    res.json({ success: true, emailSent: emailResult.sent === true });
  } catch (err) {
    next(err);
  }
};

// PUT /api/bookings/:id/confirm
const confirmBooking = async (req, res, next) => {
  try {
    const booking = await Booking.findByPk(req.params.id);
    if (!booking) throw createError('Booking not found', 404);
    if (booking.status !== 'Pending') throw createError('Booking cannot be confirmed', 400);

    await booking.update({ status: 'Confirmed', confirmed_by: req.user.id });
    req.io?.emit('booking:confirmed', { bookingId: booking.id });
    res.json({ success: true, message: 'Booking confirmed', data: booking });
  } catch (err) { next(err); }
};

// PUT /api/bookings/:id/cancel
const cancelBooking = async (req, res, next) => {
  try {
    const { cancellation_reason } = req.body;
    const booking = await Booking.findByPk(req.params.id, {
      include: [{ model: Room, as: 'room' }],
    });
    if (!booking) throw createError('Booking not found', 404);

    // AUD-008: Chống IDOR — Khách hàng chỉ được hủy booking của chính mình
    const isStaff = isStaffUser(req.user);
    if (!isStaff) {
      const cust = await Customer.findOne({ where: { user_id: req.user.id } });
      if (!cust || booking.customer_id !== cust.id) {
        throw createError('Bạn không có quyền hủy đặt phòng này', 403);
      }
    }

    if (['CheckedIn','CheckedOut','Cancelled'].includes(booking.status)) {
      throw createError('Cannot cancel this booking', 400);
    }
    if (Number(booking.paid_amount || 0) > 0) {
      throw createError(
        'Đặt phòng đã nhận thanh toán. Hãy xử lý hoàn tiền trước khi hủy.',
        409,
        'REFUND_REQUIRED'
      );
    }

    await booking.update({ status: 'Cancelled', cancellation_reason });
    // Free up the room
    if (booking.room) await booking.room.update({ status: 'Available' });

    req.io?.emit('booking:cancelled', { bookingId: booking.id, room_id: booking.room_id });
    res.json({ success: true, message: 'Booking cancelled', data: booking });
  } catch (err) { next(err); }
};

const lookupBooking = async (req, res, next) => {
  try {
    const payload = normalizeLookupPayload(req.body || {});
    const criteria = {
      query: payload.query,
      bookingCode: payload.bookingCode,
      shortCode: payload.shortCode,
      guestName: payload.guestName,
      phone: payload.phone,
      email: payload.email,
    };
    const searchLength = Object.values(criteria).filter(Boolean).reduce(
      (longest, value) => Math.max(longest, value.length),
      0
    );
    if (searchLength < 3) {
      throw createError('Vui lòng nhập mã đơn, SĐT, họ tên hoặc email (ít nhất 3 ký tự)', 400);
    }
    if (searchLength > 100) throw createError('Từ khóa tìm kiếm quá dài', 400);

    const data = await findStaffBookingCandidates(criteria);
    res.json({ success: true, data });
  } catch (err) { next(err); }
};

const getArrivals = async (req, res, next) => {
  try {
    const targetDate = req.query.date || getVietnamDate();
    const bookings = await Booking.findAll({
      where: { status: { [Op.in]: ['Confirmed', 'PreCheckedIn'] }, checkin_date: targetDate },
      include: [
        { model: Customer, as: 'customer', attributes: ['id','full_name','email','phone'] },
        { model: Room, as: 'room', include: [{ model: RoomType, as: 'roomType' }] },
      ],
      order: [['checkin_date', 'ASC']],
    });

    res.json({
      success: true,
      date: targetDate,
      data: bookings.map((booking) => ({
        id: booking.id,
        bookingCode: booking.booking_code,
        shortCode: booking.short_code,
        guestName: booking.guest_name || booking.customer?.full_name,
        roomType: booking.room?.roomType?.name || null,
        roomNumber: booking.room?.room_number || null,
        status: booking.status,
        phoneLast4: (booking.customer?.phone || booking.booker_phone || '').slice(-4),
        paidAmount: booking.paid_amount ?? 0,
        roomAssigned: Boolean(booking.room_id),
      })),
    });
  } catch (err) { next(err); }
};

const staffCheckIn = async (req, res, next) => {
  try {
    const bookingId = Number(req.params.bookingId || req.params.id);
    const idempotencyKey = req.headers['idempotency-key'] || req.headers['Idempotency-Key'];
    const cacheKey = idempotencyKey ? `${req.user?.id || 'anon'}:${bookingId}:${idempotencyKey}` : null;

    if (cacheKey && lookupIdempotency.has(cacheKey)) {
      return res.json(lookupIdempotency.get(cacheKey));
    }

    const { rooms = [], guests = [], collectPayment = {}, id_verified: idVerified } = req.body || {};
    const booking = await Booking.findByPk(bookingId, {
      include: [
        { model: Customer, as: 'customer' },
        { model: Room, as: 'room', include: [{ model: RoomType, as: 'roomType' }] },
      ],
    });

    if (!booking) throw createError('Booking not found', 404);
    if (!['Confirmed', 'PreCheckedIn'].includes(booking.status)) {
      throw createError(`Invalid status: ${booking.status}`, 409);
    }
    if (idVerified !== true) {
      throw createError('Cần xác nhận đã đối chiếu giấy tờ gốc', 400, 'ID_VERIFICATION_REQUIRED');
    }

    const targetRoomId = req.body?.room_id || (Array.isArray(rooms) && rooms[0]?.roomId) || booking.room_id;
    const targetRoom = await Room.findByPk(targetRoomId);
    if (!targetRoom) throw createError('ROOM_NOT_AVAILABLE', 400);

    const normalizedGuests = Array.isArray(guests) ? guests : [];
    const preregisteredGuests = await StayRegistration.findAll({
      where: { booking_id: booking.id },
      order: [['id', 'ASC']],
    });
    const hasEncryptedRegistrations = preregisteredGuests.length > 0
      && preregisteredGuests.every((guest) => Boolean(guest.id_number_last4));
    const checkinGuests = normalizedGuests.length ? normalizedGuests : hasEncryptedRegistrations
      ? preregisteredGuests.map((guest) => ({
        fullName: guest.full_name,
        docNumber: decryptIdNumber(guest.doc_number_enc),
        docType: guest.doc_type,
        phone: guest.phone,
      }))
      : [];
    if (!checkinGuests.length) throw createError('GUEST_DOC_REQUIRED', 400);
    if (checkinGuests.length > Number(booking.room?.roomType?.max_guests || 1)) {
      throw createError('Số khách vượt quá sức chứa của loại phòng đã đặt', 400);
    }

    const requiredAmount = Number(collectPayment.amount || 0);
    if (requiredAmount > 0 && Number(booking.paid_amount || 0) + requiredAmount < Number(booking.room_price_total || 0)) {
      throw createError('PAYMENT_REQUIRED', 400);
    }

    const transaction = await sequelize.transaction();
    try {
      const lockedBooking = await Booking.findByPk(bookingId, {
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      const lockedRoom = await Room.findByPk(targetRoom.id, {
        lock: transaction.LOCK.UPDATE,
        transaction,
      });

      if (!lockedBooking || !['Confirmed', 'PreCheckedIn'].includes(lockedBooking.status)) {
        throw createError('INVALID_STATUS', 409);
      }
      const currentBookingRoom = lockedRoom?.id === lockedBooking.room_id;
      if (!lockedRoom
        || !lockedRoom.is_active
        || lockedRoom.room_type_id !== booking.room?.room_type_id
        || lockedRoom.hotel_branch_id !== booking.hotel_branch_id
        || !(lockedRoom.status === 'Available' || (currentBookingRoom && lockedRoom.status === 'Reserved'))) {
        throw createError('ROOM_NOT_AVAILABLE', 400);
      }

      if (lockedBooking.room_id !== lockedRoom.id) {
        const previousRoom = await Room.findByPk(lockedBooking.room_id, {
          lock: transaction.LOCK.UPDATE,
          transaction,
        });
        if (previousRoom?.status === 'Reserved') {
          const otherReservation = await Booking.findOne({
            where: {
              id: { [Op.ne]: lockedBooking.id },
              room_id: previousRoom.id,
              status: { [Op.in]: ['Pending', 'Confirmed', 'PreCheckedIn', 'CheckedIn'] },
            },
            attributes: ['id'],
            transaction,
          });
          if (!otherReservation) await previousRoom.update({ status: 'Available' }, { transaction });
        }
      }

      await StayRegistration.destroy({ where: { booking_id: lockedBooking.id }, transaction });
      for (const guest of checkinGuests) {
        const fullName = String(guest.fullName || lockedBooking.guest_name || lockedBooking.customer?.full_name || '').trim();
        const docNumber = String(guest.docNumber || '').trim();
        const docType = String(guest.docType || 'CCCD').toUpperCase();
        const phone = String(guest.phone || '').trim();
        if (!fullName || fullName.length > 100 || !['CCCD', 'PASSPORT'].includes(docType)) {
          throw createError('Họ tên hoặc loại giấy tờ không hợp lệ', 400);
        }
        if ((docType === 'CCCD' && !/^\d{12}$/.test(docNumber))
          || (docType === 'PASSPORT' && !/^[a-zA-Z0-9]{6,9}$/.test(docNumber))) {
          throw createError('Số CCCD hoặc hộ chiếu không đúng định dạng', 400);
        }
        if (phone && !/^(?:\+?84|0)\d{9,10}$/.test(phone)) {
          throw createError('Số điện thoại Việt Nam không hợp lệ', 400);
        }
        const docNumberEncrypted = encryptIdNumber(docNumber);

        await StayRegistration.create({
          booking_id: lockedBooking.id,
          booking_room_id: lockedRoom.id,
          full_name: fullName,
          nationality: guest.nationality || 'VN',
          doc_type: docType,
          doc_number_enc: docNumberEncrypted,
          id_number_last4: docNumber.slice(-4),
          phone: phone || null,
          is_primary: checkinGuests.indexOf(guest) === 0,
          exception_reason: guest.exceptionReason || null,
          registered_by: req.user.id,
        }, { transaction });
      }

      const checkedInAt = new Date();
      await lockedRoom.update({ status: 'Occupied' }, { transaction });
      await lockedBooking.update({
        status: 'CheckedIn',
        actual_checkin: checkedInAt,
        checked_in_by: req.user.id,
        room_id: lockedRoom.id,
        paid_amount: Number(lockedBooking.paid_amount || 0) + Number(collectPayment.amount || 0),
      }, { transaction });
      const invoiceExists = await Invoice.findOne({
        where: { booking_id: lockedBooking.id },
        attributes: ['id'],
        transaction,
      });
      if (!invoiceExists) {
        await Invoice.create({
          booking_id: lockedBooking.id,
          hotel_branch_id: lockedBooking.hotel_branch_id || lockedRoom.hotel_branch_id,
          invoice_number: `INV-${new Date().getFullYear()}-${String(lockedBooking.id).padStart(5, '0')}`,
          customer_id: lockedBooking.customer_id,
          room_charge: Number(lockedBooking.room_price_total || 0),
          status: 'Draft',
        }, { transaction });
      }

      await writeBookingAudit(req, 'CHECK_IN', lockedBooking.id, {
        bookingCode: lockedBooking.booking_code,
        shortCode: lockedBooking.short_code,
        checkedInAt,
        roomId: lockedRoom.id,
        guestCount: checkinGuests.length,
        collectedAmount: Number(collectPayment.amount || 0),
      }, transaction);

      const response = {
        success: true,
        message: 'Check-in successful',
        data: { bookingId: lockedBooking.id, status: 'CheckedIn', roomId: lockedRoom.id },
      };

      await transaction.commit();
      if (cacheKey) {
        lookupIdempotency.set(cacheKey, response);
      }
      req.io?.emit('checkin:completed', {
        bookingId: lockedBooking.id,
        room_number: lockedRoom.room_number,
        customer_name: lockedBooking.guest_name || lockedBooking.customer?.full_name,
      });
      res.status(200).json(response);
    } catch (innerErr) {
      await transaction.rollback();
      throw innerErr;
    }
  } catch (err) { next(err); }
};

// GET /api/bookings/my (for logged-in customer)
const getMyBookings = async (req, res, next) => {
  try {
    const { Customer: CustomerModel } = require('../../models');
    const customerProfile = await CustomerModel.findOne({ where: { user_id: req.user.id } });
    if (!customerProfile) return res.json({ success: true, data: [] });

    const bookings = await Booking.findAll({
      where: { customer_id: customerProfile.id },
        include: [
          { model: Room, as: 'room', include: [{ model: RoomType, as: 'roomType' }] },
          {
            model: StayRegistration,
            as: 'stayRegistrations',
            attributes: ['id', 'full_name', 'doc_type', 'id_number_last4', 'phone', 'is_primary'],
          },
          {
            model: Invoice,
            as: 'invoice',
            attributes: ['invoice_number', 'total_amount', 'status', 'issued_at'],
          },
        ],
      order: [['booking_date', 'DESC']],
    });
    res.json({ success: true, data: bookings });
  } catch (err) { next(err); }
};

module.exports = {
  getAllBookings,
  getBookingById,
  getCheckinInfo,
  preCheckIn,
  requestCheckOut,
  getStaffLookup,
  getStaffBookingDetails,
  getStaffAvailableRooms,
  revealGuestId,
  createBooking,
  resendBookingConfirmation,
  confirmBooking,
  cancelBooking,
  lookupBooking,
  getArrivals,
  staffCheckIn,
  getMyBookings,
  generateBookingCode,
};
