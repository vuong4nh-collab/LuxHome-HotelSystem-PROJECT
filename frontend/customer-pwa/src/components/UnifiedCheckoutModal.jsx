import React, { useState, useEffect, useRef } from 'react';
import {
  X, AlertCircle, CreditCard, QrCode, ExternalLink, Clock,
  BedDouble, Compass, Car, ArrowRight, CheckCircle2, Copy, RefreshCw
} from 'lucide-react';
import api from '../api';
import AccessibleDialog from './AccessibleDialog.jsx';
import { paymentAccessConfig, storePaymentAccessToken } from '../paymentAccess';

const PAYMENT_METHODS = [
  { id: 'BankTransfer', name: 'Chuyển Khoản Ngân Hàng (VietQR)', icon: QrCode, desc: 'Quét mã QR động với đúng số tiền & nội dung' },
  { id: 'Momo', name: 'Ví Điện Tử MoMo', icon: CreditCard, desc: 'Chuyển hướng sang cổng thanh toán MoMo Sandbox' },
  { id: 'ZaloPay', name: 'Ví Điện Tử ZaloPay', icon: CreditCard, desc: 'Chuyển hướng sang cổng thanh toán ZaloPay Sandbox' },
  { id: 'Cash', name: 'Thanh Toán Tại Khách Sạn / Khi Nhận Dịch Vụ', icon: CheckCircle2, desc: 'Thanh toán trực tiếp bằng tiền mặt hoặc thẻ' },
];

export default function UnifiedCheckoutModal({
  isOpen,
  onClose,
  items = [],
  user,
  onSuccess,
}) {
  const [customerName, setCustomerName] = useState(user?.full_name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [email, setEmail] = useState(user?.email || '');
  const [address, setAddress] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [selectedPayment, setSelectedPayment] = useState('BankTransfer');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdOrder, setCreatedOrder] = useState(null);
  const [paymentAccessToken, setPaymentAccessToken] = useState('');
  const [paymentSession, setPaymentSession] = useState(null);
  const [paymentError, setPaymentError] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('pending'); // pending | success | failed | expired
  const [copied, setCopied] = useState(false);
  const idempotencyRequest = useRef({ fingerprint: null, key: null });

  useEffect(() => {
    if (user) {
      if (!customerName) setCustomerName(user.full_name || '');
      if (!email) setEmail(user.email || '');
      if (!phone) setPhone(user.phone || '');
    }
  }, [user]);

  const totalAmount = items.reduce((sum, it) => sum + Number(it.totalPrice || 0), 0);

  const initiateGatewayPayment = async (order, method, accessToken = paymentAccessToken) => {
    setPaymentError('');
    const methodMap = {
      BankTransfer: 'vietqr',
      Momo: 'momo',
      ZaloPay: 'zalopay',
    };
    const apiMethod = methodMap[method];
    if (!apiMethod) return;

    try {
      const payRes = await api.post('/payments/create', {
        orderId: order.order_code,
        method: apiMethod,
      }, paymentAccessConfig(accessToken));
      const session = payRes.data?.data;
      storePaymentAccessToken(session?.paymentId, accessToken);
      setPaymentSession(session);
      setPaymentStatus('pending');

      if ((apiMethod === 'momo' || apiMethod === 'zalopay') && session?.payUrl) {
        window.location.href = session.payUrl;
      }
    } catch (payErr) {
      setPaymentError(
        payErr.response?.data?.message ||
        'Không thể khởi tạo cổng thanh toán. Bạn có thể chuyển sang VietQR hoặc thử lại trong mục Đơn hàng.'
      );
    }
  };

  // Poll trạng thái thanh toán VietQR (chờ khách sạn xác nhận)
  useEffect(() => {
    if (!paymentSession?.paymentId || paymentSession?.provider !== 'vietqr' || paymentStatus === 'success') {
      return undefined;
    }

    let cancelled = false;
    let timer = null;

    const poll = async () => {
      try {
        const { data } = await api.get(
          `/payments/${encodeURIComponent(paymentSession.paymentId)}/status`,
          paymentAccessConfig(paymentAccessToken)
        );
        const st = String(data?.data?.status || '').toLowerCase();
        if (!cancelled && st) {
          setPaymentStatus(st);
          if (st === 'success' || st === 'failed' || st === 'expired') return;
        }
      } catch {
        // Ignore transient poll errors
      }
      if (!cancelled) {
        timer = setTimeout(poll, 3000);
      }
    };

    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [paymentSession, paymentStatus, paymentAccessToken]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!customerName.trim() || !phone.trim() || !email.trim()) {
      setError('Vui lòng điền đầy đủ họ tên, số điện thoại và email liên hệ.');
      return;
    }

    setSubmitting(true);
    try {
      const hotelBookings = items
        .filter((it) => it.type === 'hotel')
        .map((it) => ({
          roomId: it.roomId || it.room_id,
          checkIn: it.checkIn || it.checkin_date,
          checkOut: it.checkOut || it.checkout_date,
          guests: it.guests || 2,
          specialRequests: it.specialRequests || specialRequests,
        }));

      const tourBookings = items
        .filter((it) => it.type === 'tour')
        .map((it) => ({
          tourId: it.tourId || it.tour_id,
          scheduleId: it.scheduleId || null,
          tourDate: it.tourDate,
          people: it.people || 1,
          pickupLocation: it.pickupLocation || '',
        }));

      const carRentals = items
        .filter((it) => it.type === 'car')
        .map((it) => ({
          carId: it.carId || it.car_id,
          pickup: it.pickupDatetime,
          return: it.returnDatetime,
          driverRequired: Boolean(it.driverRequired),
          pickupLocation: it.pickupLocation || '',
          dropoffLocation: it.dropoffLocation || '',
        }));

      const payload = {
        hotelBookings,
        tourBookings,
        carRentals,
        customerInfo: {
          fullName: customerName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          notes: specialRequests.trim(),
        },
        paymentMethod: selectedPayment,
      };

      const fingerprint = JSON.stringify(payload);
      if (idempotencyRequest.current.fingerprint !== fingerprint) {
        idempotencyRequest.current = { fingerprint, key: crypto.randomUUID() };
      }
      const res = await api.post('/checkout', payload, {
        headers: { 'Idempotency-Key': idempotencyRequest.current.key },
      });
      const order = res.data?.data;
      const accessToken = res.data?.paymentAccessToken || '';
      setPaymentAccessToken(accessToken);
      setCreatedOrder(order);
      idempotencyRequest.current = { fingerprint: null, key: null };
      if (onSuccess) onSuccess(order);

      if (selectedPayment !== 'Cash' && order?.order_code) {
        await initiateGatewayPayment(order, selectedPayment, accessToken);
      }
    } catch (err) {
      console.error('Checkout error:', err);
      setError(err.response?.data?.message || err.message || 'Đặt đơn hàng không thành công. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = (text) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!isOpen) return null;

  return (
    <AccessibleDialog
      className="unified-checkout-backdrop"
      ariaLabelledBy={createdOrder ? 'checkout-success-title' : 'checkout-dialog-title'}
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="unified-checkout-modal" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Đóng thanh toán">
          <X size={20} />
        </button>

        {createdOrder ? (
          <div className="checkout-success-view">
            <div className="success-icon-wrap">
              {paymentStatus === 'success' || selectedPayment === 'Cash' ? (
                <CheckCircle2 size={56} color="#16A34A" />
              ) : (
                <Clock size={52} color="#D97706" />
              )}
            </div>

            <h3 id="checkout-success-title">
              {paymentStatus === 'success'
                ? 'Thanh Toán Thành Công!'
                : selectedPayment === 'Cash'
                  ? 'Đặt Đơn Hàng Thành Công!'
                  : 'Đơn Hàng Đang Chờ Thanh Toán'}
            </h3>
            <p className="success-desc">
              Mã đơn hàng: <strong className="order-code-pill">{createdOrder.order_code}</strong>
            </p>

            <div className="success-summary-card">
              <div className="summary-row">
                <span>Khách hàng:</span>
                <strong>{createdOrder.contact_name}</strong>
              </div>
              <div className="summary-row">
                <span>Số điện thoại:</span>
                <span>{createdOrder.contact_phone}</span>
              </div>
              <div className="summary-row">
                <span>Tổng thanh toán:</span>
                <strong className="success-price">
                  {Number(createdOrder.final_amount).toLocaleString('vi-VN')} đ
                </strong>
              </div>
              <div className="summary-row">
                <span>Phương thức:</span>
                <span>{selectedPayment === 'BankTransfer' ? 'Chuyển khoản VietQR' : selectedPayment}</span>
              </div>
            </div>

            {paymentError && (
              <div className="checkout-alert-error" role="alert" style={{ marginTop: 12 }}>
                <AlertCircle size={18} />
                <div>
                  <div>{paymentError}</div>
                  <button
                    type="button"
                    className="btn-finish-checkout"
                    style={{ marginTop: 8, padding: '8px 12px', fontSize: 13 }}
                    onClick={() => {
                      setSelectedPayment('BankTransfer');
                      initiateGatewayPayment(createdOrder, 'BankTransfer');
                    }}
                  >
                    <QrCode size={15} /> Chuyển sang quét VietQR
                  </button>
                </div>
              </div>
            )}

            {(selectedPayment === 'Momo' || selectedPayment === 'ZaloPay') && paymentSession?.payUrl && (
              <div className="qr-payment-card" style={{ marginTop: 14 }}>
                <p style={{ marginBottom: 10 }}>Đang chuyển hướng tới cổng {selectedPayment}...</p>
                <a
                  href={paymentSession.payUrl}
                  className="btn-finish-checkout"
                  style={{ display: 'inline-flex', textDecoration: 'none' }}
                >
                  Mở cổng thanh toán {selectedPayment} <ExternalLink size={16} />
                </a>
              </div>
            )}

            {selectedPayment === 'BankTransfer' && paymentSession?.qrImageUrl && (
              <div className="qr-payment-card">
                <div className="qr-badge">
                  <QrCode size={16} /> Quét Mã VietQR Động (Tự động điền số tiền)
                </div>
                <div className="qr-code-img-wrap">
                  <img
                    src={paymentSession.qrImageUrl}
                    alt="QR thanh toán VietQR"
                    className="vietqr-img"
                  />
                </div>
                <div className="qr-bank-details">
                  <div className="bank-info-line">
                    <span>Ngân hàng:</span> <strong>{paymentSession.bankName || 'MB Bank'}</strong>
                  </div>
                  <div className="bank-info-line">
                    <span>Số tài khoản:</span> <strong>{paymentSession.bankAccount}</strong>
                  </div>
                  <div className="bank-info-line">
                    <span>Chủ tài khoản:</span> <strong>{paymentSession.bankAccountName}</strong>
                  </div>
                  <div className="bank-info-line">
                    <span>Nội dung chuyển khoản:</span>
                    <button
                      type="button"
                      className="copyable-code"
                      onClick={() => handleCopy(paymentSession.transferContent)}
                      aria-label={`Sao chép nội dung chuyển khoản ${paymentSession.transferContent}`}
                    >
                      {paymentSession.transferContent} <Copy size={13} />
                    </button>
                  </div>
                </div>
                {copied && <span className="copy-notice">Đã sao chép nội dung chuyển khoản!</span>}
                <p style={{ fontSize: 12, color: paymentStatus === 'success' ? '#16A34A' : '#B45309', marginTop: 10 }}>
                  {paymentStatus === 'success'
                    ? '✓ Khách sạn đã xác nhận nhận được tiền!'
                    : '⏳ Trạng thái: Chờ khách sạn xác nhận chuyển khoản (tự động cập nhật)...'}
                </p>
              </div>
            )}

            <button
              type="button"
              className="btn-finish-checkout"
              onClick={onClose}
            >
              Xem Chi Tiết Đơn Hàng Của Tôi <ArrowRight size={18} />
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="checkout-form-view">
            <div className="checkout-modal-header">
              <h2 id="checkout-dialog-title">Xác Nhận & Đặt Toàn Bộ Chuyến Đi</h2>
              <p>Một đơn hàng duy nhất cho trọn gói phòng, tour du lịch & thuê xe</p>
            </div>

            {error && (
              <div className="checkout-alert-error" role="alert">
                <AlertCircle size={18} /> {error}
              </div>
            )}

            <div className="checkout-modal-scroll">
              <div className="checkout-block">
                <h3>Các Dịch Vụ Trong Chuyến Đi ({items.length})</h3>
                <div className="mini-items-list">
                  {items.map((it, idx) => (
                    <div key={it.id || idx} className="mini-item-row">
                      <div className="mini-item-left">
                        {it.type === 'hotel' && <BedDouble size={16} className="text-purple" />}
                        {it.type === 'tour' && <Compass size={16} className="text-pink" />}
                        {it.type === 'car' && <Car size={16} className="text-teal" />}
                        <div>
                          <strong>{it.name}</strong>
                          <div className="mini-subtext">
                            {it.type === 'hotel' && `${it.nights} đêm (${it.checkIn} → ${it.checkOut})`}
                            {it.type === 'tour' && `Khởi hành: ${it.tourDate} • ${it.people} người`}
                            {it.type === 'car' && `Thuê ${it.rentalDays} ngày ${it.driverRequired ? '• Có tài xế' : '• Tự lái'}`}
                          </div>
                        </div>
                      </div>
                      <span className="mini-price">
                        {Number(it.totalPrice).toLocaleString('vi-VN')} đ
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="checkout-block">
                <h3>Thông Tin Khách Hàng Đại Diện</h3>
                <div className="form-grid-2col">
                  <div className="form-field">
                    <label htmlFor="checkout-fullname">Họ và tên *</label>
                    <input
                      id="checkout-fullname"
                      type="text"
                      className="form-input"
                      placeholder="Nguyễn Văn A"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      required
                      aria-required="true"
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="checkout-phone">Số điện thoại liên hệ *</label>
                    <input
                      id="checkout-phone"
                      type="tel"
                      className="form-input"
                      placeholder="0912345678"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      required
                      aria-required="true"
                    />
                  </div>
                </div>

                <div className="form-grid-2col" style={{ marginTop: '12px' }}>
                  <div className="form-field">
                    <label htmlFor="checkout-email">Email liên hệ *</label>
                    <input
                      id="checkout-email"
                      type="email"
                      className="form-input"
                      placeholder="khachhang@email.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      aria-required="true"
                    />
                    <small>Email dùng để liên hệ và tra cứu đơn hàng.</small>
                  </div>

                  <div className="form-field">
                    <label htmlFor="checkout-address">Địa chỉ liên hệ</label>
                    <input
                      id="checkout-address"
                      type="text"
                      className="form-input"
                      placeholder="Hà Nội, TP.HCM..."
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-field" style={{ marginTop: '12px' }}>
                  <label htmlFor="checkout-notes">Ghi chú đặc biệt cho chuyến đi</label>
                  <textarea
                    id="checkout-notes"
                    className="form-textarea"
                    rows="2"
                    placeholder="Yêu cầu tầng cao, giờ đón tour, đón xe tại sảnh khách sạn..."
                    value={specialRequests}
                    onChange={(e) => setSpecialRequests(e.target.value)}
                  ></textarea>
                </div>
              </div>

              <div className="checkout-block">
                <h3>Phương Thức Thanh Toán</h3>
                <div className="payment-options-grid">
                  {PAYMENT_METHODS.map((pm) => {
                    const Icon = pm.icon;
                    const isSelected = selectedPayment === pm.id;
                    return (
                      <button
                        type="button"
                        key={pm.id}
                        className={`payment-option-card ${isSelected ? 'active' : ''}`}
                        onClick={() => setSelectedPayment(pm.id)}
                        aria-pressed={isSelected}
                      >
                        <div className="option-radio">
                          {isSelected && <div className="radio-dot" />}
                        </div>
                        <div className="option-info">
                          <div className="option-title">
                            <Icon size={16} /> {pm.name}
                          </div>
                          <p className="option-desc">{pm.desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="checkout-modal-footer">
              <div className="checkout-total-box">
                <span className="label">Tổng Toàn Bộ Đơn Hàng ({items.length} dịch vụ)</span>
                <span className="amount">{totalAmount.toLocaleString('vi-VN')} đ</span>
                <span className="tax-included-note" style={{ fontSize: '11px', color: '#16A34A', display: 'block', marginTop: '2px' }}>
                  ✓ Đã bao gồm 10% thuế GTGT &amp; phí dịch vụ
                </span>
              </div>

              <button
                type="submit"
                className="btn-submit-order"
                disabled={submitting}
              >
                {submitting ? 'Đang Xử Lý Đơn Hàng...' : 'Xác Nhận Đặt Chuyến Đi →'}
              </button>
            </div>
          </form>
        )}
      </div>
    </AccessibleDialog>
  );
}
