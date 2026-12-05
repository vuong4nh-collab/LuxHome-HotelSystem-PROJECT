import React, { useState, useEffect } from 'react';
import api from './api';
import DefaultLayout from './layout/DefaultLayout';
import PasswordChangeGate from './components/PasswordChangeGate';

const STAFF_ROLES = new Set(['Admin', 'Receptionist']);
const STAFF_ACCESS_MESSAGE = 'Tài khoản này không có quyền truy cập hệ thống nhân viên.';

export default function App() {
  const [user, setUser] = useState(null);
  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    localStorage.removeItem('luxstay_token');
    localStorage.removeItem('hotel_token');
    // If previous 401 redirect left '/login' in URL, clean it up without reload
    if (window.location.pathname === '/login') {
      window.history.replaceState({}, '', '/');
    }

    const handleUnauthorized = () => {
      localStorage.removeItem('luxstay_user');
      localStorage.removeItem('hotel_user');
      if (active) setUser(null);
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);
    api.get('/auth/me').then(({ data }) => {
      const currentUser = data?.data;
      if (!currentUser) {
        handleUnauthorized();
        return;
      }

      if (!STAFF_ROLES.has(currentUser.role)) {
        handleUnauthorized();
        if (active) setLoginError(STAFF_ACCESS_MESSAGE);
        return;
      }

      localStorage.setItem('luxstay_user', JSON.stringify(currentUser));
      localStorage.setItem('hotel_user', JSON.stringify(currentUser));
      if (active) setUser(currentUser);
    }).catch((error) => {
      if (error.response?.status === 401) handleUnauthorized();
    });
    return () => {
      active = false;
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
    };
  }, []);

  // Global State for Hotel Operation Modules
  const [rooms, setRooms] = useState([
    { id: 1, roomNumber: '101', type: 'Deluxe Suite', price: 1500000, status: 'Occupied', floor: 1, housekeeper: 'Nguyễn Văn A' },
    { id: 2, roomNumber: '102', type: 'Deluxe Suite', price: 1500000, status: 'Available', floor: 1, housekeeper: '' },
    { id: 3, roomNumber: '103', type: 'Executive Suite', price: 2500000, status: 'Dirty', floor: 1, housekeeper: 'Trần Thị B' },
    { id: 4, roomNumber: '201', type: 'Presidential Suite', price: 5000000, status: 'Occupied', floor: 2, housekeeper: '' },
    { id: 5, roomNumber: '202', type: 'Standard King', price: 950000, status: 'Maintenance', floor: 2, housekeeper: 'Lê Văn C' },
    { id: 6, roomNumber: '203', type: 'Standard King', price: 950000, status: 'Available', floor: 2, housekeeper: '' },
    { id: 7, roomNumber: '301', type: 'Penthouse', price: 8000000, status: 'Occupied', floor: 3, housekeeper: '' },
    { id: 8, roomNumber: '302', type: 'Executive Suite', price: 2500000, status: 'Reserved', floor: 3, housekeeper: '' },
  ]);



  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoading(true);
    try {
      const res = await api.post('/auth/login', {
        email: loginForm.username,
        password: loginForm.password,
      });
      const userData = res.data?.data?.user;
      if (!userData) throw new Error('Phản hồi xác thực không hợp lệ.');
      if (!STAFF_ROLES.has(userData.role)) {
        setLoginError(STAFF_ACCESS_MESSAGE);
        return;
      }
      localStorage.setItem('luxstay_user', JSON.stringify(userData));
      localStorage.setItem('hotel_user', JSON.stringify(userData));
      setUser(userData);
    } catch (error) {
      setLoginError(error.response?.data?.message || error.message || 'Tên đăng nhập hoặc mật khẩu không chính xác.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout');
    } catch (error) {
      console.warn('Could not revoke the server session during logout:', error.message);
    } finally {
      localStorage.removeItem('luxstay_user');
      localStorage.removeItem('hotel_user');
      setUser(null);
    }
  };


  // Tạo booking nhanh tại quầy lễ tân (walk-in) — vẫn dùng API
  const handleCreateBooking = async (newBookingData) => {
    const { createBooking } = await import('./services/bookingService');
    return createBooking({
      room_id: Number(newBookingData.roomId),
      checkin_date: newBookingData.checkIn,
      checkout_date: newBookingData.checkOut,
      num_guests: 1,
      guest_name: newBookingData.customerName.trim(),
      guest_email: newBookingData.email.trim(),
      guest_phone: newBookingData.phone.trim(),
      booker_name: newBookingData.customerName.trim(),
      booker_email: newBookingData.email.trim(),
      booker_phone: newBookingData.phone.trim(),
      special_requests: newBookingData.note.trim() || undefined,
    });
  };

  const updateRoomStatus = (roomId, newStatus) => {
    setRooms(rooms.map(r => r.id === roomId ? { ...r, status: newStatus } : r));
  };

  if (!user) {
    return (
      <div className="login-wrapper">
        <div className="login-card">
          <div className="login-header">
            <div className="login-logo">
              <img className="logo-icon" src="/icons/icon-192.png" alt="" />
              <span className="logo-text">LuxHome</span>
            </div>
            <h2>Đăng Nhập Quản Trị Hệ Thống</h2>
            <p>Bảng điều khiển quản lý và theo dõi khách sạn</p>
          </div>

          {loginError && <div className="alert alert-danger">{loginError}</div>}

          <form onSubmit={handleLogin} className="login-form">
            <div className="form-group">
              <label>Email</label>
              <input
                type="text"
                className="form-control"
                placeholder="email@luxstay.vn"
                value={loginForm.username}
                onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                required
              />
            </div>

            <div className="form-group">
              <label>Mật khẩu</label>
              <input
                type="password"
                className="form-control"
                placeholder="••••••••"
                value={loginForm.password}
                onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                required
              />
            </div>

            <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
              {loading ? 'Đang xác thực...' : 'Đăng Nhập Quản Trị →'}
            </button>
          </form>

          <div className="login-footer">
            <p>Đăng nhập bằng tài khoản Admin hoặc Receptionist được cấp.</p>
          </div>
        </div>
      </div>
    );
  }

  if (user.must_change_password) {
    return (
      <PasswordChangeGate
        user={user}
        onChanged={(updatedUser) => {
          localStorage.setItem('luxstay_user', JSON.stringify(updatedUser));
          localStorage.setItem('hotel_user', JSON.stringify(updatedUser));
          setUser(updatedUser);
        }}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <DefaultLayout
      user={user}
      onLogout={handleLogout}
      rooms={rooms}
      onUpdateRoomStatus={updateRoomStatus}
      onCreateBooking={handleCreateBooking}
    />
  );
}
