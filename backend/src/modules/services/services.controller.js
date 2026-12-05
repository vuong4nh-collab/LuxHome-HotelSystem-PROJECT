const {
  sequelize,
  Service,
  ServiceOrder,
  ServiceOrderItem,
  Booking,
  Room,
  Notification,
  Partner,
  PartnerService,
} = require('../../models');
const { createError } = require('../../middlewares/errorHandler');
const partnerServiceCtrl = require('../service-requests/serviceRequests.controller');
const { parseVndPrice } = require('../../utils/price');
const { writeAuditLog } = require('../../services/auditLog.service');

// GET /api/services
const getAllServices = async (req, res, next) => {
  try {
    const { category, type } = req.query;
    if (type && ['tour', 'car'].includes(String(type).toLowerCase())) {
      return partnerServiceCtrl.listPublicServices(req, res, next);
    }

    const where = { is_available: true };
    if (category) where.category = category;
    const services = await Service.findAll({ where, order: [['category','ASC'],['name','ASC']] });
    res.json({ success: true, data: services });
  } catch (err) { next(err); }
};

const getAdminServiceCatalog = async (req, res, next) => {
  try {
    const services = await Service.findAll({ order: [['category', 'ASC'], ['name', 'ASC']] });
    res.json({ success: true, data: services });
  } catch (err) {
    next(err);
  }
};

// GET /api/services/:id
const getServiceById = async (req, res, next) => {
  try {
    const { type, source } = req.query;
    if ((type && ['tour', 'car'].includes(String(type).toLowerCase())) || source === 'partner') {
      return partnerServiceCtrl.getPublicServiceById(req, res, next);
    }

    const s = await Service.findByPk(req.params.id);
    if (s) {
      return res.json({ success: true, data: s });
    }

    const partnerSvc = await PartnerService.findOne({
      where: { id: req.params.id, is_active: true },
      include: [{
        model: Partner,
        as: 'partner',
        where: { is_active: true },
        attributes: ['id', 'name', 'service_type', 'cancel_policy'],
      }],
    });
    if (!partnerSvc) throw createError('Service not found', 404);
    res.json({ success: true, data: partnerSvc });
  } catch (err) { next(err); }
};

// POST /api/services
const createService = async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const body = req.body || {};
    const price = parseVndPrice(body.price);
    if (typeof body.name !== 'string' || body.name.trim().length < 1 || body.name.trim().length > 100) {
      throw createError('Tên dịch vụ không hợp lệ', 400);
    }
    const allowedFields = ['name', 'category', 'description', 'unit', 'image_url', 'is_available'];
    const serviceData = {};
    allowedFields.forEach((field) => {
      if (body[field] !== undefined) serviceData[field] = field === 'name' ? body[field].trim() : body[field];
    });
    serviceData.price = price;
    const s = await Service.create(serviceData, { transaction });
    await writeAuditLog({
      actorId: req.user.id,
      actorRole: req.user.role?.name,
      action: 'CREATE_SERVICE',
      entityType: 'service',
      entityId: s.id,
      newValue: { name: s.name, price },
      ip: req.ip,
      transaction,
    });
    await transaction.commit();
    res.status(201).json({ success: true, message: 'Service created', data: s });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

const updateServiceFields = async (req, res, next, priceOnly) => {
  let transaction;
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw createError('Mã dịch vụ không hợp lệ', 400);
    transaction = await sequelize.transaction();
    const s = await Service.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!s) throw createError('Service not found', 404);
    const body = req.body || {};
    const allowedFields = priceOnly
      ? ['price']
      : ['name', 'category', 'description', 'price', 'unit', 'image_url', 'is_available'];
    if (Object.keys(body).some((field) => !allowedFields.includes(field))) {
      throw createError('Request chứa trường không được phép', 400);
    }
    if (!Object.keys(body).length) throw createError('Không có thông tin cần cập nhật', 400);

    const updates = { ...body };
    if (updates.name !== undefined) {
      if (typeof updates.name !== 'string' || !updates.name.trim() || updates.name.trim().length > 100) {
        throw createError('Tên dịch vụ không hợp lệ', 400);
      }
      updates.name = updates.name.trim();
    }
    if (updates.price !== undefined) updates.price = parseVndPrice(updates.price);
    const oldValue = {};
    const newValue = {};
    for (const field of Object.keys(updates)) {
      oldValue[field] = s[field];
      newValue[field] = updates[field];
    }
    if (priceOnly && Number(s.price) === updates.price) {
      await transaction.commit();
      return res.json({ success: true, message: 'Service price is unchanged', data: s });
    }
    await s.update(updates, { transaction });
    await writeAuditLog({
      actorId: req.user.id,
      actorRole: req.user.role?.name,
      action: updates.price !== undefined ? 'UPDATE_SERVICE_PRICE' : 'UPDATE_SERVICE',
      entityType: 'service',
      entityId: s.id,
      oldValue,
      newValue,
      ip: req.ip,
      transaction,
    });
    await transaction.commit();
    res.json({ success: true, message: 'Service updated', data: s });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

// PUT /api/services/:id
const updateService = (req, res, next) => updateServiceFields(req, res, next, false);

// PATCH /api/services/:id/price
const updateServicePrice = (req, res, next) => updateServiceFields(req, res, next, true);

// DELETE /api/services/:id
const deleteService = async (req, res, next) => {
  try {
    const s = await Service.findByPk(req.params.id);
    if (!s) throw createError('Service not found', 404);
    await s.update({ is_available: false });
    res.json({ success: true, message: 'Service deactivated' });
  } catch (err) { next(err); }
};

// ── Service Orders ─────────────────────────────────────────────

// POST /api/services/orders
const createOrder = async (req, res, next) => {
  try {
    const { booking_id, items, notes } = req.body;
    if (!items || items.length === 0) throw createError('Order must have at least one item', 400);

    const booking = await Booking.findByPk(booking_id);
    if (!booking) throw createError('Booking not found', 404);
    if (booking.status !== 'CheckedIn') throw createError('Can only order services for checked-in bookings', 400);

    // Calculate total
    let total_amount = 0;
    const itemsWithPrices = [];
    for (const item of items) {
      const service = await Service.findByPk(item.service_id);
      if (!service || !service.is_available) throw createError(`Service ${item.service_id} not available`, 400);
      const unit_price = parseFloat(service.price);
      total_amount += unit_price * item.quantity;
      itemsWithPrices.push({ service_id: item.service_id, quantity: item.quantity, unit_price, notes: item.notes });
    }

    const order = await ServiceOrder.create({
      booking_id,
      requested_by: req.user.id,
      notes,
      total_amount,
      status: 'Pending',
    });

    await ServiceOrderItem.bulkCreate(itemsWithPrices.map(i => ({ ...i, service_order_id: order.id })));

    // Update invoice service charge
    const { Invoice } = require('../../models');
    const invoice = await Invoice.findOne({ where: { booking_id } });
    if (invoice) {
      const newServiceCharge = parseFloat(invoice.service_charge) + total_amount;
      const newTotal = parseFloat(invoice.room_charge) + newServiceCharge + parseFloat(invoice.extra_fee) - parseFloat(invoice.discount_amount);
      await invoice.update({ service_charge: newServiceCharge, total_amount: newTotal * 1.1, tax_amount: newTotal * 0.1 });
    }

    // Notify staff
    await Notification.create({
      type: 'ServiceOrder',
      title: 'Yêu cầu dịch vụ mới',
      message: `Booking #${booking_id}: Yêu cầu ${items.length} dịch vụ`,
      related_id: order.id,
      related_type: 'service_order',
    });
    req.io?.emit('service:newOrder', { orderId: order.id, booking_id });

    res.status(201).json({ success: true, message: 'Service order created', data: { orderId: order.id, total_amount } });
  } catch (err) { next(err); }
};

// GET /api/services/orders
const getAllOrders = async (req, res, next) => {
  try {
    const { status, booking_id } = req.query;
    const where = {};
    if (status) where.status = status;
    if (booking_id) where.booking_id = booking_id;

    const orders = await ServiceOrder.findAll({
      where,
      include: [
        {
          model: Booking,
          as: 'booking',
          attributes: ['id'],
          include: [{ model: Room, as: 'room', attributes: ['room_number'] }],
        },
        { model: ServiceOrderItem, as: 'items', include: [{ model: Service, as: 'service' }] },
      ],
      order: [['created_at', 'DESC']],
    });
    res.json({ success: true, data: orders });
  } catch (err) { next(err); }
};

// PATCH /api/services/orders/:id/status
const updateOrderStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    const order = await ServiceOrder.findByPk(req.params.id);
    if (!order) throw createError('Order not found', 404);
    await order.update({ status, processed_by: req.user.id });
    req.io?.emit('service:orderUpdated', { orderId: order.id, status });
    res.json({ success: true, message: 'Order status updated', data: order });
  } catch (err) { next(err); }
};

module.exports = {
  getAllServices,
  getAdminServiceCatalog,
  getServiceById,
  createService,
  updateService,
  updateServicePrice,
  deleteService,
  createOrder,
  getAllOrders,
  updateOrderStatus,
};
