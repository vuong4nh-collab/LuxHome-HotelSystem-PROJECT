import React, { useState } from 'react';
import api from '../api';

export default function PasswordChangeGate({ user, onChanged, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (newPassword.length < 8 || newPassword.length > 72) {
      setError('Mật khẩu mới cần từ 8 đến 72 ký tự.');
      return;
    }
    if (newPassword !== confirmation) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setSaving(true);
    try {
      await api.put('/auth/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      const { data } = await api.get('/auth/me');
      onChanged(data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Không thể đổi mật khẩu.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="login-wrapper">
      <div className="login-card">
        <div className="login-header">
          <div className="login-logo">
            <img className="logo-icon" src="/icons/icon-192.png" alt="" />
            <span className="logo-text">LuxHome</span>
          </div>
          <h2>Đổi mật khẩu tạm</h2>
          <p>Xin chào {user.full_name}. Hãy đặt mật khẩu mới để tiếp tục.</p>
        </div>

        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <form onSubmit={handleSubmit} className="login-form">
          <div className="form-group">
            <label htmlFor="temporary-password">Mật khẩu tạm</label>
            <input
              id="temporary-password"
              type="password"
              className="form-control"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <div className="form-group">
            <label htmlFor="new-password">Mật khẩu mới</label>
            <input
              id="new-password"
              type="password"
              className="form-control"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              minLength={8}
              maxLength={72}
              required
            />
          </div>
          <div className="form-group">
            <label htmlFor="confirm-password">Nhập lại mật khẩu mới</label>
            <input
              id="confirm-password"
              type="password"
              className="form-control"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              autoComplete="new-password"
              minLength={8}
              maxLength={72}
              required
            />
          </div>
          <button type="submit" className="btn btn-primary btn-block" disabled={saving}>
            {saving ? 'Đang cập nhật...' : 'Đổi mật khẩu và tiếp tục'}
          </button>
          <button type="button" className="btn btn-secondary btn-block" onClick={onLogout} disabled={saving}>
            Đăng xuất
          </button>
        </form>
      </div>
    </div>
  );
}
