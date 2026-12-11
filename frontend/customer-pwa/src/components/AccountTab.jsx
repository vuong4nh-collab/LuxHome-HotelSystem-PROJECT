import React, { useState, useEffect, useMemo } from 'react';
import {
  UserRound, Settings, ChevronRight, LogIn, LogOut,
  ShieldCheck, Mail, Bell, Globe, Lock, Check,
  AlertCircle, Eye, EyeOff
} from 'lucide-react';
import api from '../api';

const ACCOUNT_SUBTABS = [
  { id: 'profile', label: 'Hồ sơ', icon: UserRound },
  { id: 'settings', label: 'Cài đặt', icon: Settings },
];

const ID_TYPE_LABELS = {
  CCCD: 'CCCD',
  Passport: 'Hộ chiếu',
  Other: 'Giấy tờ',
};

const isSyntheticIdPlaceholder = (value) =>
  /^CCCD-\d+-\d{4}$/.test(String(value || '').trim());

const normalizeDateInput = (value) => {
  if (!value) return '';
  return String(value).slice(0, 10);
};

const getTodayIso = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const validatePhone = (value) => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  const compact = trimmed.replace(/[\s.-]/g, '');
  if (!/^(0|\+?84)[0-9]{8,10}$/.test(compact) && !/^\+?[0-9]{9,15}$/.test(compact)) {
    return 'Số điện thoại không hợp lệ (cần 9–15 chữ số).';
  }
  return '';
};

const validateFullName = (value) => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return 'Vui lòng nhập họ và tên.';
  if (trimmed.length < 2) return 'Họ và tên phải có ít nhất 2 ký tự.';
  return '';
};

const validateDob = (value, todayIso) => {
  if (!value) return '';
  if (value > todayIso) return 'Ngày sinh không được lớn hơn ngày hôm nay.';
  return '';
};

const validateIdNumber = (value, idType) => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  if (idType === 'CCCD' && !/^[0-9]{9,12}$/.test(trimmed)) {
    return 'Số CCCD/CMND phải gồm 9 đến 12 chữ số.';
  }
  if (idType === 'Passport' && !/^[A-Za-z0-9]{6,15}$/.test(trimmed)) {
    return 'Số hộ chiếu phải gồm 6 đến 15 ký tự chữ hoặc số.';
  }
  if (trimmed.length < 5) {
    return 'Số giấy tờ phải có ít nhất 5 ký tự.';
  }
  return '';
};

export default function AccountTab({
  user,
  onLogout,
  onLoginRequest,
}) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const [activeSubTab, setActiveSubTab] = useState('profile');

  const buildInitialProfile = (source = {}) => {
    const rawId = source.id_number && !isSyntheticIdPlaceholder(source.id_number)
      ? String(source.id_number).trim()
      : '';
    return {
      full_name: source.full_name || user?.full_name || '',
      email: source.email || user?.email || '',
      phone: source.phone || user?.phone || '',
      address: source.address || '',
      id_type: source.id_type || 'CCCD',
      date_of_birth: normalizeDateInput(source.date_of_birth),
      gender: source.gender || 'Male',
      savedIdLast4: rawId ? rawId.slice(-4) : '',
    };
  };

  const [savedSnapshot, setSavedSnapshot] = useState(() => buildInitialProfile());
  const [profile, setProfile] = useState(() => buildInitialProfile());
  const [idInput, setIdInput] = useState('');
  const [isEditingId, setIsEditingId] = useState(true);
  const [showIdValue, setShowIdValue] = useState(false);

  const [loadingProfile, setLoadingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [saveErrorMsg, setSaveErrorMsg] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  // Load customer profile from API
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const fetchProfile = async () => {
      setLoadingProfile(true);
      try {
        const { data } = await api.get('/customers/me');
        if (!cancelled && data?.data) {
          const next = buildInitialProfile(data.data);
          setSavedSnapshot(next);
          setProfile(next);
          setIsEditingId(!next.savedIdLast4);
          setIdInput('');
          setShowIdValue(false);
          setFieldErrors({});
        }
      } catch (err) {
        console.warn('Could not fetch customer profile:', err);
      } finally {
        if (!cancelled) setLoadingProfile(false);
      }
    };
    fetchProfile();
    return () => { cancelled = true; };
  }, [user]);

  const isIdDirty = isEditingId && idInput.trim() !== '';
  const isDirty = (
    profile.full_name !== savedSnapshot.full_name ||
    profile.phone !== savedSnapshot.phone ||
    profile.gender !== savedSnapshot.gender ||
    profile.date_of_birth !== savedSnapshot.date_of_birth ||
    profile.id_type !== savedSnapshot.id_type ||
    profile.address !== savedSnapshot.address ||
    isIdDirty
  );

  const runFieldValidation = (fieldName, nextProfile = profile, nextIdInput = idInput) => {
    let err = '';
    if (fieldName === 'full_name') err = validateFullName(nextProfile.full_name);
    if (fieldName === 'phone') err = validatePhone(nextProfile.phone);
    if (fieldName === 'date_of_birth') err = validateDob(nextProfile.date_of_birth, todayIso);
    if (fieldName === 'id_number' && isEditingId) {
      err = validateIdNumber(nextIdInput, nextProfile.id_type);
    }
    setFieldErrors((prev) => {
      const copy = { ...prev };
      if (err) copy[fieldName] = err;
      else delete copy[fieldName];
      return copy;
    });
    return err;
  };

  const handleFieldChange = (field, value) => {
    const nextProfile = { ...profile, [field]: value };
    setProfile(nextProfile);
    setSaveSuccessMsg('');
    setSaveErrorMsg('');
    if (fieldErrors[field]) {
      runFieldValidation(field, nextProfile);
    }
    if (field === 'id_type' && fieldErrors.id_number) {
      runFieldValidation('id_number', nextProfile, idInput);
    }
  };

  const handleResetForm = () => {
    setProfile(savedSnapshot);
    setIdInput('');
    setIsEditingId(!savedSnapshot.savedIdLast4);
    setShowIdValue(false);
    setFieldErrors({});
    setSaveSuccessMsg('');
    setSaveErrorMsg('');
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaveSuccessMsg('');
    setSaveErrorMsg('');

    const errors = {};
    const nameErr = validateFullName(profile.full_name);
    if (nameErr) errors.full_name = nameErr;
    const phoneErr = validatePhone(profile.phone);
    if (phoneErr) errors.phone = phoneErr;
    const dobErr = validateDob(profile.date_of_birth, todayIso);
    if (dobErr) errors.date_of_birth = dobErr;
    if (isEditingId && idInput.trim()) {
      const idErr = validateIdNumber(idInput, profile.id_type);
      if (idErr) errors.id_number = idErr;
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSavingProfile(true);
    try {
      const payload = {
        full_name: profile.full_name.trim(),
        phone: profile.phone.trim(),
        address: profile.address.trim(),
        id_type: profile.id_type,
        date_of_birth: profile.date_of_birth || null,
        gender: profile.gender,
      };

      if (isEditingId && idInput.trim()) {
        payload.id_number = idInput.trim();
      }

      if (user) {
        const { data } = await api.put('/customers/me', payload);
        const updated = buildInitialProfile(data?.data || {
          ...profile,
          id_number: payload.id_number || (savedSnapshot.savedIdLast4 ? `****${savedSnapshot.savedIdLast4}` : ''),
        });
        if (!payload.id_number && savedSnapshot.savedIdLast4) {
          updated.savedIdLast4 = savedSnapshot.savedIdLast4;
        }
        setSavedSnapshot(updated);
        setProfile(updated);
        setIsEditingId(!updated.savedIdLast4);
        setIdInput('');
        setShowIdValue(false);
      }

      setFieldErrors({});
      setSaveSuccessMsg('Đã lưu thông tin');
      setTimeout(() => setSaveSuccessMsg(''), 3500);
    } catch (err) {
      setSaveErrorMsg(err.response?.data?.message || 'Không thể lưu thông tin lúc này. Vui lòng thử lại.');
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <main className="profile-page">
      <div className="container">
        {/* Compact Profile Hero */}
        <section className="profile-hero-card">
          <div className="profile-hero-avatar">
            {profile.full_name ? profile.full_name.charAt(0).toUpperCase() : <UserRound size={24} />}
          </div>
          <div className="profile-hero-meta">
            <h1>{profile.full_name || 'Khách LuxHome'}</h1>
            <p>{user?.email || 'Đăng nhập để quản lý hồ sơ khách hàng'}</p>
          </div>
        </section>

        <div className="profile-layout">
          {/* Left Vertical Sidebar Tabs */}
          <aside className="profile-sidebar" aria-label="Điều hướng tài khoản">
            {ACCOUNT_SUBTABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`profile-nav-btn ${isActive ? 'active' : ''}`}
                  onClick={() => setActiveSubTab(tab.id)}
                >
                  <Icon size={18} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </aside>

          {/* Right Content Card */}
          <section className="profile-main-col">
            {activeSubTab === 'profile' && (
              <div className="profile-card">
                <div className="profile-card-header">
                  <div>
                    <h2>Thông tin cá nhân</h2>
                    <p>Thông tin này dùng để tự động điền khi đặt phòng</p>
                  </div>
                  {loadingProfile && <span className="profile-loading-tag">Đang tải...</span>}
                </div>

                {!user ? (
                  <div className="auth-required-box">
                    <AlertCircle size={32} style={{ color: 'var(--brand-primary)', margin: '0 auto 8px' }} />
                    <p>Vui lòng đăng nhập để xem và quản lý thông tin hồ sơ của bạn.</p>
                    <button type="button" className="btn-action-primary" onClick={onLoginRequest} style={{ marginTop: '12px' }}>
                      <LogIn size={16} /> Đăng nhập ngay
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSaveProfile} className="profile-form" noValidate>
                    {saveSuccessMsg && (
                      <div className="profile-feedback success full" role="status">
                        <Check size={16} />
                        <span>{saveSuccessMsg}</span>
                      </div>
                    )}

                    {saveErrorMsg && (
                      <div className="profile-feedback error full" role="alert">
                        <AlertCircle size={16} />
                        <span>{saveErrorMsg}</span>
                      </div>
                    )}

                    {/* Hàng 1: Họ và tên | Số điện thoại */}
                    <div className={`field ${fieldErrors.full_name ? 'has-error' : ''}`}>
                      <label htmlFor="full_name">Họ và tên</label>
                      <input
                        id="full_name"
                        type="text"
                        placeholder="Nhập họ và tên"
                        value={profile.full_name}
                        onChange={(e) => handleFieldChange('full_name', e.target.value)}
                        onBlur={() => runFieldValidation('full_name')}
                        required
                      />
                      {fieldErrors.full_name && <span className="field-error">{fieldErrors.full_name}</span>}
                    </div>

                    <div className={`field ${fieldErrors.phone ? 'has-error' : ''}`}>
                      <label htmlFor="phone">Số điện thoại</label>
                      <input
                        id="phone"
                        type="tel"
                        placeholder="Nhập số điện thoại"
                        value={profile.phone}
                        onChange={(e) => handleFieldChange('phone', e.target.value)}
                        onBlur={() => runFieldValidation('phone')}
                      />
                      {fieldErrors.phone && <span className="field-error">{fieldErrors.phone}</span>}
                    </div>

                    {/* Hàng 2: Email đăng ký (chỉ đọc) | Giới tính */}
                    <div className="field">
                      <label htmlFor="email">Email đăng ký</label>
                      <div className="field-input-wrap">
                        <input
                          id="email"
                          type="email"
                          readOnly
                          value={profile.email}
                          aria-describedby="email-hint"
                        />
                        <Lock size={15} className="field-trailing-icon" aria-hidden="true" />
                      </div>
                      <span id="email-hint" className="field-hint">
                        Email dùng để đăng nhập, không thể thay đổi
                      </span>
                    </div>

                    <div className="field">
                      <label htmlFor="gender">Giới tính</label>
                      <select
                        id="gender"
                        value={profile.gender || 'Male'}
                        onChange={(e) => handleFieldChange('gender', e.target.value)}
                      >
                        <option value="Male">Nam</option>
                        <option value="Female">Nữ</option>
                        <option value="Other">Khác</option>
                      </select>
                    </div>

                    {/* Hàng 3: Ngày sinh | Loại giấy tờ */}
                    <div className={`field ${fieldErrors.date_of_birth ? 'has-error' : ''}`}>
                      <label htmlFor="date_of_birth">Ngày sinh</label>
                      <input
                        id="date_of_birth"
                        type="date"
                        max={todayIso}
                        value={profile.date_of_birth || ''}
                        onChange={(e) => handleFieldChange('date_of_birth', e.target.value)}
                        onBlur={() => runFieldValidation('date_of_birth')}
                      />
                      {fieldErrors.date_of_birth && <span className="field-error">{fieldErrors.date_of_birth}</span>}
                    </div>

                    <div className="field">
                      <label htmlFor="id_type">Loại giấy tờ</label>
                      <select
                        id="id_type"
                        value={profile.id_type || 'CCCD'}
                        onChange={(e) => handleFieldChange('id_type', e.target.value)}
                      >
                        <option value="CCCD">CCCD gắn chip</option>
                        <option value="Passport">Hộ chiếu</option>
                        <option value="Other">Khác</option>
                      </select>
                    </div>

                    {/* Hàng 4: Số CCCD / Hộ chiếu | Ghi chú bảo mật */}
                    <div className={`field ${fieldErrors.id_number ? 'has-error' : ''}`}>
                      <label htmlFor="id_number">Số CCCD / Hộ chiếu</label>
                      {!isEditingId && savedSnapshot.savedIdLast4 ? (
                        <div className="id-masked-control">
                          <div className="id-masked-value">
                            <span className="id-type-pill">
                              {ID_TYPE_LABELS[profile.id_type] || 'Giấy tờ'}
                            </span>
                            <code>•••• •••• {savedSnapshot.savedIdLast4}</code>
                          </div>
                          <button
                            type="button"
                            className="btn-inline-link"
                            onClick={() => {
                              setIsEditingId(true);
                              setIdInput('');
                              setShowIdValue(false);
                            }}
                          >
                            Thay đổi
                          </button>
                        </div>
                      ) : (
                        <div className="field-input-wrap id-edit-wrap">
                          <span className="id-prefix-badge">
                            {ID_TYPE_LABELS[profile.id_type] || 'Giấy tờ'}
                          </span>
                          <input
                            id="id_number"
                            type={showIdValue ? 'text' : 'password'}
                            autoComplete="off"
                            placeholder={
                              profile.id_type === 'Passport'
                                ? 'Nhập số hộ chiếu'
                                : 'Nhập số CCCD / giấy tờ'
                            }
                            value={idInput}
                            onChange={(e) => {
                              setIdInput(e.target.value);
                              setSaveSuccessMsg('');
                              setSaveErrorMsg('');
                              if (fieldErrors.id_number) {
                                runFieldValidation('id_number', profile, e.target.value);
                              }
                            }}
                            onBlur={() => runFieldValidation('id_number', profile, idInput)}
                          />
                          <button
                            type="button"
                            className="field-icon-btn"
                            aria-label={showIdValue ? 'Ẩn số giấy tờ' : 'Hiện số giấy tờ'}
                            onClick={() => setShowIdValue((prev) => !prev)}
                          >
                            {showIdValue ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                          {savedSnapshot.savedIdLast4 && (
                            <button
                              type="button"
                              className="btn-inline-link"
                              onClick={() => {
                                setIsEditingId(false);
                                setIdInput('');
                                setFieldErrors((prev) => {
                                  const copy = { ...prev };
                                  delete copy.id_number;
                                  return copy;
                                });
                              }}
                            >
                              Hủy
                            </button>
                          )}
                        </div>
                      )}
                      {fieldErrors.id_number ? (
                        <span className="field-error">{fieldErrors.id_number}</span>
                      ) : (
                        <span className="field-hint">Được mã hóa khi lưu</span>
                      )}
                    </div>

                    <div className="field-security-note" aria-label="Ghi chú bảo mật giấy tờ">
                      <ShieldCheck size={18} />
                      <div>
                        <strong>Bảo mật theo chuẩn FR34</strong>
                        <p>Số giấy tờ được mã hóa an toàn và chỉ giữ 4 số cuối để đối chiếu khi nhận phòng.</p>
                      </div>
                    </div>

                    {/* Hàng 5: Địa chỉ liên hệ (cả hàng) */}
                    <div className="field full">
                      <label htmlFor="address">Địa chỉ liên hệ</label>
                      <input
                        id="address"
                        type="text"
                        placeholder="Số nhà, đường, quận/huyện, thành phố"
                        value={profile.address || ''}
                        onChange={(e) => handleFieldChange('address', e.target.value)}
                      />
                    </div>

                    <div className="form-actions full">
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={!isDirty || savingProfile}
                        onClick={handleResetForm}
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={!isDirty || savingProfile}
                      >
                        {savingProfile ? 'Đang lưu...' : 'Lưu thay đổi'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {activeSubTab === 'settings' && (
              <div className="profile-card">
                <div className="profile-card-header">
                  <div>
                    <h2>Tùy chọn ứng dụng</h2>
                    <p>Quản lý thông báo và thiết lập bảo mật tài khoản</p>
                  </div>
                </div>

                <div className="feature-unavailable-notice" role="status">
                  Máy chủ chưa hỗ trợ lưu tùy chọn thông báo hoặc ngôn ngữ. Những mục này đang tắt và chưa được áp dụng.
                </div>

                <div className="settings-list">
                  <div className="setting-toggle-row">
                    <div className="setting-label">
                      <Bell size={18} />
                      <div>
                        <strong>Thông báo đẩy (Push Notifications)</strong>
                        <span>Nhận thông báo check-in và khuyến mãi</span>
                      </div>
                    </div>
                    <span className="feature-unavailable-badge">Chưa khả dụng</span>
                  </div>

                  <div className="setting-toggle-row">
                    <div className="setting-label">
                      <Mail size={18} />
                      <div>
                        <strong>Email xác nhận đơn hàng</strong>
                        <span>Gửi xác nhận đặt chỗ và thanh toán khi máy chủ đã cấu hình SMTP</span>
                      </div>
                    </div>
                    <span className="feature-unavailable-badge">Tùy cấu hình máy chủ</span>
                  </div>

                  <div className="setting-action-row">
                    <div className="setting-label">
                      <Globe size={18} />
                      <div>
                        <strong>Ngôn ngữ hiển thị</strong>
                        <span>Tiếng Việt</span>
                      </div>
                    </div>
                    <span className="feature-unavailable-badge">Chỉ hỗ trợ Tiếng Việt</span>
                  </div>

                  <div className="setting-action-row">
                    <div className="setting-label">
                      <ShieldCheck size={18} />
                      <div>
                        <strong>Chính sách bảo mật &amp; Điều khoản</strong>
                        <span>Cam kết bảo vệ dữ liệu khách hàng</span>
                      </div>
                    </div>
                    <ChevronRight size={18} style={{ color: 'var(--text-muted)' }} />
                  </div>
                </div>

                <div className="pwa-install-guidance">
                  <strong>Cài LuxHome trên điện thoại</strong>
                  <p>Trên iPhone hoặc iPad, mở trang bằng Safari, chạm Chia sẻ rồi chọn “Thêm vào Màn hình chính”. Trên Chrome, mở menu trình duyệt và chọn “Cài đặt ứng dụng” nếu tùy chọn này xuất hiện.</p>
                </div>

                <div className="form-actions">
                  {user ? (
                    <button type="button" className="btn-logout-full" onClick={onLogout}>
                      <LogOut size={16} /> Đăng xuất khỏi thiết bị
                    </button>
                  ) : (
                    <button type="button" className="btn-primary" onClick={onLoginRequest}>
                      <LogIn size={16} /> Đăng nhập tài khoản
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      {saveSuccessMsg && (
        <div className="profile-toast" role="status" aria-live="polite">
          <Check size={16} />
          <span>{saveSuccessMsg}</span>
        </div>
      )}
    </main>
  );
}
