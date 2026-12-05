const { Op } = require('sequelize');
const {
  sequelize,
  Payment,
  Invoice,
  Booking,
  Order,
  TourBooking,
  CarRentalBooking,
  TourSchedule,
  Room,
  Notification,
} = require('../../models');
const { createError } = require('../../middlewares/errorHandler');
const emailService = require('../../services/email.service');
const { assertGuestPaymentAccess } = require('../../services/guestPaymentAccess.service');
const { writeAuditLog } = require('../../services/auditLog.service');

const isValidOrderIdentifier = (value) => {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0;
  return typeof value === 'string' && value.length <= 50 &&
    (/^ORD-[A-Z0-9-]+$/i.test(value) || /^(?:BK)?\d+$/.test(value));
};

const parsePaymentMetadata = (notes) => {
  try {
    return JSON.parse(notes || '{}');
  } catch {
    return {};
  }
};

const serializeNotes = (metadata) => {
  const json = JSON.stringify(metadata || {});
  if (json.length <= 255) return json;
  const { raw, ...compact } = metadata;
  return JSON.stringify(compact).slice(0, 255);
};

const paymentMetadata = (orderId, expiresAt, wallet = null, extra = {}) =>
  serializeNotes({ orderId: String(orderId), expiresAt, ...(wallet ? { wallet } : {}), ...extra });

const resolveOrderOrBooking = async (orderId) => {
  const identifier = String(orderId);
  let order = null;
  let booking = null;

  if (identifier.startsWith('ORD-')) {
    order = await Order.findOne({ where: { order_code: identifier } });
  } else if (/^\d+$/.test(identifier)) {
    order = await Order.findByPk(Number(identifier));
  }

  if (order) {
    booking = await Booking.findOne({ where: { order_id: order.id }, order: [['id', 'ASC']] });
    return {
      order,
      booking,
      orderDbId: order.id,
      orderCode: order.order_code,
      customerId: order.customer_id,
      amount: Number(order.final_amount),
      invoiceId: null,
      branchId: booking?.hotel_branch_id || null,
      resourceType: 'order',
      resourceId: order.id,
    };
  }

  const bookingId = identifier.match(/^(?:BK)?(\d+)$/)?.[1];
  if (bookingId) booking = await Booking.findByPk(Number(bookingId));
  if (!booking) throw createError('Không tìm thấy đơn hàng hoặc đặt phòng', 404);

  const invoice = await Invoice.findOne({ where: { booking_id: booking.id } });
  return {
    order: null,
    booking,
    orderDbId: null,
    orderCode: `BK${booking.id}`,
    customerId: booking.customer_id,
    amount: Number(booking.room_price_total),
    invoiceId: invoice?.id || null,
    branchId: booking.hotel_branch_id,
    resourceType: 'booking',
    resourceId: booking.id,
  };
};

const resolvePaymentTarget = async (orderId, expectedAmount) => {
  const target = await resolveOrderOrBooking(orderId);
  if (expectedAmount !== undefined && expectedAmount !== null && Number(target.amount) !== Number(expectedAmount)) {
    throw createError(
      target.order
        ? 'Số tiền thanh toán không khớp với đơn hàng'
        : 'Số tiền thanh toán không khớp với đặt phòng',
      400
    );
  }
  return target;
};

const ensureInvoice = async (bookingId, amount, transaction) => {
  let invoice = await Invoice.findOne({ where: { booking_id: bookingId }, transaction });
  if (!invoice) {
    const booking = await Booking.findByPk(bookingId, { transaction });
    if (!booking) throw createError('Không tìm thấy đặt phòng', 404);
    if (!booking.hotel_branch_id) throw createError('Đặt phòng chưa có chi nhánh khách sạn', 422);
    invoice = await Invoice.create({
      booking_id: bookingId,
      hotel_branch_id: booking.hotel_branch_id,
      invoice_number: `INV-${Date.now()}`,
      customer_id: booking.customer_id,
      room_charge: amount,
      total_amount: amount,
      status: 'Issued',
      issued_at: new Date(),
    }, { transaction });
  }
  return invoice;
};

const createPaymentRecord = async (target, orderId, values) => {
  const transaction = await sequelize.transaction();
  try {
    let invoiceId = target.invoiceId;
    if (!target.orderDbId && !invoiceId) {
      const bookingId = String(orderId).match(/^(?:BK)?(\d+)$/)?.[1];
      if (bookingId) {
        const invoice = await ensureInvoice(Number(bookingId), values.amount, transaction);
        invoiceId = invoice.id;
      }
    }

    const payment = await Payment.create({
      ...values,
      order_id: target.orderDbId,
      invoice_id: invoiceId || null,
      hotel_branch_id: target.branchId,
    }, { transaction });
    await transaction.commit();
    return payment;
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
};

const applySuccessfulPayment = async (payment, orderId, amount, transaction) => {
  let order = payment.order_id
    ? await Order.findByPk(payment.order_id, { transaction })
    : null;
  if (!order && orderId && String(orderId).startsWith('ORD-')) {
    order = await Order.findOne({ where: { order_code: orderId }, transaction });
  }

  if (order) {
    await order.update({ payment_status: 'PAID', order_status: 'CONFIRMED' }, { transaction });
    await Notification.create({
      type: 'Payment',
      hotel_branch_id: payment.hotel_branch_id || null,
      title: 'Thanh toán đơn hàng thành công',
      message: `Đơn hàng ${order.order_code} đã được thanh toán ${Number(amount).toLocaleString('vi-VN')} VNĐ`,
      related_id: order.id,
      related_type: 'order',
    }, { transaction });
    return {
      to: order.contact_email,
      name: order.contact_name,
      reference: order.order_code,
      amount,
    };
  }

  const bookingId = String(orderId).match(/^(?:BK)?(\d+)$/)?.[1];
  if (!bookingId) throw createError('Không tìm thấy đơn hàng hoặc đặt phòng', 404);
  const booking = await Booking.findByPk(Number(bookingId), { transaction });
  if (!booking) throw createError('Không tìm thấy đặt phòng', 404);

  const invoice = await ensureInvoice(Number(bookingId), Number(amount), transaction);
  await invoice.update({ status: 'Paid' }, { transaction });
  await booking.update({
    paid_amount: Number(booking.paid_amount || 0) + Number(amount),
    status: booking.status === 'Pending' ? 'Confirmed' : booking.status,
  }, { transaction });
  if (!payment.invoice_id) {
    await payment.update({ invoice_id: invoice.id }, { transaction });
  }
  await Notification.create({
    type: 'Payment',
    hotel_branch_id: booking.hotel_branch_id,
    title: 'Thanh toán thành công',
    message: `Booking #${bookingId} đã được thanh toán ${Number(amount).toLocaleString('vi-VN')} VNĐ`,
    related_id: invoice.id,
    related_type: 'invoice',
  }, { transaction });
  return {
    to: booking.guest_email || booking.booker_email,
    name: booking.guest_name || booking.booker_name,
    reference: `BK${bookingId}`,
    amount,
  };
};

/**
 * Idempotent transition PENDING -> Success.
 * Returns updated payment if transitioned, or null if missing / already processed.
 */
const markPaid = async (txnRef, {
  providerTxnId,
  raw,
  confirmedBy,
  confirmedByRole,
  ip,
  bankReference,
  note,
} = {}) => {
  const transaction = await sequelize.transaction();
  try {
    const payment = await Payment.findOne({
      where: { transaction_ref: txnRef },
      lock: transaction.LOCK.UPDATE,
      transaction,
    });

    if (!payment || payment.status !== 'Pending') {
      await transaction.rollback();
      return null;
    }

    const metadata = parsePaymentMetadata(payment.notes);
    const orderIdentifier = payment.order_id || metadata.orderId;
    const paymentEmail = await applySuccessfulPayment(payment, orderIdentifier, Number(payment.amount), transaction);

    const updatedMeta = {
      ...metadata,
      ...(confirmedBy ? { staffVerifiedBy: confirmedBy, staffVerifiedAt: new Date().toISOString() } : {}),
      ...(bankReference ? { bankReference } : {}),
      ...(note ? { note: String(note).slice(0, 100) } : {}),
    };

    const now = new Date();
    await payment.update({
      status: 'Success',
      paid_at: now,
      provider_txn_id: providerTxnId || payment.provider_txn_id || null,
      raw_response: raw || payment.raw_response || null,
      confirmed_by: confirmedBy ?? payment.confirmed_by ?? null,
      confirmed_at: confirmedBy ? now : (payment.confirmed_at || null),
      notes: serializeNotes(updatedMeta),
    }, { transaction });

    if (confirmedBy) {
      await writeAuditLog({
        actorId: confirmedBy,
        actorRole: confirmedByRole,
        action: 'CONFIRM_PAYMENT',
        entityType: 'payment',
        entityId: payment.id,
        oldValue: { status: 'Pending' },
        newValue: {
          orderId: orderIdentifier,
          txnRef,
          status: 'Success',
          amount: Number(payment.amount),
          confirmationMethod: bankReference ? 'staff_with_bank_reference' : 'staff_manual',
          ...(bankReference ? { bankReference } : {}),
          ...(note ? { note } : {}),
        },
        ip,
        transaction,
      });
    }

    await transaction.commit();
    if (paymentEmail) await emailService.sendPaymentConfirmation(paymentEmail);
    return payment;
  } catch (err) {
    if (!transaction.finished) await transaction.rollback();
    throw err;
  }
};

const markFailed = async (txnRef, raw) => {
  const transaction = await sequelize.transaction();
  try {
    const payment = await Payment.findOne({
      where: { transaction_ref: txnRef },
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
    if (!payment || payment.status !== 'Pending') {
      await transaction.rollback();
      return null;
    }

    await payment.update({
      status: 'Failed',
      raw_response: raw || payment.raw_response || null,
    }, { transaction });

    if (payment.order_id) {
      const hasPaid = await Payment.findOne({
        where: { order_id: payment.order_id, status: 'Success' },
        transaction,
      });
      if (!hasPaid) {
        await Order.update(
          { payment_status: 'FAILED' },
          { where: { id: payment.order_id, payment_status: 'PENDING' }, transaction }
        );
      }
    }

    await transaction.commit();
    return payment;
  } catch (err) {
    if (!transaction.finished) await transaction.rollback();
    throw err;
  }
};

const updateRoomAfterBookingCancellation = async (roomId, cancelledBookingId, transaction) => {
  const room = await Room.findByPk(roomId, {
    lock: transaction.LOCK.UPDATE,
    transaction,
  });
  if (room?.status === 'Reserved') {
    const checkedInBooking = await Booking.findOne({
      where: {
        room_id: roomId,
        id: { [Op.ne]: cancelledBookingId },
        status: 'CheckedIn',
      },
      transaction,
    });
    const otherReservation = checkedInBooking || await Booking.findOne({
      where: {
        room_id: roomId,
        id: { [Op.ne]: cancelledBookingId },
        status: ['Pending', 'Confirmed', 'PreCheckedIn'],
      },
      transaction,
    });
    await room.update({
      status: checkedInBooking ? 'Occupied' : otherReservation ? 'Reserved' : 'Available',
    }, { transaction });
  }
};

const expireDirectBookingPayment = async (payment, transaction) => {
  const metadata = parsePaymentMetadata(payment.notes);
  const invoice = payment.invoice_id
    ? await Invoice.findByPk(payment.invoice_id, {
      lock: transaction.LOCK.UPDATE,
      transaction,
    })
    : null;
  const bookingId = invoice?.booking_id ||
    String(metadata.orderId || '').match(/^(?:BK)?(\d+)$/)?.[1];
  if (!bookingId) return;

  const booking = await Booking.findByPk(Number(bookingId), {
    lock: transaction.LOCK.UPDATE,
    transaction,
  });
  if (!booking || !['Pending', 'Confirmed'].includes(booking.status) ||
      Number(booking.paid_amount || 0) > 0) return;

  const otherPayment = await Payment.findOne({
    where: {
      ...(payment.invoice_id
        ? { invoice_id: payment.invoice_id }
        : { invoice_id: null, order_id: null }),
      id: { [Op.ne]: payment.id },
      status: ['Pending', 'Success'],
    },
    transaction,
  });
  if (otherPayment) return;

  await booking.update({
    status: 'Cancelled',
    cancellation_reason: 'Hết hạn thanh toán',
  }, { transaction });
  if (invoice && invoice.status !== 'Paid') {
    await invoice.update({ status: 'Cancelled' }, { transaction });
  }
  await updateRoomAfterBookingCancellation(booking.room_id, booking.id, transaction);
};

const expirePaymentAndReleaseOrder = async (paymentId) => {
  const transaction = await sequelize.transaction();
  try {
    const payment = await Payment.findByPk(paymentId, {
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
    if (!payment || payment.status !== 'Pending') {
      await transaction.rollback();
      return false;
    }

    await payment.update({ status: 'Expired' }, { transaction });

    if (payment.order_id) {
      const order = await Order.findByPk(payment.order_id, {
        include: [
          { model: Booking, as: 'hotelBookings' },
          { model: TourBooking, as: 'tourBookings' },
          { model: CarRentalBooking, as: 'carRentals' },
        ],
        lock: transaction.LOCK.UPDATE,
        transaction,
      });

      const anotherActiveOrPaid = await Payment.findOne({
        where: {
          order_id: payment.order_id,
          id: { [Op.ne]: payment.id },
          status: ['Pending', 'Success'],
        },
        transaction,
      });

      if (order && order.payment_status !== 'PAID' && order.order_status === 'PENDING_PAYMENT' && !anotherActiveOrPaid) {
        for (const bk of order.hotelBookings || []) {
          if (['Pending', 'Confirmed'].includes(bk.status)) {
            await bk.update({ status: 'Cancelled', cancellation_reason: 'Hết hạn thanh toán' }, { transaction });
            await updateRoomAfterBookingCancellation(bk.room_id, bk.id, transaction);
          }
        }
        for (const tb of order.tourBookings || []) {
          if (['Pending', 'Confirmed'].includes(tb.status)) {
            await tb.update({ status: 'Cancelled' }, { transaction });
            if (tb.schedule_id) {
              const schedule = await TourSchedule.findByPk(tb.schedule_id, { lock: transaction.LOCK.UPDATE, transaction });
              if (schedule) {
                const nextBooked = Math.max(0, Number(schedule.booked_slots || 0) - Number(tb.number_of_people || 0));
                await schedule.update({
                  booked_slots: nextBooked,
                  status: schedule.status === 'Full' && nextBooked < schedule.available_slots ? 'Open' : schedule.status,
                }, { transaction });
              }
            }
          }
        }
        for (const cr of order.carRentals || []) {
          if (['Pending', 'Confirmed'].includes(cr.status)) {
            await cr.update({ status: 'Cancelled' }, { transaction });
          }
        }
        await order.update({ order_status: 'CANCELLED', payment_status: 'FAILED' }, { transaction });
      }
    } else {
      await expireDirectBookingPayment(payment, transaction);
    }

    await transaction.commit();
    return true;
  } catch (err) {
    if (!transaction.finished) await transaction.rollback();
    throw err;
  }
};

module.exports = {
  isValidOrderIdentifier,
  parsePaymentMetadata,
  serializeNotes,
  paymentMetadata,
  resolveOrderOrBooking,
  resolvePaymentTarget,
  ensureInvoice,
  createPaymentRecord,
  applySuccessfulPayment,
  markPaid,
  markFailed,
  expirePaymentAndReleaseOrder,
  assertGuestPaymentAccess,
};
