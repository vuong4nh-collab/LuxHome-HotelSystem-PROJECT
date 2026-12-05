const {
  sequelize,
  Booking,
  Room,
  Customer,
  Invoice,
  Notification,
  HousekeepingTask,
} = require('../../models');
const { createError } = require('../../middlewares/errorHandler');
const emailService = require('../../services/email.service');
const { writeAuditLog } = require('../../services/auditLog.service');

const checkOut = async (req, res, next) => {
  let transaction;
  try {
    const extraFee = req.body?.extra_fee == null ? 0 : Number(req.body.extra_fee);
    const extraFeeNote = String(req.body?.extra_fee_note || '').trim();
    if (!Number.isFinite(extraFee) || extraFee < 0 || extraFee > 1000000000) {
      throw createError('Phụ phí không hợp lệ', 400);
    }
    if (extraFeeNote.length > 255) throw createError('Ghi chú phụ phí tối đa 255 ký tự', 400);

    transaction = await sequelize.transaction();
    const booking = await Booking.findByPk(req.params.bookingId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
      include: [{ model: Customer, as: 'customer', attributes: ['full_name', 'email'] }],
    });
    if (!booking) throw createError('Booking not found', 404);
    if (booking.status !== 'CheckedIn') {
      throw createError('Đơn chưa check-in hoặc đã check-out', 409);
    }

    const room = await Room.findByPk(booking.room_id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!room || room.status !== 'Occupied') {
      throw createError('Phòng không ở trạng thái đang có khách', 409);
    }
    const hotelBranchId = booking.hotel_branch_id || room.hotel_branch_id;
    if (!hotelBranchId) throw createError('Booking is not assigned to a hotel branch', 422);

    const now = new Date();
    const checkoutDate = typeof booking.checkout_date === 'string'
      ? booking.checkout_date.slice(0, 10)
      : new Date(booking.checkout_date).toISOString().slice(0, 10);
    const scheduledCheckout = new Date(`${checkoutDate}T12:00:00+07:00`);
    const extendedHours = Math.max(0, Math.ceil(
      (now.getTime() - scheduledCheckout.getTime()) / (1000 * 60 * 60)
    ));

    await booking.update({
      status: 'CheckedOut',
      actual_checkout: now,
      checked_out_by: req.user.id,
      extended_hours: extendedHours,
      extra_fee: extraFee,
    }, { transaction });
    await room.update({ status: 'Cleaning' }, { transaction });
    await HousekeepingTask.create({
      room_id: room.id,
      hotel_branch_id: hotelBranchId,
      task_type: 'Cleaning',
      priority: 'High',
      status: 'Pending',
      notes: `Auto-created after checkout of booking #${booking.id}`,
      created_by: req.user.id,
    }, { transaction });

    let invoice = await Invoice.findOne({
      where: { booking_id: booking.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!invoice) {
      invoice = await Invoice.create({
        booking_id: booking.id,
        hotel_branch_id: hotelBranchId,
        invoice_number: `INV-${now.getFullYear()}-${String(booking.id).padStart(5, '0')}`,
        customer_id: booking.customer_id,
        room_charge: Number(booking.room_price_total || 0),
        status: 'Draft',
      }, { transaction });
    }

    const baseRoomCharge = Number(invoice.room_charge || 0);
    const serviceCharge = Number(invoice.service_charge || 0);
    const discountAmount = Number(invoice.discount_amount || 0);
    const extraFeeTax = Math.round(extraFee * 0.1);
    const totalAmount = baseRoomCharge + serviceCharge + extraFee + extraFeeTax - discountAmount;
    const taxAmount = Math.round(baseRoomCharge * 0.1 / 1.1) + extraFeeTax;
    await invoice.update({
      extra_fee: extraFee,
      tax_amount: taxAmount,
      total_amount: totalAmount,
      status: 'Issued',
      issued_at: now,
      due_date: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    }, { transaction });

    await writeAuditLog({
      actorId: req.user.id,
      actorRole: req.user.role?.name,
      action: 'CHECK_OUT',
      entityType: 'booking',
      entityId: booking.id,
      newValue: { room_id: room.id, extra_fee: extraFee, note: extraFeeNote || null },
      ip: req.ip,
      transaction,
    });
    await Notification.create({
      type: 'CheckOut',
      hotel_branch_id: hotelBranchId,
      title: 'Check-Out hoàn tất',
      message: `Booking ${booking.booking_code} đã check-out phòng ${room.room_number}`,
      related_id: booking.id,
      related_type: 'booking',
    }, { transaction });
    await transaction.commit();

    req.io?.emit('checkout:completed', {
      bookingId: booking.id,
      room_number: room.room_number,
    });
    const email = await emailService.sendCheckoutInvoice({
      to: booking.customer?.email || booking.guest_email || booking.booker_email,
      name: booking.customer?.full_name || booking.guest_name || booking.booker_name,
      bookingCode: booking.booking_code,
      invoiceNumber: invoice.invoice_number,
      roomNumber: room.room_number,
      totalAmount,
    });

    res.json({
      success: true,
      message: 'Check-out successful. Housekeeping task created.',
      data: {
        bookingId: booking.id,
        status: 'CheckedOut',
        actual_checkout: now,
        extended_hours: extendedHours,
        invoice,
        emailSent: email.sent === true,
      },
    });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

module.exports = { checkOut };
