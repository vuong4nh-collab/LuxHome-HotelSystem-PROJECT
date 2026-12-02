'use strict';

const crypto = require('crypto');
const { Op } = require('sequelize');
const models = require('../../models');
const { createError } = require('../../middlewares/errorHandler');
const { isStaffUser } = require('../../middlewares/auth');
const defaultEmailService = require('../../services/email.service');
const { canTransition, toOrderStatus, REQUEST_STATUSES } = require('../../services/requestStatus');
const { findOrCreateGuestCustomer: defaultFindOrCreateGuest } = require('../auth/auth.controller');
const {
  validateServiceRequestInput,
  validatePartnerInput,
  validatePartnerServiceInput,
} = require('./serviceRequests.validation');

const generateServiceOrderCode = () => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ORD-${dateStr}-${rand}`;
};

const createServiceRequestHandlers = (deps = {}) => {
  const {
    sequelize = models.sequelize,
    Partner = models.Partner,
    PartnerService = models.PartnerService,
    ServiceRequest = models.ServiceRequest,
    Order = models.Order,
    OrderItem = models.OrderItem,
    Customer = models.Customer,
    Booking = models.Booking,
    Room = models.Room,
    RoomType = models.RoomType,
    TourBooking = models.TourBooking,
    CarRentalBooking = models.CarRentalBooking,
    Tour = models.Tour,
    Car = models.Car,
    Payment = models.Payment,
    Notification = models.Notification,
    User = models.User,
    emailService = defaultEmailService,
    findOrCreateGuestCustomer = defaultFindOrCreateGuest,
  } = deps;

  const isServiceRequestOwner = async (sr, reqUser) => {
    if (!sr || !reqUser) return false;
    if (isStaffUser(reqUser)) return true;

    if (sr.order?.user_id && sr.order.user_id === reqUser.id) return true;
    const customer = await Customer.findOne({ where: { user_id: reqUser.id } });
    if (customer && sr.order?.customer_id === customer.id) return true;
    if (reqUser.email && sr.order?.contact_email &&
        reqUser.email.toLowerCase() === sr.order.contact_email.toLowerCase()) {
      return true;
    }
    return false;
  };

  // ── Public Catalog ──────────────────────────────────────────
  const listPublicServices = async (req, res, next) => {
    try {
      const { type, city, search } = req.query;
      const where = { is_active: true };
      if (type && ['tour', 'car'].includes(String(type).toLowerCase())) {
        where.service_type = String(type).toLowerCase();
      }
      if (city && city !== 'all') {
        where.city_name = { [Op.like]: `%${String(city).trim()}%` };
      }
      if (search && String(search).trim()) {
        const kw = `%${String(search).trim()}%`;
        where[Op.or] = [
          { title: { [Op.like]: kw } },
          { description: { [Op.like]: kw } },
          { city_name: { [Op.like]: kw } },
        ];
      }

      const services = await PartnerService.findAll({
        where,
        include: [
          {
            model: Partner,
            as: 'partner',
            where: { is_active: true },
            attributes: ['id', 'name', 'service_type', 'cancel_policy'],
          },
        ],
        order: [['price_from', 'ASC'], ['id', 'ASC']],
      });

      return res.json({ success: true, data: services });
    } catch (err) {
      next(err);
    }
  };

  const getPublicServiceById = async (req, res, next) => {
    try {
      const service = await PartnerService.findOne({
        where: { id: req.params.id, is_active: true },
        include: [
          {
            model: Partner,
            as: 'partner',
            where: { is_active: true },
            attributes: ['id', 'name', 'service_type', 'cancel_policy'],
          },
        ],
      });
      if (!service) {
        throw createError('Dịch vụ không tồn tại hoặc đã ngừng cung cấp', 404);
      }
      return res.json({ success: true, data: service });
    } catch (err) {
      next(err);
    }
  };

  // ── POST /api/service-requests (Guest or Logged-in) ─────────
  const createServiceRequest = async (req, res, next) => {
    let transaction;
    try {
      const serviceId = Number(req.body?.service_id);
      if (!Number.isInteger(serviceId) || serviceId <= 0) {
        throw createError('service_id không hợp lệ', 400);
      }

      const service = await PartnerService.findOne({
        where: { id: serviceId, is_active: true },
        include: [
          {
            model: Partner,
            as: 'partner',
            where: { is_active: true },
          },
        ],
      });

      if (!service) {
        throw createError('Dịch vụ không tồn tại', 404);
      }

      const validation = validateServiceRequestInput(req.body, service, req.user);
      if (validation.errors.length > 0) {
        throw createError(validation.errors[0], 400);
      }

      const { start_at, end_at, people_count, pickup_location, customer_note, contact } = validation.data;

      transaction = await sequelize.transaction();

      let targetUser = req.user;
      let targetCustomer = null;

      if (targetUser) {
        targetCustomer = await Customer.findOne({ where: { user_id: targetUser.id }, transaction });
        if (!targetCustomer) {
          const ensured = await findOrCreateGuestCustomer(contact, transaction);
          targetCustomer = ensured.customer;
        }
      } else {
        const ensured = await findOrCreateGuestCustomer(contact, transaction);
        targetUser = ensured.user;
        targetCustomer = ensured.customer;
      }

      const orderCode = generateServiceOrderCode();
      const order = await Order.create(
        {
          user_id: targetUser.id,
          customer_id: targetCustomer.id,
          service_type: service.service_type,
          order_code: orderCode,
          total_amount: 0,
          discount_amount: 0,
          final_amount: 0,
          payment_status: 'UNPAID',
          order_status: 'REQUESTED',
          contact_name: contact.full_name,
          contact_email: contact.email,
          contact_phone: contact.phone,
          special_requests: customer_note,
        },
        { transaction }
      );

      await OrderItem.create(
        {
          order_id: order.id,
          service_type: service.service_type === 'car' ? 'CAR_RENTAL' : 'TOUR',
          service_id: service.id,
          item_name: service.title,
          quantity: people_count || 1,
          unit_price: Number(service.price_from || 0),
          total_price: 0,
          metadata: {
            partnerId: service.partner_id,
            partnerName: service.partner?.name || '',
            priceUnit: service.price_unit,
            startAt: start_at.toISOString(),
            endAt: end_at ? end_at.toISOString() : null,
            pickupLocation: pickup_location,
            paymentMode: 'PARTNER_DIRECT',
          },
        },
        { transaction }
      );

      const request = await ServiceRequest.create(
        {
          order_id: order.id,
          partner_id: service.partner_id,
          service_id: service.id,
          start_at,
          end_at,
          people_count,
          pickup_location,
          customer_note,
          status: 'requested',
        },
        { transaction }
      );

      await Notification.create(
        {
          user_id: null,
          hotel_branch_id: null,
          type: 'ServiceOrder',
          title: `Yêu cầu ${service.service_type === 'car' ? 'thuê xe' : 'tour'} mới (#SR-${request.id})`,
          message: `${contact.full_name} (${contact.phone}) yêu cầu "${service.title}" qua đối tác ${service.partner?.name || ''}`,
          related_id: request.id,
          related_type: 'service_request',
        },
        { transaction }
      );

      await transaction.commit();

      req.io?.emit('serviceRequest:new', {
        id: request.id,
        orderCode,
        serviceType: service.service_type,
        status: 'requested',
      });

      const emailResult = await emailService.sendServiceRequestReceived({
        to: contact.email,
        name: contact.full_name,
        requestId: request.id,
        orderCode,
        serviceTitle: service.title,
        serviceType: service.service_type,
        partnerName: service.partner?.name || '',
        startAt: start_at,
        endAt: end_at,
        peopleCount: people_count,
        pickupLocation: pickup_location,
      });

      return res.status(201).json({
        success: true,
        id: request.id,
        status: 'requested',
        message: 'Đã gửi yêu cầu, chúng tôi sẽ phản hồi sớm.',
        data: {
          id: request.id,
          order_id: order.id,
          order_code: orderCode,
          status: 'requested',
          service_type: service.service_type,
          service_title: service.title,
          partner_name: service.partner?.name || '',
          cancel_policy: service.partner?.cancel_policy || '',
          emailSent: emailResult?.sent === true,
        },
      });
    } catch (err) {
      if (transaction && !transaction.finished) await transaction.rollback();
      next(err);
    }
  };

  // ── Customer (/api/me/*) ────────────────────────────────────
  const getMyOrders = async (req, res, next) => {
    try {
      const customer = await Customer.findOne({ where: { user_id: req.user.id } });
      const ownershipClauses = [{ user_id: req.user.id }];
      if (customer) ownershipClauses.push({ customer_id: customer.id });

      const orders = await Order.findAll({
        where: { [Op.or]: ownershipClauses },
        include: [
          { model: OrderItem, as: 'items' },
          {
            model: Booking,
            as: 'hotelBookings',
            include: [{ model: Room, as: 'room', include: [{ model: RoomType, as: 'roomType' }] }],
          },
          {
            model: TourBooking,
            as: 'tourBookings',
            include: [{ model: Tour, as: 'tour' }],
          },
          {
            model: CarRentalBooking,
            as: 'carRentals',
            include: [{ model: Car, as: 'car' }],
          },
          {
            model: ServiceRequest,
            as: 'serviceRequests',
            include: [
              { model: Partner, as: 'partner', attributes: ['id', 'name', 'service_type', 'cancel_policy'] },
              { model: PartnerService, as: 'service', attributes: ['id', 'title', 'service_type', 'price_from', 'price_unit', 'image_url', 'city_name'] },
            ],
          },
          { model: Payment, as: 'payments' },
        ],
        order: [['created_at', 'DESC']],
      });

      return res.json({ success: true, data: orders });
    } catch (err) {
      next(err);
    }
  };

  const getMyServiceRequestById = async (req, res, next) => {
    try {
      const sr = await ServiceRequest.findByPk(req.params.id, {
        include: [
          { model: Order, as: 'order' },
          { model: Partner, as: 'partner', attributes: ['id', 'name', 'service_type', 'cancel_policy'] },
          { model: PartnerService, as: 'service' },
        ],
      });

      if (!sr) throw createError('Không tìm thấy yêu cầu dịch vụ', 404);
      if (!(await isServiceRequestOwner(sr, req.user))) {
        throw createError('Bạn không có quyền xem yêu cầu này', 403);
      }

      return res.json({ success: true, data: sr });
    } catch (err) {
      next(err);
    }
  };

  const cancelMyServiceRequest = async (req, res, next) => {
    try {
      const sr = await ServiceRequest.findByPk(req.params.id, {
        include: [
          { model: Order, as: 'order' },
          { model: Partner, as: 'partner', attributes: ['id', 'name', 'cancel_policy'] },
          { model: PartnerService, as: 'service', attributes: ['id', 'title', 'service_type'] },
        ],
      });

      if (!sr) throw createError('Không tìm thấy yêu cầu dịch vụ', 404);
      if (!(await isServiceRequestOwner(sr, req.user))) {
        throw createError('Bạn không có quyền hủy yêu cầu này', 403);
      }

      if (!canTransition(sr.status, 'cancelled')) {
        throw createError('Không thể hủy yêu cầu ở trạng thái hiện tại', 409);
      }

      const reason = req.body?.reason ? String(req.body.reason).trim().slice(0, 500) : 'Khách hàng yêu cầu hủy';

      await sr.update({
        status: 'cancelled',
        staff_note: sr.staff_note || reason,
        handled_at: new Date(),
      });

      if (sr.order) {
        await sr.order.update({ order_status: toOrderStatus('cancelled') });
      }

      await emailService.sendServiceRequestStatusChanged({
        to: sr.order?.contact_email || req.user.email,
        name: sr.order?.contact_name || req.user.full_name,
        requestId: sr.id,
        orderCode: sr.order?.order_code || `#SR-${sr.id}`,
        serviceTitle: sr.service?.title || 'Dịch vụ đối tác',
        partnerName: sr.partner?.name || '',
        status: 'cancelled',
        staffNote: reason,
      });

      return res.json({ success: true, id: sr.id, status: 'cancelled', data: sr });
    } catch (err) {
      next(err);
    }
  };

  // ── Staff (/api/staff/service-requests*) ────────────────────
  const listStaffServiceRequests = async (req, res, next) => {
    try {
      const { status, type } = req.query;
      const where = {};
      if (status && REQUEST_STATUSES.includes(String(status))) {
        where.status = String(status);
      }

      const serviceWhere = {};
      if (type && ['tour', 'car'].includes(String(type).toLowerCase())) {
        serviceWhere.service_type = String(type).toLowerCase();
      }

      const requests = await ServiceRequest.findAll({
        where,
        include: [
          {
            model: Order,
            as: 'order',
            attributes: ['id', 'order_code', 'order_status', 'contact_name', 'contact_email', 'contact_phone', 'created_at'],
          },
          {
            model: Partner,
            as: 'partner',
            attributes: ['id', 'name', 'service_type', 'contact_name', 'phone', 'email', 'cancel_policy'],
          },
          {
            model: PartnerService,
            as: 'service',
            ...(Object.keys(serviceWhere).length > 0 ? { where: serviceWhere } : {}),
            attributes: ['id', 'title', 'service_type', 'price_from', 'price_unit', 'city_name'],
          },
          {
            model: User,
            as: 'handler',
            attributes: ['id', 'full_name', 'email'],
            required: false,
          },
        ],
        order: [['created_at', 'DESC']],
      });

      return res.json({ success: true, data: requests });
    } catch (err) {
      next(err);
    }
  };

  const updateServiceRequestStatus = async (req, res, next) => {
    try {
      const { status, staff_note } = req.body || {};
      const nextStatus = String(status || '').trim().toLowerCase();
      const noteText = staff_note !== undefined && staff_note !== null ? String(staff_note).trim().slice(0, 1000) : '';

      const sr = await ServiceRequest.findByPk(req.params.id, {
        include: [
          { model: Order, as: 'order' },
          { model: Partner, as: 'partner' },
          { model: PartnerService, as: 'service' },
        ],
      });

      if (!sr) {
        throw createError('Không tìm thấy yêu cầu dịch vụ', 404);
      }

      if (!canTransition(sr.status, nextStatus)) {
        throw createError('Chuyển trạng thái không hợp lệ', 409);
      }

      if (nextStatus === 'rejected' && !noteText) {
        throw createError('Cần nhập lý do từ chối', 400);
      }

      await sr.update({
        status: nextStatus,
        staff_note: noteText || sr.staff_note || null,
        handled_by: req.user.id,
        handled_at: new Date(),
      });

      if (sr.order) {
        await sr.order.update({ order_status: toOrderStatus(nextStatus) });
      }

      await emailService.sendServiceRequestStatusChanged({
        to: sr.order?.contact_email,
        name: sr.order?.contact_name,
        requestId: sr.id,
        orderCode: sr.order?.order_code || `#SR-${sr.id}`,
        serviceTitle: sr.service?.title || 'Dịch vụ đối tác',
        partnerName: sr.partner?.name || '',
        status: nextStatus,
        staffNote: noteText,
      });

      req.io?.emit('serviceRequest:updated', { id: sr.id, status: nextStatus });

      return res.json({
        success: true,
        id: sr.id,
        status: nextStatus,
        data: sr,
      });
    } catch (err) {
      next(err);
    }
  };

  // ── Admin Partners CRUD (/api/admin/partners*) ──────────────
  const listAdminPartners = async (req, res, next) => {
    try {
      const partners = await Partner.findAll({
        include: [{ model: PartnerService, as: 'services', required: false }],
        order: [['id', 'DESC']],
      });
      return res.json({ success: true, data: partners });
    } catch (err) {
      next(err);
    }
  };

  const createAdminPartner = async (req, res, next) => {
    try {
      const { errors, data } = validatePartnerInput(req.body, false);
      if (errors.length > 0) throw createError(errors[0], 400);
      const partner = await Partner.create(data);
      return res.status(201).json({ success: true, data: partner });
    } catch (err) {
      next(err);
    }
  };

  const updateAdminPartner = async (req, res, next) => {
    try {
      const partner = await Partner.findByPk(req.params.id);
      if (!partner) throw createError('Không tìm thấy đối tác', 404);
      const { errors, data } = validatePartnerInput(req.body, true);
      if (errors.length > 0) throw createError(errors[0], 400);
      await partner.update(data);
      return res.json({ success: true, data: partner });
    } catch (err) {
      next(err);
    }
  };

  const deleteAdminPartner = async (req, res, next) => {
    try {
      const partner = await Partner.findByPk(req.params.id);
      if (!partner) throw createError('Không tìm thấy đối tác', 404);
      await partner.update({ is_active: false });
      await PartnerService.update({ is_active: false }, { where: { partner_id: partner.id } });
      return res.json({ success: true, message: 'Đã ngừng kích hoạt đối tác và các dịch vụ liên quan' });
    } catch (err) {
      next(err);
    }
  };

  // ── Admin Services CRUD (/api/admin/services*) ──────────────
  const listAdminServices = async (req, res, next) => {
    try {
      const services = await PartnerService.findAll({
        include: [{ model: Partner, as: 'partner', attributes: ['id', 'name', 'service_type', 'is_active'] }],
        order: [['id', 'DESC']],
      });
      return res.json({ success: true, data: services });
    } catch (err) {
      next(err);
    }
  };

  const createAdminService = async (req, res, next) => {
    try {
      const { errors, data } = validatePartnerServiceInput(req.body, false);
      if (errors.length > 0) throw createError(errors[0], 400);
      const partner = await Partner.findByPk(data.partner_id);
      if (!partner) throw createError('Đối tác không tồn tại', 404);
      if (partner.service_type !== data.service_type) {
        throw createError('Loại dịch vụ phải khớp với loại dịch vụ của đối tác', 400);
      }
      const created = await PartnerService.create(data);
      return res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  };

  const updateAdminService = async (req, res, next) => {
    try {
      const service = await PartnerService.findByPk(req.params.id);
      if (!service) throw createError('Không tìm thấy dịch vụ', 404);
      const { errors, data } = validatePartnerServiceInput(req.body, true);
      if (errors.length > 0) throw createError(errors[0], 400);

      const targetPartnerId = data.partner_id ?? service.partner_id;
      const targetType = data.service_type ?? service.service_type;
      const partner = await Partner.findByPk(targetPartnerId);
      if (!partner) throw createError('Đối tác không tồn tại', 404);
      if (partner.service_type !== targetType) {
        throw createError('Loại dịch vụ phải khớp với loại dịch vụ của đối tác', 400);
      }

      await service.update(data);
      return res.json({ success: true, data: service });
    } catch (err) {
      next(err);
    }
  };

  const deleteAdminService = async (req, res, next) => {
    try {
      const service = await PartnerService.findByPk(req.params.id);
      if (!service) throw createError('Không tìm thấy dịch vụ', 404);
      await service.update({ is_active: false });
      return res.json({ success: true, message: 'Đã ẩn dịch vụ đối tác' });
    } catch (err) {
      next(err);
    }
  };

  return {
    listPublicServices,
    getPublicServiceById,
    createServiceRequest,
    getMyOrders,
    getMyServiceRequestById,
    cancelMyServiceRequest,
    listStaffServiceRequests,
    updateServiceRequestStatus,
    listAdminPartners,
    createAdminPartner,
    updateAdminPartner,
    deleteAdminPartner,
    listAdminServices,
    createAdminService,
    updateAdminService,
    deleteAdminService,
  };
};

const defaultHandlers = createServiceRequestHandlers();

module.exports = {
  ...defaultHandlers,
  createServiceRequestHandlers,
};
