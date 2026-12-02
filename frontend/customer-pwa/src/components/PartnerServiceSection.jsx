import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Car as CarIcon,
  CheckCircle2,
  Compass,
  Mail,
  MapPin,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import api from '../api';
import AccessibleDialog from './AccessibleDialog.jsx';

const CITIES = [
  { id: 'all', name: 'Tất cả', emoji: '✨' },
  { id: 'Đà Nẵng', name: 'Đà Nẵng', emoji: '🌉' },
  { id: 'Phú Quốc', name: 'Phú Quốc', emoji: '🏝️' },
  { id: 'Nha Trang', name: 'Nha Trang', emoji: '🌊' },
  { id: 'Hà Nội', name: 'Hà Nội', emoji: '🏛️' },
  { id: 'TP.HCM', name: 'TP.HCM', emoji: '🌆' },
];

const getDefaultFutureInput = (daysAhead = 1, hour = 9) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hour, 0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const THEME_CONFIG = {
  tour: {
    themeClass: 'tour-theme',
    badgeIcon: Sparkles,
    badgeLabel: 'Đối Tác Lữ Hành Uy Tín',
    heroTitle: 'Tour Du Lịch & Trải Nghiệm Bản Địa',
    heroSubtitle: 'Gửi yêu cầu đặt tour — lễ tân LuxHome liên hệ đối tác xác nhận lịch trống & giá tốt nhất',
    searchPlaceholder: 'Tìm tour: Bà Nà Hills, Hội An, 4 đảo Phú Quốc...',
    sectionTitle: 'Tour Đối Tác Nổi Bật',
    sectionSubtitle: 'Thanh toán trực tiếp cho đối tác · Hủy linh hoạt theo chính sách',
    countSuffix: 'Tour',
    emptyIcon: Compass,
    emptyText: 'Chưa có tour phù hợp tại điểm đến này.',
    ctaLabel: 'Chi tiết & Yêu cầu',
    accentClass: 'primary',
    modalIcon: Compass,
  },
  car: {
    themeClass: 'car-theme',
    badgeIcon: CarIcon,
    badgeLabel: 'Đối Tác Thuê Xe Uy Tín',
    heroTitle: 'Thuê Xe Du Lịch & Đưa Đón Sân Bay',
    heroSubtitle: 'Gửi yêu cầu thuê xe — lễ tân xác nhận xe trống với đối tác; bàn giao & kiểm tra CCCD/GPLX trực tiếp',
    searchPlaceholder: 'Tìm xe: Accent, Fortuner, VF8, đưa đón sân bay...',
    sectionTitle: 'Dịch Vụ Xe Đối Tác',
    sectionSubtitle: 'Thanh toán trực tiếp cho đối tác · Không cần đặt cọc online',
    countSuffix: 'Xe',
    emptyIcon: CarIcon,
    emptyText: 'Chưa có dịch vụ xe phù hợp tại điểm đến này.',
    ctaLabel: 'Chi tiết & Yêu cầu',
    accentClass: 'car-accent',
    modalIcon: CarIcon,
  },
};

export default function PartnerServiceSection({
  serviceType = 'tour',
  user = null,
  topHeader = null,
  onRequestOtpLogin,
  onViewOrders,
}) {
  const cfg = THEME_CONFIG[serviceType] || THEME_CONFIG.tour;
  const BadgeIcon = cfg.badgeIcon;
  const EmptyIcon = cfg.emptyIcon;
  const ModalIcon = cfg.modalIcon;

  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectedCity, setSelectedCity] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedService, setSelectedService] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // React state only (never store sensitive form inputs in localStorage)
  const [startAt, setStartAt] = useState(() => getDefaultFutureInput(1, 8));
  const [endAt, setEndAt] = useState(() => getDefaultFutureInput(2, 18));
  const [peopleCount, setPeopleCount] = useState(2);
  const [pickupLocation, setPickupLocation] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [contactFullName, setContactFullName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedResult, setSubmittedResult] = useState(null);

  const fetchServices = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const params = { type: serviceType };
      if (selectedCity !== 'all') params.city = selectedCity;
      if (searchQuery.trim()) params.search = searchQuery.trim();
      const res = await api.get('/services', { params });
      if (!Array.isArray(res.data?.data)) {
        throw new Error('Dữ liệu dịch vụ trả về không hợp lệ.');
      }
      setServices(res.data.data);
    } catch (err) {
      setServices([]);
      setLoadError(err.response?.data?.message || 'Không thể tải danh sách dịch vụ. Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchServices();
  }, [selectedCity, serviceType]);

  const handleOpenDetail = async (svc) => {
    setSelectedService(svc);
    setSubmittedResult(null);
    setSubmitError('');
    setStartAt(getDefaultFutureInput(1, 8));
    setEndAt(getDefaultFutureInput(2, 18));
    setPeopleCount(2);
    setPickupLocation(serviceType === 'car' ? `Sảnh khách sạn LuxHome / Sân bay ${svc.city_name || ''}`.trim() : '');
    setCustomerNote('');
    setContactFullName(user?.full_name || '');
    setContactPhone(user?.phone || '');
    setContactEmail(user?.email || '');
    setDetailLoading(true);
    try {
      const res = await api.get(`/services/${svc.id}`, { params: { type: serviceType } });
      if (res.data?.data) setSelectedService(res.data.data);
    } catch {
      // keep list item details if detail fetch fails
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (!selectedService || submitting) return;
    setSubmitError('');

    const startDateObj = new Date(startAt);
    if (Number.isNaN(startDateObj.getTime()) || startDateObj.getTime() <= Date.now()) {
      setSubmitError('Thời gian bắt đầu phải ở trong tương lai.');
      return;
    }

    if (serviceType === 'car') {
      const endDateObj = new Date(endAt);
      if (Number.isNaN(endDateObj.getTime()) || endDateObj.getTime() <= startDateObj.getTime()) {
        setSubmitError('Thời điểm trả xe phải sau thời điểm nhận xe.');
        return;
      }
      if (!pickupLocation.trim()) {
        setSubmitError('Vui lòng nhập địa điểm nhận xe.');
        return;
      }
    }

    if (!user && (!contactFullName.trim() || !contactPhone.trim() || !contactEmail.trim())) {
      setSubmitError('Vui lòng điền đầy đủ họ tên, số điện thoại và email liên hệ.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        service_id: selectedService.id,
        start_at: startDateObj.toISOString(),
        ...(serviceType === 'car' ? { end_at: new Date(endAt).toISOString() } : {}),
        ...(serviceType === 'tour' ? { people_count: Number(peopleCount) } : {}),
        pickup_location: pickupLocation.trim() || undefined,
        customer_note: customerNote.trim() || undefined,
        ...(!user || !user.phone
          ? {
              contact: {
                full_name: (contactFullName || user?.full_name || '').trim(),
                phone: (contactPhone || user?.phone || '').trim(),
                email: (contactEmail || user?.email || '').trim(),
              },
            }
          : {}),
      };

      const { data } = await api.post('/service-requests', payload);
      setSubmittedResult({
        id: data?.id || data?.data?.id,
        orderCode: data?.data?.order_code,
        email: (contactEmail || user?.email || '').trim(),
        serviceTitle: selectedService.title,
        partnerName: selectedService.partner?.name || '',
      });
    } catch (err) {
      setSubmitError(
        err.response?.data?.message || 'Không thể gửi yêu cầu lúc này. Vui lòng kiểm tra thông tin và thử lại.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={serviceType === 'car' ? 'car-section-container' : 'tour-section-container'}>
      <div className={`pwa-top-area ${cfg.themeClass}`}>
        {topHeader}
        <div className={`travel-hero-banner ${cfg.themeClass}`}>
          <div className="travel-hero-content">
            <span className="hero-pill-badge">
              <BadgeIcon size={13} /> {cfg.badgeLabel}
            </span>
            <h2>{cfg.heroTitle}</h2>
            <p>{cfg.heroSubtitle}</p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              fetchServices();
            }}
            className="travel-search-bar"
          >
            <div className="search-input-wrap">
              <Search size={17} className="search-icon" aria-hidden="true" />
              <input
                type="text"
                placeholder={cfg.searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Tìm kiếm dịch vụ đối tác"
              />
            </div>
            <button type="submit" className="travel-search-btn">Tìm</button>
          </form>

          <div className="destination-pills-row" role="group" aria-label="Lọc theo điểm đến">
            {CITIES.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`dest-pill ${selectedCity === c.id ? 'active' : ''}`}
                onClick={() => setSelectedCity(c.id)}
                aria-pressed={selectedCity === c.id}
              >
                <span aria-hidden="true">{c.emoji}</span>
                <span>{c.name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="section-content-wrap">
        <div className="section-title-bar">
          <div>
            <h3 className="section-title">{cfg.sectionTitle}</h3>
            <p className="section-subtitle">{cfg.sectionSubtitle}</p>
          </div>
          {services.length > 0 && <span className="count-badge">{services.length} {cfg.countSuffix}</span>}
        </div>

        {loading ? (
          <div className="travel-loading-box">
            <div className="spinner" />
            <p>Đang tải danh sách dịch vụ đối tác...</p>
          </div>
        ) : loadError ? (
          <div className="data-load-error" role="alert">
            <AlertCircle size={20} aria-hidden="true" />
            <p>{loadError}</p>
            <button type="button" onClick={fetchServices}>
              <RefreshCw size={14} aria-hidden="true" /> Thử lại
            </button>
          </div>
        ) : services.length === 0 ? (
          <div className="travel-empty-box">
            <EmptyIcon size={36} strokeWidth={1.5} />
            <p>{cfg.emptyText}</p>
            <button
              type="button"
              className="btn-retry-soft"
              onClick={() => {
                setSelectedCity('all');
                setSearchQuery('');
              }}
            >
              Xem tất cả
            </button>
          </div>
        ) : (
          <div className="travel-card-grid">
            {services.map((svc) => (
              <article key={svc.id} className={`travel-card ${serviceType === 'car' ? 'car-card' : 'tour-card'}`}>
                <div className={`travel-card-media ${serviceType === 'car' ? 'car-media' : ''}`}>
                  <img
                    src={svc.image_url || 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=800'}
                    alt={svc.title}
                    loading="lazy"
                  />
                  {svc.city_name && (
                    <span className="dest-tag">
                      <MapPin size={11} /> {svc.city_name}
                    </span>
                  )}
                </div>

                <div className="travel-card-body">
                  <div className="travel-card-meta">
                    <span className="meta-item">
                      Đối tác: <strong>{svc.partner?.name || 'Đối tác LuxHome'}</strong>
                    </span>
                  </div>

                  <h4 className="travel-card-title">{svc.title}</h4>
                  <p className="travel-card-desc">{svc.description}</p>

                  <div className="travel-card-perk">
                    <ShieldCheck size={13} className="perk-icon" />
                    <span>
                      Dịch vụ do {svc.partner?.name || 'đối tác'} cung cấp. Giá và lịch trống do đối tác xác nhận.
                    </span>
                  </div>

                  <div className="travel-card-footer">
                    <div className="price-box">
                      <span className="price-label">Giá tham khảo</span>
                      <div className="price-val">
                        <strong>Từ {Number(svc.price_from || 0).toLocaleString('vi-VN')}</strong>
                        <span className="unit">đ/{svc.price_unit || 'lượt'}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`card-action-btn ${cfg.accentClass}`}
                      onClick={() => handleOpenDetail(svc)}
                    >
                      {cfg.ctaLabel}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {selectedService && (
        <AccessibleDialog
          className="travel-modal-backdrop"
          ariaLabelledBy="partner-service-detail-title"
          onClose={() => setSelectedService(null)}
          onClick={(e) => e.target === e.currentTarget && setSelectedService(null)}
        >
          <div className="travel-modal-card" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="modal-close-icon-btn"
              onClick={() => setSelectedService(null)}
              aria-label="Đóng chi tiết dịch vụ"
            >
              <X size={18} />
            </button>

            <div className="modal-hero-banner">
              <img
                src={selectedService.image_url || 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=800'}
                alt={selectedService.title}
              />
              <div className="modal-hero-overlay">
                {selectedService.city_name && (
                  <span className="modal-city-tag">
                    <MapPin size={11} /> {selectedService.city_name}
                  </span>
                )}
                <h3 id="partner-service-detail-title">{selectedService.title}</h3>
                <div className="hero-meta-row">
                  <span>Đối tác: {selectedService.partner?.name || 'Đối tác LuxHome'}</span>
                  <span>
                    Từ {Number(selectedService.price_from || 0).toLocaleString('vi-VN')} đ/
                    {selectedService.price_unit || 'lượt'}
                  </span>
                </div>
              </div>
            </div>

            {submittedResult ? (
              <div className="modal-body-scroll" style={{ textAlign: 'center', padding: '28px 22px' }}>
                <CheckCircle2 size={54} color="#16A34A" style={{ margin: '0 auto 12px' }} />
                <h3 style={{ fontSize: 19, fontWeight: 700, marginBottom: 8 }}>
                  Đã gửi yêu cầu, chúng tôi sẽ phản hồi sớm
                </h3>
                <p style={{ color: 'var(--text-muted)', fontSize: 14, marginBottom: 16 }}>
                  Mã yêu cầu <strong>#SR-{submittedResult.id}</strong> ({submittedResult.orderCode}) đã được chuyển tới lễ tân để xác nhận với đối tác <strong>{submittedResult.partnerName}</strong>.
                </p>

                <div className="policy-notice-box" style={{ textAlign: 'left', marginBottom: 18 }}>
                  <ShieldCheck size={16} />
                  <span>
                    Thông báo xác nhận đã được gửi tới <strong>{submittedResult.email}</strong>. Quý khách thanh toán trực tiếp cho đối tác khi sử dụng dịch vụ.
                  </span>
                </div>

                {!user ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <button
                      type="button"
                      className="btn-book-now tour-accent"
                      style={{ width: '100%', justifyContent: 'center' }}
                      onClick={() => {
                        const targetEmail = submittedResult.email;
                        setSelectedService(null);
                        if (onRequestOtpLogin) onRequestOtpLogin(targetEmail);
                      }}
                    >
                      <Mail size={16} /> Đăng nhập OTP email để theo dõi đơn
                    </button>
                    <button
                      type="button"
                      className="btn-add-trip"
                      style={{ width: '100%', justifyContent: 'center' }}
                      onClick={() => setSelectedService(null)}
                    >
                      Đóng
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button
                      type="button"
                      className="btn-add-trip"
                      style={{ flex: 1, justifyContent: 'center' }}
                      onClick={() => setSelectedService(null)}
                    >
                      Đóng
                    </button>
                    <button
                      type="button"
                      className="btn-book-now tour-accent"
                      style={{ flex: 1, justifyContent: 'center' }}
                      onClick={() => {
                        setSelectedService(null);
                        if (onViewOrders) onViewOrders();
                      }}
                    >
                      Xem trong Đơn hàng
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleSubmitRequest} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
                <div className="modal-body-scroll">
                  {detailLoading && (
                    <div className="detail-loading-row">
                      <div className="spinner-sm" />
                      <span>Đang tải thông tin đối tác...</span>
                    </div>
                  )}

                  <div className="modal-content-section">
                    <h4>
                      <ModalIcon size={15} className="section-icon-teal" /> Thông Tin Dịch Vụ
                    </h4>
                    <p className="modal-text-lead">{selectedService.description}</p>
                    <div className="policy-notice-box" style={{ marginTop: 10 }}>
                      <ShieldCheck size={14} />
                      <span>
                        Dịch vụ do <strong>{selectedService.partner?.name}</strong> cung cấp. Giá và lịch trống do đối tác xác nhận qua lễ tân LuxHome; quý khách trả trực tiếp cho đối tác.
                      </span>
                    </div>
                  </div>

                  <div className="booking-config-panel">
                    <h4>
                      <Calendar size={14} /> Thông Tin Yêu Cầu {serviceType === 'car' ? 'Thuê Xe' : 'Đặt Tour'}
                    </h4>

                    {submitError && (
                      <div className="data-load-error" role="alert" style={{ marginBottom: 12 }}>
                        <AlertCircle size={16} />
                        <p>{submitError}</p>
                      </div>
                    )}

                    <div className="config-row-grid">
                      <div className="config-field">
                        <label htmlFor="sr-start-at">
                          {serviceType === 'car' ? 'Thời điểm nhận xe *' : 'Ngày & giờ khởi hành *'}
                        </label>
                        <input
                          id="sr-start-at"
                          type="datetime-local"
                          className="form-control-styled"
                          value={startAt}
                          onChange={(e) => setStartAt(e.target.value)}
                          required
                        />
                      </div>

                      {serviceType === 'car' ? (
                        <div className="config-field">
                          <label htmlFor="sr-end-at">Thời điểm trả xe *</label>
                          <input
                            id="sr-end-at"
                            type="datetime-local"
                            className="form-control-styled"
                            value={endAt}
                            onChange={(e) => setEndAt(e.target.value)}
                            required
                          />
                        </div>
                      ) : (
                        <div className="config-field">
                          <label>Số người tham gia *</label>
                          <div className="counter-btn-group">
                            <button
                              type="button"
                              className="counter-btn"
                              onClick={() => setPeopleCount(Math.max(1, peopleCount - 1))}
                              aria-label="Giảm số người"
                            >
                              −
                            </button>
                            <span className="counter-val">{peopleCount}</span>
                            <button
                              type="button"
                              className="counter-btn"
                              onClick={() => setPeopleCount(Math.min(50, peopleCount + 1))}
                              aria-label="Tăng số người"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="config-field" style={{ marginTop: 12 }}>
                      <label htmlFor="sr-pickup-location">
                        {serviceType === 'car' ? 'Địa điểm nhận xe *' : 'Địa điểm đón (tùy chọn)'}
                      </label>
                      <input
                        id="sr-pickup-location"
                        type="text"
                        className="form-control-styled"
                        placeholder={
                          serviceType === 'car'
                            ? 'VD: Sảnh khách sạn LuxHome hoặc Sân bay Đà Nẵng'
                            : 'VD: Sảnh khách sạn LuxHome'
                        }
                        value={pickupLocation}
                        onChange={(e) => setPickupLocation(e.target.value)}
                        required={serviceType === 'car'}
                      />
                    </div>

                    <div className="config-field" style={{ marginTop: 12 }}>
                      <label htmlFor="sr-customer-note">Ghi chú cho đối tác / lễ tân</label>
                      <textarea
                        id="sr-customer-note"
                        className="form-control-styled"
                        rows={2}
                        maxLength={1000}
                        placeholder={
                          serviceType === 'car'
                            ? 'VD: Cần ghế trẻ em, tự lái hay có tài xế...'
                            : 'VD: Có trẻ em đi cùng, yêu cầu ăn chay...'
                        }
                        value={customerNote}
                        onChange={(e) => setCustomerNote(e.target.value)}
                      />
                    </div>

                    {(!user || !user.phone) && (
                      <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px dashed #cbd5e1' }}>
                        <h4 style={{ marginBottom: 10 }}>
                          <Users size={14} /> Thông Tin Liên Hệ
                        </h4>
                        <div className="config-row-grid">
                          <div className="config-field">
                            <label htmlFor="sr-contact-name">Họ và tên *</label>
                            <input
                              id="sr-contact-name"
                              type="text"
                              className="form-control-styled"
                              placeholder="Nguyễn Văn A"
                              value={contactFullName}
                              onChange={(e) => setContactFullName(e.target.value)}
                              required
                            />
                          </div>
                          <div className="config-field">
                            <label htmlFor="sr-contact-phone">Số điện thoại *</label>
                            <input
                              id="sr-contact-phone"
                              type="tel"
                              className="form-control-styled"
                              placeholder="0901234567"
                              value={contactPhone}
                              onChange={(e) => setContactPhone(e.target.value)}
                              required
                            />
                          </div>
                        </div>
                        <div className="config-field" style={{ marginTop: 10 }}>
                          <label htmlFor="sr-contact-email">Email nhận thông báo &amp; mã OTP *</label>
                          <input
                            id="sr-contact-email"
                            type="email"
                            className="form-control-styled"
                            placeholder="khach@example.com"
                            value={contactEmail}
                            onChange={(e) => setContactEmail(e.target.value)}
                            required
                            disabled={Boolean(user?.email)}
                          />
                        </div>
                      </div>
                    )}

                    <div className="policy-notice-box" style={{ marginTop: 12 }}>
                      <ShieldCheck size={14} />
                      <span>
                        <strong>Chính sách hủy của đối tác:</strong>{' '}
                        {selectedService.partner?.cancel_policy || 'Theo quy định của đối tác cung cấp dịch vụ.'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="travel-modal-footer">
                  <div className="modal-total-box">
                    <span className="total-label">Giá tham khảo từ</span>
                    <span className="total-value">
                      {Number(selectedService.price_from || 0).toLocaleString('vi-VN')} đ/
                      {selectedService.price_unit || 'lượt'}
                    </span>
                  </div>
                  <div className="modal-actions-group">
                    <button
                      type="submit"
                      className={`btn-book-now ${cfg.accentClass}`}
                      disabled={submitting}
                    >
                      <Send size={15} /> {submitting ? 'Đang gửi...' : 'Gửi yêu cầu xác nhận'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </AccessibleDialog>
      )}
    </div>
  );
}
