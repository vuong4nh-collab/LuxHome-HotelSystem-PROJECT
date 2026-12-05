const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize, Payment, Order, Invoice } = require('../../models');
const { createError } = require('../../middlewares/errorHandler');
const momoProvider = require('./providers/momo.provider');
const zalopayProvider = require('./providers/zalopay.provider');
const vietqrProvider = require('./providers/vietqr.provider');
const paymentService = require('./payment.service');
const emailService = require('../../services/email.service');

const PAYMENT_EXPIRY_SECONDS = 15 * 60; // 15 phút
const QR_EXPIRY_SECONDS = 15 * 60;

const genPaymentId = () => `PAY-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

const normalizeProviderMethod = (method) => {
  const m = String(method || '').trim().toLowerCase();
  if (m === 'momo') return { provider: 'momo', dbMethod: 'Momo' };
  if (m === 'zalopay') return { provider: 'zalopay', dbMethod: 'ZaloPay' };
  if (['vietqr', 'qr', 'qrcode', 'banktransfer'].includes(m)) {
    return { provider: 'vietqr', dbMethod: 'QRCode' };
  }
  return null;
};

// Reuse checkout's uninitialized TXN-* placeholder row if present, else create a new row
const allocatePendingPayment = async (target, orderId, { dbMethod, expiresAt, wallet = null }) => {
  const orderIdentifier = target.orderCode || String(orderId);
  let payment = null;

  if (target.orderDbId) {
    payment = await Payment.findOne({
      where: {
        order_id: target.orderDbId,
        status: 'Pending',
        transaction_ref: { [Op.like]: 'TXN-%' },
      },
      order: [['id', 'DESC']],
    });
  }

  const notes = paymentService.paymentMetadata(orderIdentifier, expiresAt.toISOString(), wallet);
  if (payment) {
    await payment.update({
      payment_method: dbMethod,
      expires_at: expiresAt,
      notes,
    });
    return payment;
  }

  return paymentService.createPaymentRecord(target, orderId, {
    amount: target.amount,
    payment_method: dbMethod,
    transaction_ref: genPaymentId(),
    status: 'Pending',
    expires_at: expiresAt,
    notes,
  });
};

// ══════════════════════════════════════════════════════════════
// POST /api/payments/create
// Unified payment initiation: { orderId, method: 'momo'|'zalopay'|'vietqr' }
// Lấy số tiền trực tiếp từ DB (không tin client)
// ══════════════════════════════════════════════════════════════
const createPaymentSession = async (req, res, next) => {
  try {
    const { orderId, method } = req.body || {};
    if (!paymentService.isValidOrderIdentifier(orderId)) {
      throw createError('orderId không hợp lệ', 400);
    }

    const normalized = normalizeProviderMethod(method);
    if (!normalized) {
      throw createError('Phương thức thanh toán phải là momo, zalopay hoặc vietqr', 400);
    }

    const target = await paymentService.resolveOrderOrBooking(orderId);
    if (target.order?.service_type === 'tour' || target.order?.service_type === 'car') {
      throw createError('Dịch vụ Tour/Thuê xe thanh toán trực tiếp cho đối tác, không hỗ trợ thanh toán online qua khách sạn.', 400);
    }
    await paymentService.assertGuestPaymentAccess(req, target);
    if (target.order?.payment_status === 'PAID') {
      throw createError('Đơn hàng đã được thanh toán', 409);
    }
    if (target.order?.order_status === 'CANCELLED') {
      throw createError('Đơn hàng đã bị hủy', 409);
    }
    if (!Number.isFinite(target.amount) || target.amount <= 0) {
      throw createError('Số tiền thanh toán không hợp lệ', 400);
    }

    const { provider, dbMethod } = normalized;
    const expiresAt = new Date(Date.now() + PAYMENT_EXPIRY_SECONDS * 1000);

    // Expire previous pending VietQR/wallet attempts if switching method
    if (target.orderDbId) {
      await Payment.update(
        { status: 'Expired' },
        {
          where: {
            order_id: target.orderDbId,
            status: 'Pending',
            transaction_ref: { [Op.notLike]: 'TXN-%' },
          },
        }
      );
    }

    const payment = await allocatePendingPayment(target, orderId, {
      dbMethod,
      expiresAt,
      wallet: provider === 'vietqr' ? null : provider,
    });

    const txnRef = provider === 'zalopay'
      ? zalopayProvider.makeTxnRef(payment.id)
      : `PAY-${payment.id}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const orderInfo = `Thanh toan don ${target.orderCode}`;

    try {
      let providerResult;
      if (provider === 'momo') {
        providerResult = await momoProvider.create({
          txnRef,
          amount: target.amount,
          orderInfo,
        });
      } else if (provider === 'zalopay') {
        providerResult = await zalopayProvider.create({
          txnRef,
          amount: target.amount,
          orderInfo,
          userId: req.user?.id || target.customerId || 'guest',
        });
      } else {
        const transferContent = vietqrProvider.buildTransferContent(target.orderCode || payment.id);
        providerResult = await vietqrProvider.create({
          txnRef,
          amount: target.amount,
          addInfo: transferContent,
        });
      }

      const meta = paymentService.paymentMetadata(
        target.orderCode || String(orderId),
        expiresAt.toISOString(),
        provider === 'vietqr' ? null : provider,
        providerResult.transferContent ? { transferContent: providerResult.transferContent } : {}
      );

      await payment.update({
        transaction_ref: txnRef,
        notes: meta,
        raw_response: providerResult.raw || null,
      });

      return res.json({
        success: true,
        data: {
          paymentId: txnRef,
          txnRef,
          provider,
          amount: target.amount,
          orderId: target.orderCode,
          expiresAt: expiresAt.toISOString(),
          ...(providerResult.payUrl ? { payUrl: providerResult.payUrl, deeplink: providerResult.deeplink || providerResult.payUrl } : {}),
          ...(providerResult.qrImageUrl ? {
            qrImageUrl: providerResult.qrImageUrl,
            transferContent: providerResult.transferContent,
            bankId: providerResult.bankId,
            bankName: providerResult.bankName,
            bankAccount: providerResult.bankAccount,
            bankAccountName: providerResult.bankAccountName,
          } : {}),
        },
      });
    } catch (providerErr) {
      await payment.update({
        transaction_ref: txnRef,
        status: 'Failed',
        raw_response: { error: providerErr.message },
      });
      throw providerErr;
    }
  } catch (err) {
    next(err);
  }
};

// ══════════════════════════════════════════════════════════════
// POST /api/payments/qr
// Tạo QR code ngân hàng động (VietQR / NAPAS 247)
// ══════════════════════════════════════════════════════════════
const createQrPayment = async (req, res, next) => {
  try {
    const { orderId, amount } = req.body;
    if (!paymentService.isValidOrderIdentifier(orderId) || !amount) {
      throw createError('orderId hoặc amount không hợp lệ', 400);
    }

    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) throw createError('amount phải là số dương', 400);

    const target = await paymentService.resolveOrderOrBooking(orderId);
    await paymentService.assertGuestPaymentAccess(req, target);
    if (Number(target.amount) !== numAmount) {
      throw createError(
        target.order ? 'Số tiền thanh toán không khớp với đơn hàng' : 'Số tiền thanh toán không khớp với đặt phòng',
        400
      );
    }
    const existingPayments = await Payment.findAll({
      where: {
        status: 'Pending',
        payment_method: 'QRCode',
        ...(target.orderDbId ? { order_id: target.orderDbId } : { invoice_id: target.invoiceId }),
      },
      order: [['id', 'DESC']],
      limit: 20,
    });

    const existingPayment = existingPayments.find((payment) => {
      const metadata = paymentService.parsePaymentMetadata(payment.notes);
      return String(metadata.orderId || '') === String(orderId) &&
        Number(payment.amount) === numAmount;
    });

    const transferContent = vietqrProvider.buildTransferContent(target.orderCode || orderId);
    const qrPayload = await vietqrProvider.create({
      txnRef: existingPayment?.transaction_ref || orderId,
      amount: numAmount,
      addInfo: transferContent,
    });

    if (existingPayment) {
      const meta = paymentService.parsePaymentMetadata(existingPayment.notes);
      return res.json({
        success: true,
        data: {
          paymentId: existingPayment.transaction_ref,
          qrImageUrl: qrPayload.qrImageUrl,
          transferContent: meta.transferContent || qrPayload.transferContent,
          bankName: qrPayload.bankName,
          bankAccount: qrPayload.bankAccount,
          bankAccountName: qrPayload.bankAccountName,
          expiresAt: existingPayment.expires_at ? new Date(existingPayment.expires_at).toISOString() : meta.expiresAt,
        },
      });
    }

    const expiresAt = new Date(Date.now() + QR_EXPIRY_SECONDS * 1000);
    const payment = await allocatePendingPayment(target, orderId, {
      dbMethod: 'QRCode',
      expiresAt,
    });
    const paymentId = payment.transaction_ref && !payment.transaction_ref.startsWith('TXN-')
      ? payment.transaction_ref
      : genPaymentId();
    await payment.update({
      transaction_ref: paymentId,
      notes: paymentService.paymentMetadata(orderId, expiresAt.toISOString(), null, { transferContent: qrPayload.transferContent }),
    });

    res.json({
      success: true,
      data: {
        paymentId,
        qrImageUrl: qrPayload.qrImageUrl,
        transferContent: qrPayload.transferContent,
        bankName: qrPayload.bankName,
        bankAccount: qrPayload.bankAccount,
        bankAccountName: qrPayload.bankAccountName,
        expiresAt: expiresAt.toISOString(),
      },
    });
  } catch (err) { next(err); }
};

// ══════════════════════════════════════════════════════════════
// POST /api/payments/wallet
// Tạo giao dịch ví điện tử thực qua MoMo / ZaloPay sandbox
// ══════════════════════════════════════════════════════════════
const createWalletPayment = async (req, res, next) => {
  try {
    const { orderId, amount, wallet } = req.body;
    if (!paymentService.isValidOrderIdentifier(orderId) || !amount || !wallet) {
      throw createError('orderId, amount, và wallet là bắt buộc và phải hợp lệ', 400);
    }
    if (!['momo', 'zalopay'].includes(wallet)) throw createError('wallet phải là momo hoặc zalopay', 400);

    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) throw createError('amount phải là số dương', 400);

    const target = await paymentService.resolveOrderOrBooking(orderId);
    await paymentService.assertGuestPaymentAccess(req, target);
    if (Number(target.amount) !== numAmount) {
      throw createError(
        target.order ? 'Số tiền thanh toán không khớp với đơn hàng' : 'Số tiền thanh toán không khớp với đặt phòng',
        400
      );
    }
    req.body = { orderId, method: wallet };
    return createPaymentSession(req, {
      json: (payload) => res.json({
        success: true,
        data: {
          paymentId: payload.data.paymentId,
          payUrl: payload.data.payUrl,
          deeplink: payload.data.deeplink || payload.data.payUrl,
          webFallbackUrl: payload.data.payUrl,
          expiresAt: payload.data.expiresAt,
        },
      }),
    }, next);
  } catch (err) { next(err); }
};

// ══════════════════════════════════════════════════════════════
// GET /api/payments/:paymentId/status  &  GET /api/payments/status/:orderId
// Polling trạng thái payment (từ DB — không tin query param redirect)
// ══════════════════════════════════════════════════════════════
const getPaymentStatus = async (req, res, next) => {
  try {
    const identifier = req.params.paymentId || req.params.orderId;
    let dbPayment = await Payment.findOne({
      where: { transaction_ref: identifier },
      order: [['id', 'DESC']],
    });

    if (!dbPayment && paymentService.isValidOrderIdentifier(identifier)) {
      const target = await paymentService.resolveOrderOrBooking(identifier);
      dbPayment = await Payment.findOne({
        where: target.orderDbId
          ? { order_id: target.orderDbId }
          : { invoice_id: target.invoiceId },
        order: [['id', 'DESC']],
      });
    }

    if (!dbPayment) throw createError('Không tìm thấy giao dịch', 404);

    const metadata = paymentService.parsePaymentMetadata(dbPayment.notes);
    let accessTarget;
    const targetIdentifier = metadata.orderId || dbPayment.order_id;
    if (targetIdentifier) {
      accessTarget = await paymentService.resolveOrderOrBooking(targetIdentifier);
    } else if (dbPayment.invoice_id) {
      const invoice = await Invoice.findByPk(dbPayment.invoice_id);
      if (invoice) {
        accessTarget = await paymentService.resolveOrderOrBooking(`BK${invoice.booking_id}`);
      }
    }
    if (!accessTarget) throw createError('Không tìm thấy đơn hàng hoặc đặt phòng', 404);
    await paymentService.assertGuestPaymentAccess(req, accessTarget);

    const expiresAtRaw = dbPayment.expires_at || metadata.expiresAt;
    const isExpired = dbPayment.payment_method !== 'QRCode' &&
      dbPayment.status === 'Pending' &&
      expiresAtRaw &&
      new Date(expiresAtRaw).getTime() <= Date.now();

    const mappedStatus = isExpired ? 'expired' : String(dbPayment.status).toLowerCase();
    res.json({
      success: true,
      data: {
        paymentId: dbPayment.transaction_ref,
        status: mappedStatus,
        provider: dbPayment.payment_method,
        amount: Number(dbPayment.amount),
        orderId: metadata.orderId || dbPayment.order_id,
        transferContent: metadata.transferContent || null,
        expiresAt: expiresAtRaw ? new Date(expiresAtRaw).toISOString() : null,
        paidAt: dbPayment.status === 'Success' ? dbPayment.paid_at : null,
      },
    });
  } catch (err) { next(err); }
};

// ══════════════════════════════════════════════════════════════
// POST /api/payments/momo/ipn
// IPN chính thức từ MoMo v2 (verify HMAC-SHA256, idempotent, HTTP 204)
// ══════════════════════════════════════════════════════════════
const momoIpn = async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!momoProvider.verifyIpn(b)) {
      return res.sendStatus(400);
    }

    const payment = await Payment.findOne({
      where: { transaction_ref: String(b.orderId || '') },
    });
    if (!payment || Number(payment.amount) !== Number(b.amount)) {
      return res.sendStatus(400);
    }

    if (Number(b.resultCode) === 0) {
      await paymentService.markPaid(payment.transaction_ref, {
        providerTxnId: b.transId ? String(b.transId) : null,
        raw: b,
      });
    } else {
      await paymentService.markFailed(payment.transaction_ref, b);
    }

    return res.sendStatus(204);
  } catch (err) {
    next(err);
  }
};

// ══════════════════════════════════════════════════════════════
// POST /api/payments/zalopay/callback
// Callback chính thức từ ZaloPay v2 (verify MAC bằng KEY2, idempotent)
// ══════════════════════════════════════════════════════════════
const zaloCallback = async (req, res) => {
  try {
    const { data, mac } = req.body || {};
    if (!zalopayProvider.verifyCallback({ data, mac })) {
      return res.json({ return_code: -1, return_message: 'mac not equal' });
    }

    let parsed;
    try {
      parsed = JSON.parse(data);
    } catch {
      return res.json({ return_code: 0, return_message: 'invalid data' });
    }

    const payment = await Payment.findOne({
      where: { transaction_ref: String(parsed.app_trans_id || '') },
    });
    if (!payment || Number(payment.amount) !== Number(parsed.amount)) {
      return res.json({ return_code: 0, return_message: 'invalid' });
    }

    await paymentService.markPaid(payment.transaction_ref, {
      providerTxnId: parsed.zp_trans_id ? String(parsed.zp_trans_id) : null,
      raw: parsed,
    });

    return res.json({ return_code: 1, return_message: 'success' });
  } catch (err) {
    console.error('ZaloPay callback error:', err);
    return res.json({ return_code: 0, return_message: err.message });
  }
};

// ══════════════════════════════════════════════════════════════
// POST /api/payments/webhook
// Generic HMAC webhook (giữ tương thích cho internal/test)
// ══════════════════════════════════════════════════════════════
const paymentWebhook = async (req, res, next) => {
  try {
    const { paymentId, status, signature, orderId, amount } = req.body;

    const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    if (!webhookSecret) {
      throw createError('Payment webhook is not configured', 503);
    }

    const payload = `${paymentId}:${status}:${orderId || ''}:${amount || ''}`;
    const expectedSig = crypto.createHmac('sha256', webhookSecret).update(payload).digest('hex');
    const hasValidSignatureFormat = typeof signature === 'string' && /^[a-f\d]{64}$/i.test(signature);

    if (!hasValidSignatureFormat || !crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expectedSig, 'hex'))) {
      throw createError('Invalid webhook signature', 401);
    }

    if (!['success', 'failed'].includes(status)) {
      throw createError('status phải là success hoặc failed', 400);
    }
    if (typeof paymentId !== 'string' || paymentId.length > 100 || !paymentId ||
        !paymentService.isValidOrderIdentifier(orderId) || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      throw createError('Thông tin giao dịch không hợp lệ', 400);
    }

    const transaction = await sequelize.transaction();
    try {
      const existingPayment = await Payment.findOne({
        where: { transaction_ref: paymentId },
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (!existingPayment) throw createError('Không tìm thấy giao dịch thanh toán', 404);

      const metadata = paymentService.parsePaymentMetadata(existingPayment.notes);
      if (String(metadata.orderId || '') !== String(orderId) || Number(existingPayment.amount) !== Number(amount)) {
        throw createError('Thông tin giao dịch không khớp', 409);
      }
      const expiresAtRaw = existingPayment.expires_at || metadata.expiresAt;
      if (expiresAtRaw && new Date(expiresAtRaw).getTime() <= Date.now() &&
          existingPayment.status === 'Pending') {
        throw createError('Giao dịch thanh toán đã hết hạn', 409);
      }
      if (existingPayment.status === (status === 'success' ? 'Success' : 'Failed')) {
        await transaction.commit();
        return res.json({ success: true, message: 'Webhook already processed' });
      }
      if (existingPayment.status !== 'Pending') throw createError('Giao dịch đã ở trạng thái kết thúc', 409);

      let paymentEmail;
      if (status === 'success') {
        paymentEmail = await paymentService.applySuccessfulPayment(existingPayment, orderId, amount, transaction);
      }

      await existingPayment.update({
        status: status === 'success' ? 'Success' : 'Failed',
        paid_at: status === 'success' ? new Date() : existingPayment.paid_at,
        notes: paymentService.serializeNotes({ ...metadata, webhookStatus: status }),
      }, { transaction });
      await transaction.commit();
      if (paymentEmail) {
        await emailService.sendPaymentConfirmation(paymentEmail);
      }
    } catch (error) {
      if (!transaction.finished) await transaction.rollback();
      throw error;
    }

    res.json({ success: true, message: 'Webhook received' });
  } catch (err) { next(err); }
};

// ══════════════════════════════════════════════════════════════
// GET /api/payments/staff/pending
// Danh sách giao dịch VietQR đang chờ admin/lễ tân đối chiếu sao kê
// ══════════════════════════════════════════════════════════════
const listPendingPayments = async (req, res, next) => {
  try {
    const payments = await Payment.findAll({
      where: { status: 'Pending', payment_method: ['QRCode', 'BankTransfer'] },
      order: [['id', 'DESC']],
      limit: 100,
    });
    res.json({
      success: true,
      data: payments.map((payment) => {
        const metadata = paymentService.parsePaymentMetadata(payment.notes);
        return {
          id: payment.id,
          paymentId: payment.transaction_ref,
          orderId: metadata.orderId || payment.order_id || null,
          transferContent: metadata.transferContent || vietqrProvider.buildTransferContent(metadata.orderId || payment.order_id || payment.id),
          amount: Number(payment.amount),
          paymentMethod: payment.payment_method,
          createdAt: payment.paid_at,
          expiresAt: payment.expires_at || metadata.expiresAt || null,
          status: payment.status,
        };
      }),
    });
  } catch (err) { next(err); }
};

// ══════════════════════════════════════════════════════════════
// POST /api/payments/staff/:paymentId/confirm
// Admin/Lễ tân xác nhận đã nhận tiền chuyển khoản VietQR
// ══════════════════════════════════════════════════════════════
const confirmPaymentByStaff = async (req, res, next) => {
  const { paymentId } = req.params;
  const bankReference = typeof req.body?.bankReference === 'string'
    ? req.body.bankReference.trim().slice(0, 100)
    : '';
  const note = typeof req.body?.note === 'string'
    ? req.body.note.trim().slice(0, 100)
    : '';
  if (!paymentId || paymentId.length > 100) {
    return next(createError('paymentId không hợp lệ', 400));
  }

  try {
    const payment = await Payment.findOne({ where: { transaction_ref: paymentId } });
    if (!payment) throw createError('Không tìm thấy giao dịch', 404);
    if (payment.status !== 'Pending') throw createError('Giao dịch không ở trạng thái chờ xác nhận', 409);

    const metadata = paymentService.parsePaymentMetadata(payment.notes);
    const orderId = payment.order_id || metadata.orderId;
    if (!paymentService.isValidOrderIdentifier(orderId)) {
      throw createError('Thông tin đơn hàng không hợp lệ', 409);
    }

    const updated = await paymentService.markPaid(paymentId, {
      confirmedBy: req.user.id,
      confirmedByRole: req.user.role?.name,
      ip: req.ip,
      bankReference,
      note,
      raw: bankReference || note ? { bankReference, note } : undefined,
    });
    if (!updated) throw createError('Giao dịch không ở trạng thái chờ xác nhận', 409);

    res.json({
      success: true,
      message: 'Đã xác nhận khách hàng thanh toán',
      data: { paymentId, status: 'Success' },
    });
  } catch (err) {
    next(err);
  }
};

// ══════════════════════════════════════════════════════════════
// POST /api/payments/sandbox-confirm
// Endpoint sandbox để simulate webhook thành công (dev/test only)
// ══════════════════════════════════════════════════════════════
const sandboxConfirm = async (req, res, next) => {
  try {
    const sandboxEnabled = process.env.NODE_ENV === 'test' ||
      (process.env.NODE_ENV === 'development' && process.env.ENABLE_PAYMENT_SANDBOX === 'true');
    if (!sandboxEnabled) {
      throw createError('Sandbox endpoint disabled in production', 403);
    }
    const { paymentId } = req.body;
    if (typeof paymentId !== 'string' || paymentId.length > 100 || !paymentId) {
      throw createError('paymentId required', 400);
    }
    if (!process.env.PAYMENT_WEBHOOK_SECRET) {
      throw createError('Payment webhook is not configured', 503);
    }

    const payment = await Payment.findOne({ where: { transaction_ref: paymentId } });
    if (!payment) throw createError('paymentId not found', 404);
    if (payment.status !== 'Pending') throw createError('Giao dịch không ở trạng thái chờ thanh toán', 409);
    const metadata = paymentService.parsePaymentMetadata(payment.notes);
    const orderId = metadata.orderId;
    const amount = Number(payment.amount);
    if (!paymentService.isValidOrderIdentifier(orderId) || !Number.isFinite(amount) || amount <= 0) {
      throw createError('Thông tin giao dịch không hợp lệ', 409);
    }

    req.body = { paymentId, status: 'success', orderId, amount };
    const payload = `${paymentId}:success:${orderId}:${amount}`;
    req.body.signature = crypto.createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET)
      .update(payload)
      .digest('hex');
    return paymentWebhook(req, res, next);
  } catch (err) { next(err); }
};

module.exports = {
  createPaymentSession,
  createQrPayment,
  getPaymentStatus,
  createWalletPayment,
  momoIpn,
  zaloCallback,
  paymentWebhook,
  sandboxConfirm,
  listPendingPayments,
  confirmPaymentByStaff,
};
