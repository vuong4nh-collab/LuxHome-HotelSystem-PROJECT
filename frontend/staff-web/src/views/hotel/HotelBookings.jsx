import React, { useState, useEffect, useCallback } from 'react';
import { fetchBookings, confirmBookingApi, cancelBookingApi } from '../../services/bookingService';

const PAGE_SIZE = 10;

const STATUS_LABEL = {
  Pending: 'Chờ xác nhận',
  Confirmed: 'Đã xác nhận',
  CheckedIn: 'Đang ở',
  CheckedOut: 'Đã trả phòng',
  Cancelled: 'Đã huỷ',
  NoShow: 'Không đến',
};

const STATUS_CLASS = {
  Pending: 'pending',
  Confirmed: 'confirmed',
  CheckedIn: 'checkedin',
  CheckedOut: 'checkedout',
  Cancelled: 'cancelled',
  NoShow: 'noshow',
};

const formatCurrency = (value) => new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
}).format(Number(value) || 0);

const formatDate = (value) => {
  if (!value) return '—';
  const dateValue = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return String(value);
  const [year, month, day] = dateValue.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('vi-VN');
};

export default function HotelBookings({ onOpenNewBooking, onOpenInvoice }) {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDateInput, setFromDateInput] = useState('');
  const [toDateInput, setToDateInput] = useState('');
  const [dateRange, setDateRange] = useState({ from: '', to: '' });
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [actionLoading, setActionLoading] = useState(null);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { page, limit: PAGE_SIZE };
      if (statusFilter) params.status = statusFilter;
      if (searchQuery) params.q = searchQuery;
      if (dateRange.from) params.from = dateRange.from;
      if (dateRange.to) params.to = dateRange.to;
      const response = await fetchBookings(params);
      const results = Array.isArray(response.data) ? response.data : [];
      const nextTotalPages = Number(response.totalPages) || 0;

      setBookings(results);
      setTotal(Number(response.total) || 0);
      setTotalPages(Math.max(1, nextTotalPages));
      if (nextTotalPages > 0 && page > nextTotalPages) setPage(nextTotalPages);
    } catch (loadError) {
      setError(loadError.response?.data?.message || 'Không thể tải danh sách đặt phòng.');
    } finally {
      setLoading(false);
    }
  }, [dateRange, page, searchQuery, statusFilter]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  const applyFilters = (event) => {
    event.preventDefault();
    if (fromDateInput && toDateInput && fromDateInput > toDateInput) {
      setError('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
      return;
    }
    setError('');
    setSearchQuery(searchInput.trim());
    setDateRange({ from: fromDateInput, to: toDateInput });
    setPage(1);
  };

  const clearFilters = () => {
    setSearchInput('');
    setSearchQuery('');
    setFromDateInput('');
    setToDateInput('');
    setDateRange({ from: '', to: '' });
    setStatusFilter('');
    setPage(1);
    setError('');
  };

  const handleConfirm = async (booking) => {
    if (!window.confirm(`Xác nhận đặt phòng ${booking.booking_code || booking.id}?`)) return;
    setActionLoading(booking.id);
    try {
      await confirmBookingApi(booking.id);
      await loadBookings();
    } catch (actionError) {
      window.alert(actionError.response?.data?.message || 'Không thể xác nhận đặt phòng.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleCancel = async (booking) => {
    if (Number(booking.paid_amount || 0) > 0) {
      window.alert('Đặt phòng đã nhận thanh toán. Hệ thống chưa xử lý hoàn tiền nên không thể hủy tại đây.');
      return;
    }
    if (!window.confirm(`Bạn có chắc muốn hủy đặt phòng ${booking.booking_code || booking.id}?`)) return;
    const reason = window.prompt('Lý do hủy (không bắt buộc):');
    if (reason === null) return;

    setActionLoading(booking.id);
    try {
      await cancelBookingApi(booking.id, reason);
      await loadBookings();
    } catch (actionError) {
      window.alert(actionError.response?.data?.message || 'Không thể hủy đặt phòng.');
    } finally {
      setActionLoading(null);
    }
  };

  const getCustomerName = (booking) =>
    booking.booker_name || booking.guest_name || booking.customer?.full_name || '—';
  const getPhone = (booking) =>
    booking.booker_phone || booking.guest_phone || booking.phone || booking.customer?.phone || '—';
  const getRoomNumber = (booking) =>
    booking.room?.room_number || booking.roomNumber || '—';
  const getCheckIn = (booking) =>
    formatDate(booking.checkin_date || booking.checkIn);
  const getCheckOut = (booking) =>
    formatDate(booking.checkout_date || booking.checkOut);
  const getTotal = (booking) =>
    formatCurrency(booking.room_price_total ?? booking.totalPrice);
  const getPaymentStatus = (booking) => {
    const totalAmount = Number(booking.room_price_total ?? booking.totalPrice ?? 0);
    const paidAmount = Number(booking.paid_amount ?? 0);
    if (paidAmount <= 0) return { label: 'Chưa thanh toán', className: 'pending' };
    if (totalAmount > 0 && paidAmount < totalAmount) return { label: 'Thanh toán một phần', className: 'pending' };
    return { label: 'Đã thanh toán', className: 'completed' };
  };

  const firstResult = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const lastResult = Math.min(page * PAGE_SIZE, total);

  return (
    <div className="tab-bookings">
      <div className="page-header flex-between">
        <div>
          <h2>Danh Sách Đặt Phòng</h2>
          <p>Quản lý đặt phòng, thông tin khách và thanh toán</p>
        </div>
        <button type="button" className="btn btn-gold" onClick={onOpenNewBooking}>
          + Đặt Phòng Trực Tiếp
        </button>
      </div>

      <form className="booking-filters" onSubmit={applyFilters}>
        <label className="booking-search-field">
          <span>Tìm kiếm</span>
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Tên, số điện thoại hoặc mã đặt"
          />
        </label>
        <label>
          <span>Trạng thái</span>
          <select
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả trạng thái</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Nhận phòng từ</span>
          <input type="date" value={fromDateInput} onChange={(event) => setFromDateInput(event.target.value)} />
        </label>
        <label>
          <span>Đến ngày</span>
          <input type="date" value={toDateInput} onChange={(event) => setToDateInput(event.target.value)} />
        </label>
        <div className="booking-filter-actions">
          <button type="submit" className="btn btn-primary">Lọc</button>
          <button type="button" className="btn btn-outline" onClick={clearFilters}>Xóa lọc</button>
          <button type="button" className="btn btn-outline" onClick={loadBookings} disabled={loading}>
            Làm mới
          </button>
        </div>
      </form>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      <div className="booking-payment-note">
        Hủy đặt phòng đã nhận tiền cần hoàn tiền trước. Hãy kiểm tra hóa đơn và thanh toán trước khi thao tác.
      </div>

      <div className="panel">
        {loading ? (
          <div className="text-center" style={{ padding: '40px', color: 'var(--text-muted)' }}>
            Đang tải dữ liệu...
          </div>
        ) : bookings.length === 0 ? (
          <div className="text-center" style={{ padding: '40px', color: 'var(--text-muted)' }}>
            Không có đặt phòng phù hợp với bộ lọc.
          </div>
        ) : (
          <div className="booking-table-scroll">
            <table className="custom-table">
              <thead>
                <tr>
                  <th>Mã Đặt</th>
                  <th>Khách Hàng</th>
                  <th>Số Điện Thoại</th>
                  <th>Phòng</th>
                  <th>Ngày Nhận</th>
                  <th>Ngày Trả</th>
                  <th>Tổng Tiền</th>
                  <th>Thanh Toán</th>
                  <th>Trạng Thái</th>
                  <th>Thao Tác</th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((booking) => {
                  const busy = actionLoading === booking.id;
                  const paymentStatus = getPaymentStatus(booking);
                  const hasPayment = Number(booking.paid_amount || 0) > 0;
                  const canCancel = ['Pending', 'Confirmed'].includes(booking.status);

                  return (
                    <tr key={booking.id}>
                      <td><strong>{booking.booking_code || booking.id}</strong></td>
                      <td>{getCustomerName(booking)}</td>
                      <td>{getPhone(booking)}</td>
                      <td><span className="room-pill">P.{getRoomNumber(booking)}</span></td>
                      <td>{getCheckIn(booking)}</td>
                      <td>{getCheckOut(booking)}</td>
                      <td>{getTotal(booking)}</td>
                      <td>
                        <span className={`status-badge ${paymentStatus.className}`}>
                          {paymentStatus.label}
                        </span>
                      </td>
                      <td>
                        <span className={`status-badge ${STATUS_CLASS[booking.status] || ''}`}>
                          {STATUS_LABEL[booking.status] || booking.status}
                        </span>
                      </td>
                      <td className="booking-actions-cell">
                        {booking.status === 'Pending' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={busy}
                            onClick={() => handleConfirm(booking)}
                          >
                            {busy ? '...' : 'Xác nhận'}
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={busy || hasPayment}
                            title={hasPayment ? 'Đã nhận thanh toán; cần hoàn tiền trước khi hủy.' : undefined}
                            onClick={() => handleCancel(booking)}
                          >
                            {busy ? '...' : 'Huỷ'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => onOpenInvoice(booking)}
                        >
                          Hóa đơn
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="booking-pagination">
          <span>{firstResult}–{lastResult} / {total} đặt phòng</span>
          <div>
            <button type="button" className="btn btn-outline" onClick={() => setPage((current) => current - 1)} disabled={loading || page <= 1}>
              Trước
            </button>
            <span>Trang {page} / {totalPages}</span>
            <button type="button" className="btn btn-outline" onClick={() => setPage((current) => current + 1)} disabled={loading || page >= totalPages}>
              Sau
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
