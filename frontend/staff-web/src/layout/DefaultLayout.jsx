import React, { useEffect, useState } from 'react';
import api from '../api';
import AppSidebar from '../components/AppSidebar';
import AppHeader from '../components/AppHeader';
import AppFooter from '../components/AppFooter';
import HotelRooms from '../views/hotel/HotelRooms';
import HotelBookings from '../views/hotel/HotelBookings';
import HotelCheckInOut from '../views/hotel/HotelCheckInOut';
import HotelHousekeeping from '../views/hotel/HotelHousekeeping';
import HotelServices from '../views/hotel/HotelServices';
import HotelInvoices from '../views/hotel/HotelInvoices';
import PartnerServiceRequests from '../views/hotel/PartnerServiceRequests';
import PartnerManagement from '../views/hotel/PartnerManagement';
import AdminManagement from '../views/admin/AdminManagement';
import AdminDashboard from '../views/admin/AdminDashboard';

export default function DefaultLayout({
  user,
  onLogout,
  rooms,
  onUpdateRoomStatus,
  onCreateBooking,
}) {
  const [activeNav, setActiveNav] = useState('bookings');
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingServiceRequests, setPendingServiceRequests] = useState(0);

  useEffect(() => {
    api.get('/staff/service-requests', { params: { status: 'requested' } })
      .then(({ data }) => {
        if (Array.isArray(data?.data)) setPendingServiceRequests(data.data.length);
      })
      .catch(() => {});
  }, []);

  // Modals state
  const [showNewBookingModal, setShowNewBookingModal] = useState(false);
  const [newBooking, setNewBooking] = useState({
    customerName: '', phone: '', email: '', roomId: '1', checkIn: '', checkOut: '', note: ''
  });
  const [bookingError, setBookingError] = useState('');
  const [bookingSaving, setBookingSaving] = useState(false);

  const handleToggleSidebar = () => {
    // If mobile width, toggle drawer, else toggle collapse
    if (window.innerWidth < 992) {
      setMobileOpen(prev => !prev);
    } else {
      setCollapsed(prev => !prev);
    }
  };

  const handleCreateBookingSubmit = async (e) => {
    e.preventDefault();
    setBookingError('');
    if (newBooking.checkOut <= newBooking.checkIn) {
      setBookingError('Ngày trả phòng phải sau ngày nhận phòng.');
      return;
    }

    setBookingSaving(true);
    try {
      await onCreateBooking(newBooking);
      setShowNewBookingModal(false);
      setNewBooking({ customerName: '', phone: '', email: '', roomId: '1', checkIn: '', checkOut: '', note: '' });
    } catch (error) {
      setBookingError(error.response?.data?.message || error.message || 'Không thể tạo đặt phòng.');
    } finally {
      setBookingSaving(false);
    }
  };

  const renderContent = () => {
    switch (activeNav) {
      case 'dashboard':
        return user?.role === 'Admin' ? (
          <AdminDashboard />
        ) : (
          <div className="alert alert-danger" role="alert">
            Chỉ quản trị viên (Admin) mới có quyền xem thống kê toàn hệ thống.
          </div>
        );
      case 'rooms':
        return <HotelRooms onUpdateRoomStatus={onUpdateRoomStatus} />;
      case 'bookings':
        return (
          <HotelBookings
            onOpenNewBooking={() => {
              setBookingError('');
              setShowNewBookingModal(true);
            }}
            onOpenInvoice={() => setActiveNav('invoices')}
          />
        );
      case 'checkin':
        return <HotelCheckInOut />;
      case 'housekeeping':
        return <HotelHousekeeping />;
      case 'services':
        return <HotelServices />;
      case 'invoices':
        return <HotelInvoices />;
      case 'service-requests':
        return <PartnerServiceRequests onPendingCountChange={setPendingServiceRequests} />;
      case 'partners-services':
        return user?.role === 'Admin' ? (
          <PartnerManagement />
        ) : (
          <div className="alert alert-danger" role="alert">
            Chỉ quản trị viên (Admin) mới có quyền quản lý đối tác &amp; dịch vụ.
          </div>
        );
      case 'admin':
        return user?.role === 'Admin' ? (
          <AdminManagement />
        ) : (
          <div className="alert alert-danger" role="alert">
            Chỉ quản trị viên (Admin) mới có quyền quản lý nhân viên, giá và nhật ký.
          </div>
        );
      default:
        return (
          <div className="alert alert-danger" role="alert">
            Không tìm thấy chức năng quản lý khách sạn này.
          </div>
        );
    }
  };

  return (
    <div className={`default-layout-wrapper ${collapsed ? 'layout-collapsed' : ''}`}>
      {/* 1. App Sidebar */}
      <AppSidebar
        user={user}
        activeNav={activeNav}
        onSelectNav={setActiveNav}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed(!collapsed)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        pendingRequestsCount={pendingServiceRequests}
      />

      {/* 2. Main Wrapper (Header + Content + Footer) */}
      <div className="layout-main-wrapper">
        <AppHeader
          onToggleSidebar={handleToggleSidebar}
          user={user}
          onLogout={onLogout}
        />

        <main className="layout-content-body">
          {renderContent()}
        </main>

        <AppFooter />
      </div>

      {/* MODAL: NEW BOOKING */}
      {showNewBookingModal && (
        <div className="modal-backdrop">
          <div className="modal-content">
            <div className="modal-header">
              <h3>Tạo đặt phòng tại quầy</h3>
              <button type="button" className="btn-close" onClick={() => setShowNewBookingModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreateBookingSubmit}>
              <div className="modal-body">
                {bookingError && <div className="alert alert-danger" role="alert">{bookingError}</div>}
                <div className="form-group">
                  <label>Họ và tên khách hàng</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Nguyễn Văn A"
                    value={newBooking.customerName}
                    onChange={(e) => setNewBooking({ ...newBooking, customerName: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Số điện thoại</label>
                  <input
                    type="tel"
                    className="form-control"
                    placeholder="0987654321"
                    value={newBooking.phone}
                    onChange={(e) => setNewBooking({ ...newBooking, phone: e.target.value })}
                    inputMode="numeric"
                    pattern="0[0-9]{9}"
                    minLength={10}
                    maxLength={10}
                    title="Nhập số điện thoại gồm 10 chữ số và bắt đầu bằng 0."
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Email khách hàng</label>
                  <input
                    type="email"
                    className="form-control"
                    placeholder="khach@example.com"
                    value={newBooking.email}
                    onChange={(e) => setNewBooking({ ...newBooking, email: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Chọn Phòng</label>
                  <select
                    className="form-control"
                    value={newBooking.roomId}
                    onChange={(e) => setNewBooking({ ...newBooking, roomId: e.target.value })}
                  >
                    {rooms.map(r => (
                      <option key={r.id} value={r.id}>
                        Phòng {r.roomNumber} — {r.type} ({r.price.toLocaleString('vi-VN')} đ/đêm)
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid-2col">
                  <div className="form-group">
                    <label>Ngày Check-In</label>
                    <input
                      type="date"
                      className="form-control"
                      value={newBooking.checkIn}
                      onChange={(e) => setNewBooking({ ...newBooking, checkIn: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Ngày Check-Out</label>
                    <input
                      type="date"
                      className="form-control"
                      value={newBooking.checkOut}
                      onChange={(e) => setNewBooking({ ...newBooking, checkOut: e.target.value })}
                      min={newBooking.checkIn || undefined}
                      required
                    />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setShowNewBookingModal(false)} disabled={bookingSaving}>Hủy</button>
                <button type="submit" className="btn btn-primary" style={{ backgroundColor: '#321fdb', borderColor: '#321fdb', color: '#fff' }} disabled={bookingSaving}>
                  {bookingSaving ? 'Đang tạo...' : 'Xác Nhận Đặt Phòng'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invoice modal đã được chuyển vào HotelInvoices & HotelCheckInOut */}
    </div>
  );
}
