import React, { useState, useEffect } from 'react';
import {
  BedDouble, Calendar, MapPin, AlertCircle,
  CreditCard, XCircle, ArrowRight, RefreshCw, QrCode, ReceiptText, ChevronRight,
  Compass, Car, ShieldAlert, ShieldCheck, X, Copy, Phone, Mail, User
} from 'lucide-react';
import api from '../api';
import AccessibleDialog from './AccessibleDialog.jsx';
import { PAYMENT_QR_IMAGE_URL } from '../paymentQr';

const STATUS_TABS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'pending', label: 'Chờ xử lý' },
  { id: 'confirmed', label: 'Đã xác nhận' },
  { id: 'staying', label: 'Đang lưu trú' },
  { id: 'completed', label: 'Hoàn tất' },
  { id: 'cancelled', label: 'Đã hủy / Từ chối' },
];

const SR_STATUS_META = {
  requested: { label: 'Chờ đối tác xác nhận', cls: 'badge-pending' },
  confirmed: { label: 'Đã xác nhận', cls: 'badge-confirmed' },
  rejected: { label: 'Từ chối', cls: 'badge-cancelled' },
  cancelled: { label: 'Đã hủy', cls: 'badge-cancelled' },
  completed: { label: 'Hoàn tất', cls: 'badge-completed' },
};

const formatDate = (value) => {
  if (!value) return '—';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const ORDER_STATUS_LABELS = {
  CONFIRMED: 'Đã xác nhận',
  PENDING: 'Chờ xử lý',
  PENDING_PAYMENT: 'Chờ thanh toán',
  REQUESTED: 'Chờ xử lý',
  IN_PROGRESS: 'Đang lưu trú',
  CHECKEDIN: 'Đang lưu trú',
  COMPLETED: 'Hoàn tất',
  CHECKEDOUT: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
  REJECTED: 'Đã từ chối',
  NOSHOW: 'Không đến',
};

const PAYMENT_STATUS_LABELS = {
  PAID: 'Đã thanh toán',
  SUCCESS: 'Đã thanh toán',
  COMPLETED: 'Đã thanh toán',
  UNPAID: 'Chưa thanh toán',
  PENDING: 'Chờ thanh toán',
  FAILED: 'Thanh toán thất bại',
  REFUNDED: 'Đã hoàn tiền',
};

const labelFromMap = (map, value, fallback) => {
  const key = String(value || '').toUpperCase();
  if (!key) return fallback;
  return map[key] || fallback;
};

const orderStatusChipClass = (value) => {
  const key = String(value || '').toUpperCase();
  if (['CANCELLED', 'REJECTED', 'NOSHOW'].includes(key)) return 'is-danger';
  if (['COMPLETED', 'CHECKEDOUT'].includes(key)) return 'is-done';
  if (['IN_PROGRESS', 'CHECKEDIN'].includes(key)) return 'is-stay';
  if (key === 'CONFIRMED') return 'is-confirmed';
  return 'is-pending';
};

const paymentStatusChipClass = (value) => {
  const key = String(value || '').toUpperCase();
  if (['PAID', 'SUCCESS', 'COMPLETED'].includes(key)) return 'is-paid';
  if (key === 'FAILED') return 'is-danger';
  if (key === 'REFUNDED') return 'is-done';
  return 'is-pending';
};

const formatDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${formatDate(date)} ${date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
};

const getOrderTab = (ord) => {
  const serviceStatus = String(ord.serviceRequests?.[0]?.status || '').toLowerCase();
  if (serviceStatus) {
    if (serviceStatus === 'requested') return 'pending';
    if (serviceStatus === 'confirmed') return 'confirmed';
    if (serviceStatus === 'completed') return 'completed';
    if (serviceStatus === 'cancelled' || serviceStatus === 'rejected') return 'cancelled';
    return null;
  }

  const status = String(ord.order_status || ord.status || '').toUpperCase();
  const paymentStatus = String(ord.payment_status || '').toUpperCase();
  if (['CANCELLED', 'REJECTED', 'NOSHOW'].includes(status)) return 'cancelled';
  if (['IN_PROGRESS', 'CHECKEDIN'].includes(status)) return 'staying';
  if (['COMPLETED', 'CHECKEDOUT'].includes(status)) return 'completed';
  if (
    ['REQUESTED', 'PENDING_PAYMENT', 'PENDING'].includes(status) ||
    ['UNPAID', 'PENDING'].includes(paymentStatus)
  ) return 'pending';
  if (status === 'CONFIRMED') return 'confirmed';
  return null;
};

const matchesSubTab = (ord, tabId) => (
  tabId === 'all' || getOrderTab(ord) === tabId
);

const getHotelStayPresentation = (ord, booking) => {
  const orderStatus = String(ord.order_status || ord.status || '').toUpperCase();
  const bookingStatus = String(booking?.status || '').toUpperCase();
  const awaitingConfirmation = ['PENDING', 'PENDING_PAYMENT', 'REQUESTED'].includes(orderStatus)
    || ['PENDING', 'REQUESTED'].includes(bookingStatus);

  if (awaitingConfirmation) return { stage: 'pending' };
  if (['CHECKEDOUT', 'COMPLETED'].includes(orderStatus) || bookingStatus === 'CHECKEDOUT') {
    return { stage: 'checkedout' };
  }
  if (['IN_PROGRESS', 'CHECKEDIN'].includes(orderStatus) || bookingStatus === 'CHECKEDIN') {
    return { stage: 'checkedin' };
  }
  return { stage: 'confirmed' };
};

const getOrderStatusPresentation = (ord, tabId) => {
  const serviceStatus = ord.serviceRequests?.[0]?.status;
  if (serviceStatus) {
    const meta = SR_STATUS_META[String(serviceStatus).toLowerCase()];
    return meta || { label: serviceStatus, cls: 'badge-pending' };
  }

  if (tabId === 'pending') {
    const paymentStatus = String(ord.payment_status || '').toUpperCase();
    const status = String(ord.order_status || ord.status || '').toUpperCase();
    const isAwaitingPayment = ['PENDING_PAYMENT', 'UNPAID', 'PENDING'].includes(paymentStatus) ||
      status === 'PENDING_PAYMENT';
    return { label: isAwaitingPayment ? 'Chờ thanh toán' : 'Chờ xử lý', cls: 'badge-pending' };
  }
  if (tabId === 'confirmed') return { label: 'Đã xác nhận', cls: 'badge-confirmed' };
  if (tabId === 'staying') return { label: 'Đang lưu trú', cls: 'badge-staying' };
  if (tabId === 'completed') return { label: 'Hoàn tất', cls: 'badge-completed' };
  if (tabId === 'cancelled') return { label: 'Đã hủy', cls: 'badge-cancelled' };

  return {
    label: ord.order_status || ord.status || 'Đang cập nhật',
    cls: 'badge-pending',
  };
};

function OrderDetailPanel({ order, onOpenDetails }) {
  if (!order) {
    return (
      <aside className="order-detail order-detail-placeholder">
        <ReceiptText size={32} aria-hidden="true" />
        <h2>Chọn một đơn hàng</h2>
        <p>Thông tin đơn hàng bạn chọn sẽ hiển thị tại đây.</p>
      </aside>
    );
  }

  const statusTab = getOrderTab(order);
  const status = getOrderStatusPresentation(order, statusTab);
  const paymentStatus = labelFromMap(PAYMENT_STATUS_LABELS, order.payment_status, 'Đang cập nhật');
  const total = Number(order.final_amount ?? order.total_amount ?? 0);
  const items = [
    ...(order.hotelBookings || []).map((booking) => ({
      title: `Khách sạn · Phòng ${booking.room?.room_number || 'đang cập nhật'}`,
      detail: `${booking.room?.roomType?.name || 'Lưu trú'} · ${formatDate(booking.checkin_date)} – ${formatDate(booking.checkout_date)}`,
    })),
    ...(order.serviceRequests || []).map((request) => ({
      title: request.service?.title || 'Dịch vụ đối tác',
      detail: `${formatDateTime(request.start_at)}${request.people_count ? ` · ${request.people_count} khách` : ''}`,
    })),
    ...(order.tourBookings || []).map((booking) => ({
      title: booking.tour?.name || 'Tour du lịch',
      detail: `${formatDate(booking.tour_date)} · ${booking.number_of_people || 1} khách`,
    })),
    ...(order.carRentals || []).map((rental) => ({
      title: rental.car?.name || 'Thuê xe',
      detail: `${rental.rental_days || 1} ngày · ${rental.driver_required ? 'Có tài xế' : 'Tự lái'}`,
    })),
  ];
  const displayedItems = items.length
    ? items
    : (order.items || []).map((item) => ({
      title: item.item_name || item.name || 'Dịch vụ',
      detail: item.quantity ? `${item.quantity} sản phẩm` : '',
    }));

  return (
    <aside className="order-detail">
      <div className="order-detail-heading">
        <div>
          <span>CHI TIẾT ĐƠN HÀNG</span>
          <h2>{order.order_code || `ORD-${order.id}`}</h2>
        </div>
        <ReceiptText size={22} aria-hidden="true" />
      </div>
      <div className="order-detail-status">
        <span className={`detail-chip ${orderStatusChipClass(order.order_status || order.status)}`}>{status.label}</span>
        <span className={`detail-chip ${paymentStatusChipClass(order.payment_status)}`}>{paymentStatus}</span>
      </div>
      <section className="order-detail-section">
        <h3>Dịch vụ đã đặt</h3>
        {displayedItems.length ? (
          <ul>
            {displayedItems.map((item, index) => (
              <li key={`${item.title}-${index}`}>
                <strong>{item.title}</strong>
                {item.detail && <span>{item.detail}</span>}
              </li>
            ))}
          </ul>
        ) : <p>Chưa có thông tin dịch vụ.</p>}
      </section>
      <section className="order-detail-section order-detail-contact">
        <h3>Thông tin khách hàng</h3>
        <p>{order.contact_name || '—'}</p>
        {order.contact_phone && <span>{order.contact_phone}</span>}
        {order.contact_email && <span>{order.contact_email}</span>}
      </section>
      <div className="order-detail-total">
        <span>Tổng thanh toán</span>
        <strong>{total.toLocaleString('vi-VN')} đ</strong>
      </div>
      <button type="button" className="order-detail-open-button" onClick={onOpenDetails}>
        Xem đầy đủ chi tiết <ChevronRight size={16} aria-hidden="true" />
      </button>
    </aside>
  );
}

export default function OrdersTab({
  user,
  localOrders = [],
  initialHotelBookingId = null,
  isDesktop = false,
  onExplore,
}) {
  const [activeSubTab, setActiveSubTab] = useState('all');
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(null);
  const [orderPaySession, setOrderPaySession] = useState(null);
  const [orderPayLoading, setOrderPayLoading] = useState(false);
  const [orderPayError, setOrderPayError] = useState('');
  const [orderPayStatus, setOrderPayStatus] = useState('pending');
  const [showCancelModal, setShowCancelModal] = useState(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const fetchOrders = async () => {
    setLoading(true);
    setError('');
    try {
      const endpoint = user ? '/me/orders' : '/orders';
      const res = await api.get(endpoint);
      const orderList = res.data?.data;
      if (!Array.isArray(orderList)) {
        throw new Error('Dữ liệu đơn hàng trả về không hợp lệ.');
      }

      if (orderList.length > 0) {
        setOrders(orderList);
        return;
      }

      if (user) {
        const bkRes = await api.get('/bookings/my');
        const legacyBookings = bkRes.data?.data;
        if (!Array.isArray(legacyBookings)) {
          throw new Error('Dữ liệu đặt phòng trả về không hợp lệ.');
        }

        if (legacyBookings.length > 0) {
          setOrders(legacyBookings.map((b) => ({
            id: b.id,
            order_code: `BK${String(b.id).padStart(4, '0')}`,
            order_status: b.status === 'CheckedIn' ? 'IN_PROGRESS' : b.status === 'CheckedOut' ? 'COMPLETED' : b.status === 'Cancelled' ? 'CANCELLED' : 'CONFIRMED',
            payment_status: 'PAID',
            total_amount: Number(b.room_price_total || 0),
            final_amount: Number(b.room_price_total || 0),
            contact_name: b.customer?.full_name || user.full_name,
            contact_phone: b.customer?.phone || user.phone,
            created_at: b.booking_date,
            hotelBookings: [b],
            tourBookings: [],
            carRentals: [],
            serviceRequests: [],
            items: [
              {
                service_type: 'HOTEL',
                item_name: `Phòng ${b.room?.room_number || ''} (${b.room?.roomType?.name || 'Deluxe'})`,
                total_price: Number(b.room_price_total || 0),
              },
            ],
          })));
        } else {
          setOrders(localOrders || []);
        }
        return;
      }

      setOrders(localOrders || []);
    } catch (err) {
      console.warn('Could not load orders:', err);
      setOrders(localOrders || []);
      setError(err.response?.data?.message || 'Không thể tải danh sách đơn hàng. Vui lòng kiểm tra kết nối và thử lại.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [user]);

  useEffect(() => {
    if (!initialHotelBookingId || orders.length === 0) return;
    const matchedOrder = orders.find((ord) =>
      ord.hotelBookings?.some((booking) => String(booking.id) === String(initialHotelBookingId))
    );
    if (matchedOrder) {
      setActiveSubTab('all');
      handleOpenDetail(matchedOrder, !isDesktop);
    }
  }, [initialHotelBookingId, orders, isDesktop]);

  // Filter orders according to active sub-tab
  const filteredOrders = orders.filter((ord) => matchesSubTab(ord, activeSubTab));

  useEffect(() => {
    if (!isDesktop) return;
    const nextOrder = filteredOrders.find((ord) => String(ord.id) === String(selectedOrder?.id))
      || filteredOrders[0]
      || null;
    if (String(nextOrder?.id || '') !== String(selectedOrder?.id || '')) {
      setSelectedOrder(nextOrder);
      setShowDetailsModal(false);
    }
  }, [filteredOrders, isDesktop, selectedOrder]);

  const handleCancelOrder = async () => {
    if (!showCancelModal) return;
    setCancelLoading(true);
    try {
      const sr = showCancelModal.serviceRequests?.[0];
      if (sr) {
        await api.post(`/me/service-requests/${sr.id}/cancel`);
      } else {
        await api.post(`/orders/${showCancelModal.id}/cancel`);
      }
      setShowCancelModal(null);
      setSelectedOrder(null);
      setShowDetailsModal(false);
      await fetchOrders();
    } catch (err) {
      alert(err.response?.data?.message || 'Hủy đơn hàng thất bại. Vui lòng liên hệ lễ tân.');
    } finally {
      setCancelLoading(false);
    }
  };

  const handleOpenDetail = async (ord, openModal = true) => {
    setSelectedOrder(ord);
    setShowDetailsModal(openModal);
    const sr = ord.serviceRequests?.[0];
    if (sr?.id && user) {
      try {
        const { data } = await api.get(`/me/service-requests/${sr.id}`);
        if (data?.data) {
          setSelectedOrder((prev) =>
            prev && prev.id === ord.id
              ? { ...prev, serviceRequests: [data.data] }
              : prev
          );
        }
      } catch {
        // fallback to already-loaded order details
      }
    }
  };

  const startOrderPayment = async (order, method = 'vietqr') => {
    setShowPaymentModal(order);
    setOrderPayLoading(true);
    setOrderPayError('');
    setOrderPayStatus('pending');
    try {
      const { data } = await api.post('/payments/create', {
        orderId: order.order_code,
        method,
      });
      const session = data?.data;
      setOrderPaySession(session);
      if ((method === 'momo' || method === 'zalopay') && session?.payUrl) {
        window.location.href = session.payUrl;
      }
    } catch (err) {
      setOrderPayError(err.response?.data?.message || 'Không thể khởi tạo thanh toán.');
    } finally {
      setOrderPayLoading(false);
    }
  };

  useEffect(() => {
    if (!showPaymentModal || !orderPaySession?.paymentId || orderPayStatus === 'success') {
      return undefined;
    }
    let cancelled = false;
    let timer = null;
    const poll = async () => {
      try {
        const { data } = await api.get(`/payments/${encodeURIComponent(orderPaySession.paymentId)}/status`);
        const st = String(data?.data?.status || '').toLowerCase();
        if (!cancelled && st) {
          setOrderPayStatus(st);
          if (st === 'success') {
            await fetchOrders();
            return;
          }
          if (st === 'failed' || st === 'expired') return;
        }
      } catch {
        // ignore poll error
      }
      if (!cancelled) timer = setTimeout(poll, 3000);
    };
    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [showPaymentModal, orderPaySession, orderPayStatus]);

  const handleCopy = (text) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="orders-tab-container">
      {isDesktop && <h1 className="orders-page-title">Đơn hàng của tôi</h1>}
      {/* Tab Navigation Header */}
      <div className="orders-subtabs-scroll" role="tablist" aria-label="Lọc đơn hàng">
        <div className="orders-subtabs">
          {STATUS_TABS.map((tab) => {
            const count = tab.id === 'all'
              ? orders.length
              : orders.filter((ord) => matchesSubTab(ord, tab.id)).length;

            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeSubTab === tab.id}
                className={`order-subtab-btn ${activeSubTab === tab.id ? 'active' : ''}`}
                onClick={() => setActiveSubTab(tab.id)}
              >
                <span>{tab.label}</span>
                {count > 0 && <span className="tab-count">{count}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="orders-content-area">
        {!loading && error && (
          <div className="data-load-error" role="alert">
            <AlertCircle size={20} aria-hidden="true" />
            <p>{error}{orders.length > 0 ? ' Đang hiển thị dữ liệu đã lưu cục bộ; hãy thử tải lại để đồng bộ.' : ''}</p>
            <button type="button" onClick={fetchOrders}>
              <RefreshCw size={15} aria-hidden="true" /> Thử lại
            </button>
          </div>
        )}
        {loading ? (
          <div className="orders-loading-state">
            <RefreshCw size={24} className="spin-icon" />
            <p>Đang tải danh sách đơn hàng hợp nhất...</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          error ? null : <div className="orders-empty-state">
            <ReceiptText size={48} />
            <h3>Chưa có đơn hàng nào</h3>
            <p>
              {activeSubTab === 'all' && 'Các đơn đặt phòng, tour và thuê xe của bạn sẽ hiển thị ở đây.'}
              {activeSubTab === 'pending' && 'Bạn không có đơn hàng nào đang chờ xử lý hoặc thanh toán.'}
              {activeSubTab === 'confirmed' && 'Bạn chưa có chuyến đi nào đã đặt xác nhận.'}
              {activeSubTab === 'staying' && 'Hiện tại bạn không có chuyến đi nào đang lưu trú.'}
              {activeSubTab === 'completed' && 'Chưa có lịch sử chuyến đi hoàn thành.'}
              {activeSubTab === 'cancelled' && 'Không có đơn hàng nào bị hủy.'}
            </p>
            <button type="button" className="btn-explore-sm" onClick={onExplore}>
              Khám phá khách sạn <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className={`orders-cards-list${isDesktop ? ' orders-layout' : ''}`}>
            <div className="orders-list">
              {filteredOrders.map((ord) => {
              const hasHotel = (ord.hotelBookings?.length || 0) > 0;
              const partnerRequests = ord.serviceRequests || [];
              const hasPartnerTour = partnerRequests.some((sr) => (sr.service?.service_type || ord.service_type) === 'tour');
              const hasPartnerCar = partnerRequests.some((sr) => (sr.service?.service_type || ord.service_type) === 'car');
              const hasTour = (ord.tourBookings?.length || 0) > 0 || hasPartnerTour;
              const hasCar = (ord.carRentals?.length || 0) > 0 || hasPartnerCar;
              const isPartnerOrder = partnerRequests.length > 0;
              const primarySr = partnerRequests[0];
              const statusTab = getOrderTab(ord);
              const statusPresentation = getOrderStatusPresentation(ord, statusTab);
              const orderCode = ord.order_code || `ORD-${ord.id}`;
              const orderTotal = isPartnerOrder
                ? Number(ord.final_amount ?? ord.total_amount ?? 0)
                : Number(ord.final_amount || ord.total_amount || 0);
              const canCancelSr = primarySr && ['requested', 'confirmed'].includes(String(primarySr.status).toLowerCase());

              return (
                <div
                  key={ord.id}
                  className={`unified-order-card${statusTab === 'cancelled' ? ' is-cancelled' : ''}`}
                >
                  {/* Card Header */}
                  <div className="order-card-header">
                    <div className="order-code-box">
                      <ReceiptText size={16} className="text-purple" />
                      <strong>{orderCode}</strong>
                    </div>

                    <div className="order-status-pill">
                      <span className={statusPresentation.cls}>{statusPresentation.label}</span>
                    </div>
                  </div>

                  {/* Multi-Service Badges */}
                  <div className="order-services-tags">
                    {hasHotel && (
                      <span className="srv-tag hotel">
                        <BedDouble size={12} /> Khách Sạn ({ord.hotelBookings.length})
                      </span>
                    )}
                    {hasTour && (
                      <span className="srv-tag tour">
                        <Compass size={12} /> Tour Du Lịch
                      </span>
                    )}
                    {hasCar && (
                      <span className="srv-tag car">
                        <Car size={12} /> Thuê Xe
                      </span>
                    )}
                  </div>

                  {/* Service Summaries */}
                  <div className="order-service-snippets">
                    {ord.hotelBookings?.map((b, idx) => (
                      <div key={idx} className="snippet-row">
                        <span className="snippet-icon">🏨</span>
                        <div className="snippet-text">
                          <strong>Phòng {b.room?.room_number || 'Khách sạn'}</strong>
                          <small>({formatDate(b.checkin_date)} → {formatDate(b.checkout_date)})</small>
                        </div>
                      </div>
                    ))}

                    {partnerRequests.map((sr) => (
                      <div key={`sr-${sr.id}`} className="snippet-row">
                        <span className="snippet-icon">{sr.service?.service_type === 'car' ? '🚗' : '🧭'}</span>
                        <div className="snippet-text">
                          <strong>{sr.service?.title || 'Dịch vụ đối tác'}</strong>
                          <small>
                            Đối tác: {sr.partner?.name || 'Đối tác LuxHome'} · Khởi hành/Nhận: {formatDateTime(sr.start_at)}
                            {sr.people_count ? ` · ${sr.people_count} khách` : ''}
                          </small>
                          {sr.staff_note && (
                            <small style={{ display: 'block', color: sr.status === 'rejected' ? '#DC2626' : '#475569' }}>
                              {sr.status === 'rejected' ? 'Lý do từ chối: ' : 'Ghi chú: '}
                              {sr.staff_note}
                            </small>
                          )}
                        </div>
                      </div>
                    ))}

                    {ord.tourBookings?.map((t, idx) => (
                      <div key={idx} className="snippet-row">
                        <span className="snippet-icon">🚌</span>
                        <div className="snippet-text">
                          <strong>{t.tour?.name || 'Tour Du Lịch'}</strong>
                          <small>({formatDate(t.tour_date)} • {t.number_of_people} khách)</small>
                        </div>
                      </div>
                    ))}

                    {ord.carRentals?.map((c, idx) => (
                      <div key={idx} className="snippet-row">
                        <span className="snippet-icon">🚗</span>
                        <div className="snippet-text">
                          <strong>{c.car?.name || 'Xe Du Lịch'}</strong>
                          <small>({c.rental_days} ngày • {c.driver_required ? 'Có tài xế' : 'Tự lái'})</small>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Card Footer */}
                  <div className="order-card-footer">
                    <div className="order-total-price">
                      <span>Tổng toàn bộ:</span>
                      <strong>
                        {isPartnerOrder && orderTotal === 0
                          ? 'Chưa có báo giá'
                          : `${orderTotal.toLocaleString('vi-VN')} đ`}
                      </strong>
                      {isPartnerOrder && <small>Thanh toán trực tiếp đối tác</small>}
                    </div>

                    <div className="card-actions-row">
                      {!isPartnerOrder && (ord.payment_status === 'UNPAID' || ord.payment_status === 'PENDING') && (
                        <button
                          type="button"
                          className="btn-card-pay"
                          onClick={(e) => {
                            e.stopPropagation();
                            startOrderPayment(ord, 'vietqr');
                          }}
                        >
                          <QrCode size={14} /> Thanh Toán
                        </button>
                      )}
                      {canCancelSr && (
                        <button
                          type="button"
                          className="btn-card-cancel"
                          onClick={() => setShowCancelModal(ord)}
                        >
                          <XCircle size={14} /> Hủy
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-card-detail"
                        onClick={() => handleOpenDetail(ord, !isDesktop)}
                        aria-label={`Xem chi tiết đơn hàng ${orderCode}`}
                      >
                        Chi Tiết <ChevronRight size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
              })}
            </div>
            {isDesktop && (
              <OrderDetailPanel
                order={selectedOrder || filteredOrders[0]}
                onOpenDetails={() => handleOpenDetail(selectedOrder || filteredOrders[0], true)}
              />
            )}
          </div>
        )}
      </div>

      {/* Order Detail Modal */}
      {selectedOrder && (!isDesktop || showDetailsModal) && (
        <AccessibleDialog
          className="order-detail-backdrop"
          ariaLabelledBy="order-detail-title"
          onClose={() => setShowDetailsModal(false)}
          onClick={(event) => event.target === event.currentTarget && setShowDetailsModal(false)}
        >
          <div className="order-detail-modal" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => setShowDetailsModal(false)}
              aria-label="Đóng chi tiết đơn hàng"
            >
              <X size={20} />
            </button>

            <div className="detail-modal-header">
              <span className="detail-pill">Đơn hàng hợp nhất</span>
              <h2 id="order-detail-title">{selectedOrder.order_code}</h2>
              <div className="detail-status-row">
                <span className={`detail-chip ${orderStatusChipClass(selectedOrder.order_status)}`}>
                  {labelFromMap(ORDER_STATUS_LABELS, selectedOrder.order_status, 'Đang cập nhật')}
                </span>
                <span className={`detail-chip ${paymentStatusChipClass(selectedOrder.payment_status)}`}>
                  {labelFromMap(PAYMENT_STATUS_LABELS, selectedOrder.payment_status, 'Đang cập nhật')}
                </span>
              </div>
            </div>

            <div className="detail-modal-body">
              {/* Customer Contact */}
              <div className="detail-section">
                <h4><User size={15} /> Thông tin khách hàng</h4>
                <div className="info-grid">
                  <div className="info-cell">
                    <span><User size={13} /> Họ và tên</span>
                    <strong>{selectedOrder.contact_name || '—'}</strong>
                  </div>
                  <div className="info-cell">
                    <span><Phone size={13} /> Số điện thoại</span>
                    <strong>{selectedOrder.contact_phone || '—'}</strong>
                  </div>
                  {selectedOrder.contact_email && (
                    <div className="info-cell info-cell-wide">
                      <span><Mail size={13} /> Email</span>
                      <strong>{selectedOrder.contact_email}</strong>
                    </div>
                  )}
                </div>
              </div>

              {/* 🏨 Hotel Section */}
              {selectedOrder.hotelBookings?.length > 0 && (
                <div className="detail-section service-block hotel-block">
                  <h4><BedDouble size={16} /> Khách Sạn & Khu Nghỉ Dưỡng</h4>
                  {selectedOrder.hotelBookings.map((b) => (
                    (() => {
                      const stay = getHotelStayPresentation(selectedOrder, b);
                      if (stay.stage === 'pending') return null;

                      const bookingCode = b.booking_code || selectedOrder.order_code || `ORD-${b.id}`;
                      const shortCode = b.short_code;
                      const paymentStatus = String(selectedOrder.payment_status || '').toUpperCase();
                      const paymentLabel = ['PAID', 'SUCCESS', 'COMPLETED'].includes(paymentStatus)
                        ? 'Đã thanh toán'
                        : ['UNPAID', 'PENDING'].includes(paymentStatus)
                          ? 'Chờ thanh toán'
                          : selectedOrder.payment_status || 'Đang cập nhật';
                      const roomNumber = b.room?.room_number;

                      return (
                        <div key={b.id} className="hotel-checkin-info">
                          <div className="hotel-checkin-code">
                            <span>Mã đơn</span>
                            <strong>{bookingCode}</strong>
                            <button
                              type="button"
                              onClick={() => handleCopy(bookingCode)}
                              aria-label={`Sao chép mã đơn ${bookingCode}`}
                            >
                              <Copy size={17} /> {copied ? 'Đã sao chép' : 'Sao chép'}
                            </button>
                          </div>
                          {shortCode && (
                            <div className="hotel-checkin-code">
                              <span>Short code</span>
                              <strong>{shortCode}</strong>
                              <button
                                type="button"
                                onClick={() => handleCopy(shortCode)}
                                aria-label={`Sao chép short code ${shortCode}`}
                              >
                                <Copy size={17} /> {copied ? 'Đã sao chép' : 'Sao chép'}
                              </button>
                            </div>
                          )}

                          <div className="hotel-checkin-grid">
                            <div><span>Tên khách</span><strong>{selectedOrder.contact_name || b.customer?.full_name || 'Khách lưu trú'}</strong></div>
                            <div><span>Loại phòng</span><strong>{b.room?.roomType?.name || 'Đang cập nhật'}</strong></div>
                            <div><span>Ngày nhận phòng</span><strong>{formatDate(b.checkin_date)} · 14:00</strong></div>
                            <div><span>Ngày trả phòng</span><strong>{formatDate(b.checkout_date)} · 12:00</strong></div>
                            <div><span>Tình trạng thanh toán</span><strong>{paymentLabel}</strong></div>
                            <div>
                              <span>Số phòng</span>
                              <strong>{stay.stage === 'checkedin' || stay.stage === 'checkedout'
                                ? (roomNumber || 'Đang cập nhật')
                                : 'Sẽ được gán khi nhận phòng'}</strong>
                            </div>
                          </div>

                          {stay.stage === 'confirmed' && (
                            <div className="hotel-checkin-notice">
                              <ShieldCheck size={18} />
                              <span>Đưa mã này hoặc SĐT đặt phòng cho lễ tân khi nhận phòng. Mang CCCD/Hộ chiếu bản gốc của tất cả khách đến quầy lúc 14:00.</span>
                            </div>
                          )}

                          {stay.stage === 'checkedin' && (
                            <div className="hotel-stay-actions">
                              <div><strong>Phòng {roomNumber || '—'}</strong><span>Wifi: {b.hotel?.wifi_password || 'Liên hệ quầy lễ tân'}</span></div>
                              <div><strong>Giờ trả phòng</strong><span>12:00 · {formatDate(b.checkout_date)}</span></div>
                              <p>Mang CCCD/Hộ chiếu bản gốc của tất cả khách nếu được yêu cầu.</p>
                            </div>
                          )}

                          {stay.stage === 'checkedout' && (
                            <div className="hotel-checkout-actions">
                              {b.invoice?.id ? (
                                <button type="button" className="btn-shortcut" onClick={() => alert(`Hóa đơn: #INV-${b.invoice.id}`)}>
                                  <ReceiptText size={16} /> Xem hóa đơn
                                </button>
                              ) : (
                                <span>Hóa đơn đã được gửi qua email</span>
                              )}
                              <button type="button" className="btn-shortcut" onClick={() => alert('Cảm ơn bạn! Tính năng đánh giá đang sẵn sàng.')}>
                                Đánh giá kỳ nghỉ
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()
                  ))}
                </div>
              )}

              {/* 🧭 Partner Service Requests Section */}
              {selectedOrder.serviceRequests?.length > 0 && (
                <div className="detail-section service-block tour-block">
                  <h4><Compass size={16} /> Yêu cầu tour / thuê xe</h4>
                  {selectedOrder.serviceRequests.map((sr) => (
                    <div key={sr.id} className="service-detail-item">
                      <div className="item-title-row">
                        <strong>{sr.service?.title || 'Dịch vụ đối tác'}</strong>
                        <span className="item-price">
                          Từ {Number(sr.service?.price_from || 0).toLocaleString('vi-VN')} đ/{sr.service?.price_unit || 'lượt'}
                        </span>
                      </div>
                      <div className="item-meta">
                        <div><span>Mã yêu cầu</span><strong>#SR-{sr.id}</strong></div>
                        <div><span>Trạng thái</span><strong>{SR_STATUS_META[sr.status]?.label || sr.status}</strong></div>
                        <div><span>Đối tác</span><strong>{sr.partner?.name || '—'}</strong></div>
                        <div><span>Bắt đầu</span><strong>{formatDateTime(sr.start_at)}</strong></div>
                        {sr.end_at && <div><span>Kết thúc</span><strong>{formatDateTime(sr.end_at)}</strong></div>}
                        {sr.people_count && <div><span>Số người</span><strong>{sr.people_count}</strong></div>}
                      </div>
                      {sr.pickup_location && (
                        <div className="item-loc">
                          <MapPin size={13} /> Địa điểm đón/nhận: {sr.pickup_location}
                        </div>
                      )}
                      {sr.customer_note && (
                        <div className="item-loc">Ghi chú của bạn: {sr.customer_note}</div>
                      )}
                      {sr.staff_note && (
                        <div className="item-loc" style={{ color: sr.status === 'rejected' ? '#DC2626' : '#0F766E' }}>
                          <strong>{sr.status === 'rejected' ? 'Lý do từ chối:' : 'Phản hồi lễ tân:'}</strong> {sr.staff_note}
                        </div>
                      )}
                      {sr.partner?.cancel_policy && (
                        <div className="item-loc" style={{ fontSize: 12, color: '#64748b' }}>
                          Chính sách hủy: {sr.partner.cancel_policy}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* 🚌 Tour Section */}
              {selectedOrder.tourBookings?.length > 0 && (
                <div className="detail-section service-block tour-block">
                  <h4><Compass size={16} /> Tour du lịch</h4>
                  {selectedOrder.tourBookings.map((t) => (
                    <div key={t.id} className="service-detail-item">
                      <div className="item-title-row">
                        <strong>{t.tour?.name || 'Tour du lịch'}</strong>
                        <span className="item-price">{Number(t.total_price).toLocaleString('vi-VN')} đ</span>
                      </div>
                      <div className="item-meta">
                        <div><span>Ngày khởi hành</span><strong>{formatDate(t.tour_date)}</strong></div>
                        <div><span>Số lượng</span><strong>{t.number_of_people} người</strong></div>
                      </div>
                      {t.pickup_location && (
                        <div className="item-loc">
                          <MapPin size={13} /> Điểm đón: {t.pickup_location}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* 🚗 Car Section */}
              {selectedOrder.carRentals?.length > 0 && (
                <div className="detail-section service-block car-block">
                  <h4><Car size={16} /> Thuê xe du lịch</h4>
                  {selectedOrder.carRentals.map((c) => (
                    <div key={c.id} className="service-detail-item">
                      <div className="item-title-row">
                        <strong>{c.car?.name || 'Xe du lịch'}</strong>
                        <span className="item-price">{Number(c.total_price).toLocaleString('vi-VN')} đ</span>
                      </div>
                      <div className="item-meta">
                        <div><span>Thời gian thuê</span><strong>{c.rental_days} ngày</strong></div>
                        <div><span>Dịch vụ</span><strong>{c.driver_required ? 'Có tài xế' : 'Tự lái'}</strong></div>
                      </div>
                      <div className="item-loc">
                        <MapPin size={13} /> Nhận/Trả: {c.pickup_location || 'Sân bay / Khách sạn'}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Pricing breakdown */}
              <div className="detail-section pricing-section">
                <h4>{selectedOrder.serviceRequests?.length > 0 ? 'Thông tin thanh toán' : 'Tổng tiền đơn hàng'}</h4>
                {selectedOrder.serviceRequests?.length > 0 ? (
                  <div className="pricing-rows">
                    <div className="p-row grand-total">
                      <span>Hình thức thanh toán:</span>
                      <strong>Trả trực tiếp cho đối tác</strong>
                    </div>
                  </div>
                ) : (
                  <div className="pricing-rows">
                    <div className="p-row">
                      <span>Tổng phụ:</span>
                      <span>{Number(selectedOrder.total_amount).toLocaleString('vi-VN')} đ</span>
                    </div>
                    {Number(selectedOrder.discount_amount) > 0 && (
                      <div className="p-row discount">
                        <span>Giảm giá:</span>
                        <span>-{Number(selectedOrder.discount_amount).toLocaleString('vi-VN')} đ</span>
                      </div>
                    )}
                    <div className="p-row grand-total">
                      <span>Tổng thanh toán:</span>
                      <strong>{Number(selectedOrder.final_amount || selectedOrder.total_amount).toLocaleString('vi-VN')} đ</strong>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="detail-modal-footer">
              {(selectedOrder.serviceRequests?.length > 0
                ? ['requested', 'confirmed'].includes(selectedOrder.serviceRequests[0].status)
                : selectedOrder.order_status !== 'CANCELLED') && (
                <button
                  type="button"
                  className="btn-cancel-order"
                  onClick={() => setShowCancelModal(selectedOrder)}
                >
                  <XCircle size={16} /> {selectedOrder.serviceRequests?.length > 0 ? 'Hủy Yêu Cầu' : 'Hủy Đơn Hàng'}
                </button>
              )}

              {!(selectedOrder.serviceRequests?.length > 0) &&
                (selectedOrder.payment_status === 'UNPAID' || selectedOrder.payment_status === 'PENDING') && (
                <button
                  type="button"
                  className="btn-pay-now"
                  onClick={() => startOrderPayment(selectedOrder, 'vietqr')}
                >
                  <QrCode size={16} /> Thanh Toán Đơn Hàng
                </button>
              )}
            </div>
          </div>
        </AccessibleDialog>
      )}

      {/* Payment QR / Wallet Modal */}
      {showPaymentModal && (
        <AccessibleDialog
          className="order-detail-backdrop"
          ariaLabelledBy="order-payment-title"
          onClose={() => { setShowPaymentModal(null); setOrderPaySession(null); setOrderPayError(''); }}
          onClick={(event) => event.target === event.currentTarget && (setShowPaymentModal(null), setOrderPaySession(null), setOrderPayError(''))}
        >
          <div className="qr-pay-modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="modal-close-btn" onClick={() => { setShowPaymentModal(null); setOrderPaySession(null); setOrderPayError(''); }} aria-label="Đóng thanh toán đơn hàng">
              <X size={20} />
            </button>

            <div className="qr-pay-header">
              <QrCode size={24} className="text-purple" />
              <h3 id="order-payment-title">Thanh Toán Đơn Hàng</h3>
              <p>Mã đơn: <strong>{showPaymentModal.order_code}</strong></p>
            </div>

            <div className="qr-pay-body">
              {orderPayError && (
                <div className="data-load-error" role="alert" style={{ marginBottom: 12 }}>
                  <AlertCircle size={16} /> <span>{orderPayError}</span>
                </div>
              )}

              {orderPayLoading ? (
                <div className="orders-loading-state">
                  <RefreshCw size={22} className="spin-icon" />
                  <p>Đang tạo phiên thanh toán...</p>
                </div>
              ) : (
                <>
                  <div className="vietqr-wrap">
                    <img
                      src={orderPaySession?.qrImageUrl || PAYMENT_QR_IMAGE_URL}
                      alt="Mã QR thanh toán của khách sạn"
                      className="qr-img"
                    />
                  </div>

                  <div className="bank-card-info">
                    <div><span>Ngân hàng:</span> <strong>{orderPaySession?.bankName || 'MB Bank / Viettel Money'}</strong></div>
                    <div><span>Số tài khoản:</span> <strong>{orderPaySession?.bankAccount || '9704229200638433044'}</strong></div>
                    <div><span>Số tiền:</span> <strong className="text-price">{Number(showPaymentModal.final_amount).toLocaleString('vi-VN')} đ</strong></div>
                    <div>
                      <span>Nội dung:</span>
                      <button
                        type="button"
                        className="copyable-pill"
                        onClick={() => handleCopy(orderPaySession?.transferContent || showPaymentModal.order_code)}
                        aria-label={`Sao chép nội dung chuyển khoản ${orderPaySession?.transferContent || showPaymentModal.order_code}`}
                      >
                        {orderPaySession?.transferContent || showPaymentModal.order_code} <Copy size={12} />
                      </button>
                    </div>
                  </div>
                  {copied && <p className="copy-tag">Đã sao chép nội dung chuyển khoản!</p>}
                  <p style={{ fontSize: 12, color: orderPayStatus === 'success' ? '#16A34A' : '#B45309', marginTop: 8, textAlign: 'center' }}>
                    {orderPayStatus === 'success'
                      ? '✓ Thanh toán đã được khách sạn xác nhận!'
                      : '⏳ Chờ khách sạn xác nhận chuyển khoản (tự động cập nhật)...'}
                  </p>
                </>
              )}
            </div>

            <div className="qr-pay-footer" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-confirm-paid"
                style={{ flex: 1, background: '#A50064' }}
                disabled={orderPayLoading}
                onClick={() => startOrderPayment(showPaymentModal, 'momo')}
              >
                <CreditCard size={14} /> MoMo
              </button>
              <button
                type="button"
                className="btn-confirm-paid"
                style={{ flex: 1, background: '#0068FF' }}
                disabled={orderPayLoading}
                onClick={() => startOrderPayment(showPaymentModal, 'zalopay')}
              >
                <CreditCard size={14} /> ZaloPay
              </button>
            </div>
          </div>
        </AccessibleDialog>
      )}

      {/* Cancel Confirmation Modal */}
      {showCancelModal && (
        <AccessibleDialog
          className="order-detail-backdrop"
          ariaLabelledBy="order-cancel-title"
          onClose={() => !cancelLoading && setShowCancelModal(null)}
          onClick={(event) => event.target === event.currentTarget && !cancelLoading && setShowCancelModal(null)}
        >
          <div className="cancel-confirm-modal" onClick={(e) => e.stopPropagation()}>
            <ShieldAlert size={36} color="#DC2626" />
            <h3 id="order-cancel-title">Xác Nhận Hủy Đơn Hàng?</h3>
            <p>
              Đơn hàng <strong>{showCancelModal.order_code}</strong> sẽ được hủy theo chính sách hoàn tiền tương ứng cho từng dịch vụ (Khách sạn, Tour, Thuê xe).
            </p>

            <div className="cancel-actions">
              <button
                type="button"
                className="btn-back"
                onClick={() => setShowCancelModal(null)}
                disabled={cancelLoading}
              >
                Không, Giữ Lại
              </button>
              <button
                type="button"
                className="btn-do-cancel"
                onClick={handleCancelOrder}
                disabled={cancelLoading}
              >
                {cancelLoading ? 'Đang Hủy...' : 'Xác Nhận Hủy Đơn'}
              </button>
            </div>
          </div>
        </AccessibleDialog>
      )}
    </div>
  );
}
