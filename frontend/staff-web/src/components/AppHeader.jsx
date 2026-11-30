import React from 'react';
import { LogOut, Menu } from 'lucide-react';

const ROLE_LABELS = {
  Admin: 'Quản trị viên',
  Receptionist: 'Lễ tân',
};

export default function AppHeader({ onToggleSidebar, user, onLogout }) {
  const name = user?.full_name || user?.fullName || user?.email || 'Nhân viên';
  const role = ROLE_LABELS[user?.role] || 'Nhân viên';

  return (
    <header className="app-header">
      <div className="header-left">
        <button
          type="button"
          className="header-toggler-btn"
          onClick={onToggleSidebar}
          aria-label="Mở hoặc thu gọn menu"
        >
          <Menu size={20} />
        </button>
        <strong className="header-page-title">Quản lý khách sạn</strong>
      </div>

      <div className="header-right">
        <div className="header-user-summary">
          <strong>{name}</strong>
          <span>{role}</span>
        </div>
        <button type="button" className="header-logout-btn" onClick={onLogout}>
          <LogOut size={16} aria-hidden="true" />
          <span>Đăng xuất</span>
        </button>
      </div>
    </header>
  );
}
