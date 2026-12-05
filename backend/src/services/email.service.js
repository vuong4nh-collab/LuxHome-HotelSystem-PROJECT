const nodemailer = require('nodemailer');

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const createTransport = () => {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  const from = process.env.SMTP_FROM || SMTP_USER;

  if (!SMTP_HOST || !SMTP_PORT || !from) return null;

  const port = Number(SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be a valid TCP port');
  }
  if (Boolean(SMTP_USER) !== Boolean(SMTP_PASS)) {
    throw new Error('SMTP_USER and SMTP_PASS must both be configured');
  }

  return {
    transport: nodemailer.createTransport({
      host: SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE === 'true' || port === 465,
      ...(SMTP_USER ? { auth: { user: SMTP_USER, pass: SMTP_PASS } } : {}),
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    }),
    from,
  };
};

const verifySmtpConnection = async () => {
  try {
    const config = createTransport();
    if (!config) {
      console.warn('[email] SMTP is not configured; outgoing email is disabled');
      return false;
    }

    await config.transport.verify();
    console.info('[email] SMTP connection verified');
    return true;
  } catch (error) {
    console.error('[email] SMTP verification failed:', error.message);
    return false;
  }
};

const sendEmail = async ({ to, subject, text, html }) => {
  if (!to) return { sent: false, reason: 'missing_recipient' };

  try {
    const config = createTransport();
    if (!config) {
      console.warn('[email] Not sent: SMTP is not configured');
      return { sent: false, reason: 'smtp_not_configured' };
    }

    const result = await config.transport.sendMail({
      from: config.from,
      to,
      subject,
      text,
      html,
    });
    if (result.rejected?.length || (result.accepted && result.accepted.length === 0)) {
      console.error(`[email] Recipient rejected for "${subject}"`);
      return { sent: false, reason: 'delivery_failed' };
    }
    return { sent: true };
  } catch (error) {
    console.error(`[email] Failed to send "${subject}":`, error.message);
    return { sent: false, reason: 'delivery_failed' };
  }
};

const formatAmount = (amount) => `${Number(amount || 0).toLocaleString('vi-VN')} VNĐ`;

const sendOrderConfirmation = async ({ to, name, orderCode, amount, paymentPending, items = [] }) => {
  const safeName = escapeHtml(name || 'Quý khách');
  const safeCode = escapeHtml(orderCode);
  const itemRows = items.map((item) => {
    const label = escapeHtml(item.item_name || 'Dịch vụ');
    const price = escapeHtml(formatAmount(item.total_price));
    return `<li>${label}: ${price}</li>`;
  }).join('');
  const paymentMessage = paymentPending
    ? 'Đơn hàng đang chờ thanh toán. Vui lòng hoàn tất thanh toán theo hướng dẫn trong ứng dụng.'
    : 'Đơn hàng đã được xác nhận.';

  return sendEmail({
    to,
    subject: `Thông tin đơn hàng ${orderCode}`,
    text: [
      `Xin chào ${name || 'Quý khách'},`,
      `Đơn hàng ${orderCode} đã được ghi nhận.`,
      `Tổng tiền: ${formatAmount(amount)}.`,
      paymentMessage,
      ...items.map((item) => `${item.item_name || 'Dịch vụ'}: ${formatAmount(item.total_price)}`),
    ].join('\n'),
    html: `<p>Xin chào ${safeName},</p><p>Đơn hàng <strong>${safeCode}</strong> đã được ghi nhận.</p>` +
      `<p>Tổng tiền: <strong>${escapeHtml(formatAmount(amount))}</strong>.</p><p>${paymentMessage}</p>` +
      (itemRows ? `<ul>${itemRows}</ul>` : ''),
  });
};

const sendBookingConfirmation = async ({
  to, name, bookingCode, shortCode, checkIn, checkOut, roomName, amount,
}) => {
  const safeName = escapeHtml(name || 'Quý khách');
  const safeCode = escapeHtml(bookingCode);
  const safeShortCode = escapeHtml(shortCode || 'Đang cập nhật');
  const details = [
    `Ngày nhận phòng: ${checkIn}`,
    `Ngày trả phòng: ${checkOut}`,
    `Phòng: ${roomName || 'Đang cập nhật'}`,
  ];

  return sendEmail({
    to,
    subject: `Xác nhận đặt phòng ${bookingCode}`,
    text: [
      `Xin chào ${name || 'Quý khách'},`,
      `Mã đơn: ${bookingCode}.`,
      `Short code: ${shortCode || 'Đang cập nhật'}.`,
      'Đưa mã này hoặc SĐT đặt phòng cho lễ tân khi nhận phòng.',
      ...details,
      `Tổng tiền phòng: ${formatAmount(amount)}.`,
    ].join('\n'),
    html: `<p>Xin chào ${safeName},</p><p>Đặt phòng đã được xác nhận. Mã đơn: <strong>${safeCode}</strong>.</p>` +
      `<p>Short code: <strong>${safeShortCode}</strong>.</p>` +
      '<p>Đưa mã này hoặc SĐT đặt phòng cho lễ tân khi nhận phòng.</p>' +
      `<ul>${details.map((detail) => `<li>${escapeHtml(detail)}</li>`).join('')}</ul>` +
      `<p>Tổng tiền phòng: <strong>${escapeHtml(formatAmount(amount))}</strong>.</p>`,
  });
};

const sendCheckoutInvoice = async ({
  to, name, bookingCode, invoiceNumber, roomNumber, totalAmount,
}) => {
  const safeName = escapeHtml(name || 'Quý khách');
  const safeBookingCode = escapeHtml(bookingCode);
  const safeInvoiceNumber = escapeHtml(invoiceNumber);
  const safeRoomNumber = escapeHtml(roomNumber);
  const amount = formatAmount(totalAmount);

  return sendEmail({
    to,
    subject: `Hóa đơn trả phòng ${invoiceNumber}`,
    text: [
      `Xin chào ${name || 'Quý khách'},`,
      `Hóa đơn ${invoiceNumber} cho đặt phòng ${bookingCode} đã được phát hành.`,
      `Phòng: ${roomNumber}`,
      `Tổng thanh toán: ${amount}.`,
    ].join('\n'),
    html: `<p>Xin chào ${safeName},</p>` +
      `<p>Hóa đơn <strong>${safeInvoiceNumber}</strong> cho đặt phòng <strong>${safeBookingCode}</strong> đã được phát hành.</p>` +
      `<p>Phòng: <strong>${safeRoomNumber}</strong></p><p>Tổng thanh toán: <strong>${escapeHtml(amount)}</strong></p>`,
  });
};

const sendPaymentConfirmation = async ({ to, name, reference, amount }) => {
  const safeName = escapeHtml(name || 'Quý khách');
  const safeReference = escapeHtml(reference);

  return sendEmail({
    to,
    subject: `Xác nhận thanh toán ${reference}`,
    text: [
      `Xin chào ${name || 'Quý khách'},`,
      `Thanh toán cho ${reference} đã thành công.`,
      `Số tiền: ${formatAmount(amount)}.`,
    ].join('\n'),
    html: `<p>Xin chào ${safeName},</p><p>Thanh toán cho <strong>${safeReference}</strong> đã thành công.</p>` +
      `<p>Số tiền: <strong>${escapeHtml(formatAmount(amount))}</strong>.</p>`,
  });
};

const sendOtpEmail = async ({ to, name, otp, expiresMinutes = 10 }) => {
  const safeName = escapeHtml(name || 'Quý khách');
  const safeOtp = escapeHtml(otp);

  return sendEmail({
    to,
    subject: `Mã OTP đăng nhập LuxHome: ${otp}`,
    text: [
      `Xin chào ${name || 'Quý khách'},`,
      `Mã xác thực OTP đăng nhập LuxHome của bạn là: ${otp}`,
      `Mã có hiệu lực trong ${expiresMinutes} phút và chỉ sử dụng một lần.`,
      `Nếu bạn không yêu cầu mã này, vui lòng bỏ qua email.`,
    ].join('\n'),
    html: `<p>Xin chào ${safeName},</p>` +
      `<p>Mã xác thực OTP đăng nhập LuxHome của bạn là:</p>` +
      `<p style="font-size:24px;font-weight:bold;letter-spacing:4px;color:#0F766E;">${safeOtp}</p>` +
      `<p>Mã có hiệu lực trong <strong>${expiresMinutes} phút</strong> và chỉ sử dụng một lần.</p>` +
      `<p>Nếu bạn không yêu cầu mã này, vui lòng bỏ qua email.</p>`,
  });
};

const formatDateTimeVi = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('vi-VN', { hour12: false });
};

const sendServiceRequestReceived = async ({
  to,
  name,
  requestId,
  orderCode,
  serviceTitle,
  serviceType,
  partnerName,
  startAt,
  endAt,
  peopleCount,
  pickupLocation,
}) => {
  const safeName = escapeHtml(name || 'Quý khách');
  const typeLabel = serviceType === 'car' ? 'Thuê xe' : 'Tour du lịch';
  const details = [
    `Mã yêu cầu: #SR-${requestId} (Đơn ${orderCode})`,
    `Dịch vụ (${typeLabel}): ${serviceTitle}`,
    `Đối tác cung cấp: ${partnerName}`,
    `Thời gian bắt đầu: ${formatDateTimeVi(startAt)}`,
    ...(endAt ? [`Thời gian trả xe: ${formatDateTimeVi(endAt)}`] : []),
    ...(peopleCount ? [`Số người: ${peopleCount}`] : []),
    ...(pickupLocation ? [`Địa điểm đón/nhận: ${pickupLocation}`] : []),
    `Thanh toán: Trả trực tiếp cho đối tác khi sử dụng dịch vụ.`,
  ];

  return sendEmail({
    to,
    subject: `[LuxHome] Đã tiếp nhận yêu cầu ${typeLabel} #SR-${requestId}`,
    text: [
      `Xin chào ${name || 'Quý khách'},`,
      `LuxHome đã nhận được yêu cầu đặt dịch vụ của bạn và đang liên hệ đối tác xác nhận.`,
      ...details,
      `Bạn có thể đăng nhập bằng OTP email trên ứng dụng LuxHome để theo dõi trạng thái yêu cầu.`,
    ].join('\n'),
    html: `<p>Xin chào ${safeName},</p>` +
      `<p>LuxHome đã nhận được yêu cầu đặt dịch vụ của bạn và đang liên hệ đối tác để xác nhận lịch trống &amp; giá.</p>` +
      `<ul>${details.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>` +
      `<p>Quý khách có thể đăng nhập bằng <strong>OTP email</strong> trên ứng dụng LuxHome để theo dõi trạng thái.</p>`,
  });
};

const sendServiceRequestStatusChanged = async ({
  to,
  name,
  requestId,
  orderCode,
  serviceTitle,
  partnerName,
  status,
  staffNote,
}) => {
  const statusMap = {
    confirmed: 'ĐÃ XÁC NHẬN',
    rejected: 'BỊ TỪ CHỐI',
    cancelled: 'ĐÃ HỦY',
    completed: 'HOÀN TẤT',
  };
  const statusLabel = statusMap[status] || status;
  const safeName = escapeHtml(name || 'Quý khách');
  const safeTitle = escapeHtml(serviceTitle);
  const safePartner = escapeHtml(partnerName || 'Đối tác LuxHome');
  const safeNote = staffNote ? escapeHtml(staffNote) : '';

  const textLines = [
    `Xin chào ${name || 'Quý khách'},`,
    `Yêu cầu #SR-${requestId} (Đơn ${orderCode}) cho dịch vụ "${serviceTitle}" (${partnerName || 'Đối tác'}) đã chuyển sang trạng thái: ${statusLabel}.`,
    ...(staffNote ? [`Ghi chú / Lý do: ${staffNote}`] : []),
    `Liên hệ lễ tân LuxHome (1800-588-879) nếu quý khách cần hỗ trợ thêm.`,
  ];

  return sendEmail({
    to,
    subject: `[LuxHome] Yêu cầu #SR-${requestId} - ${statusLabel}`,
    text: textLines.join('\n'),
    html: `<p>Xin chào ${safeName},</p>` +
      `<p>Yêu cầu <strong>#SR-${escapeHtml(requestId)}</strong> (Đơn <strong>${escapeHtml(orderCode)}</strong>) cho dịch vụ <strong>${safeTitle}</strong> (${safePartner}) đã chuyển sang trạng thái: <strong>${escapeHtml(statusLabel)}</strong>.</p>` +
      (safeNote ? `<p><strong>Ghi chú / Lý do:</strong> ${safeNote}</p>` : '') +
      `<p>Liên hệ lễ tân LuxHome (1800-588-879) nếu quý khách cần hỗ trợ thêm.</p>`,
  });
};

module.exports = {
  verifySmtpConnection,
  sendOrderConfirmation,
  sendBookingConfirmation,
  sendCheckoutInvoice,
  sendPaymentConfirmation,
  sendOtpEmail,
  sendServiceRequestReceived,
  sendServiceRequestStatusChanged,
  escapeHtml,
};
