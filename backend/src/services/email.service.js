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
  to, name, bookingCode, checkIn, checkOut, roomName, amount,
}) => {
  const safeName = escapeHtml(name || 'Quý khách');
  const safeCode = escapeHtml(bookingCode);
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
      `Đặt phòng ${bookingCode} đã được xác nhận.`,
      ...details,
      `Tổng tiền phòng: ${formatAmount(amount)}.`,
    ].join('\n'),
    html: `<p>Xin chào ${safeName},</p><p>Đặt phòng <strong>${safeCode}</strong> đã được xác nhận.</p>` +
      `<ul>${details.map((detail) => `<li>${escapeHtml(detail)}</li>`).join('')}</ul>` +
      `<p>Tổng tiền phòng: <strong>${escapeHtml(formatAmount(amount))}</strong>.</p>`,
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

module.exports = {
  verifySmtpConnection,
  sendOrderConfirmation,
  sendBookingConfirmation,
  sendPaymentConfirmation,
};
