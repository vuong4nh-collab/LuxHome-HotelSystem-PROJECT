import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Save } from 'lucide-react';
import api from '../../api';

const EMPTY_STAFF_FORM = { full_name: '', email: '', phone: '', role: 'Receptionist' };
const MAX_PRICE = 100000000;
const PRICE_CONFIRMATION_THRESHOLD = 0.3;

const errorMessage = (error) =>
  error.response?.data?.message || error.message || 'Đã xảy ra lỗi, vui lòng thử lại.';

const formatPrice = (value) => `${Number(value || 0).toLocaleString('vi-VN')} đ`;
const formatDate = (value) => value ? new Date(value).toLocaleString('vi-VN') : '—';

export default function AdminManagement() {
  const [activeTab, setActiveTab] = useState('staff');
  const [staff, setStaff] = useState([]);
  const [staffTotal, setStaffTotal] = useState(0);
  const [staffPage, setStaffPage] = useState(1);
  const [staffFilter, setStaffFilter] = useState({ role: '', status: '' });
  const [roomTypes, setRoomTypes] = useState([]);
  const [services, setServices] = useState([]);
  const [priceValues, setPriceValues] = useState({});
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditFilters, setAuditFilters] = useState({
    actorId: '',
    action: '',
    from: '',
    to: '',
  });
  const [auditQuery, setAuditQuery] = useState(auditFilters);
  const [auditRefresh, setAuditRefresh] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotal, setAuditTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [staffModal, setStaffModal] = useState(null);
  const [staffForm, setStaffForm] = useState(EMPTY_STAFF_FORM);
  const [savingStaff, setSavingStaff] = useState(false);
  const [savingPriceKey, setSavingPriceKey] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [temporaryPasswordUser, setTemporaryPasswordUser] = useState('');

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/staff', {
        params: {
          page: staffPage,
          limit: 20,
          ...(staffFilter.role && { role: staffFilter.role }),
          ...(staffFilter.status && { status: staffFilter.status }),
        },
      });
      setStaff(data.data || []);
      setStaffTotal(data.total || 0);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, [staffFilter, staffPage]);

  const loadPrices = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [roomResponse, serviceResponse] = await Promise.all([
        api.get('/rooms/types'),
        api.get('/services/admin/catalog'),
      ]);
      const nextRoomTypes = roomResponse.data?.data || [];
      const nextServices = serviceResponse.data?.data || [];
      setRoomTypes(nextRoomTypes);
      setServices(nextServices);
      const values = {};
      nextRoomTypes.forEach((roomType) => {
        values[`room-${roomType.id}`] = String(roomType.base_price);
      });
      nextServices.forEach((service) => {
        values[`service-${service.id}`] = String(service.price);
      });
      setPriceValues(values);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/audit-logs', {
        params: {
          page: auditPage,
          limit: 50,
          ...(auditQuery.actorId && { actorId: auditQuery.actorId }),
          ...(auditQuery.action && { action: auditQuery.action }),
          ...(auditQuery.from && { from: auditQuery.from }),
          ...(auditQuery.to && { to: auditQuery.to }),
        },
      });
      setAuditLogs(data.data || []);
      setAuditTotal(data.total || 0);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, [auditQuery, auditPage, auditRefresh]);

  useEffect(() => {
    if (activeTab === 'staff') loadStaff();
    if (activeTab === 'prices') loadPrices();
    if (activeTab === 'audit') loadAudit();
  }, [activeTab, loadAudit, loadPrices, loadStaff]);

  const openCreateStaff = () => {
    setError('');
    setStaffForm(EMPTY_STAFF_FORM);
    setStaffModal({ mode: 'create' });
  };

  const openEditStaff = (member) => {
    setError('');
    setStaffForm({
      full_name: member.full_name || '',
      phone: member.phone || '',
      role: member.role,
    });
    setStaffModal({ mode: 'edit', member });
  };

  const submitStaff = async (event) => {
    event.preventDefault();
    setError('');
    setSavingStaff(true);
    try {
      if (staffModal.mode === 'create') {
        const { data } = await api.post('/staff', staffForm);
        setTemporaryPassword(data.data.temporary_password);
        setTemporaryPasswordUser(data.data.email);
      } else {
        const { member } = staffModal;
        await api.patch(`/staff/${member.id}`, {
          full_name: staffForm.full_name,
          phone: staffForm.phone,
          role: staffForm.role,
        });
      }
      setStaffModal(null);
      await loadStaff();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setSavingStaff(false);
    }
  };

  const toggleStaffStatus = async (member) => {
    const nextActive = !member.is_active;
    const action = nextActive ? 'kích hoạt' : 'vô hiệu hóa';
    if (!window.confirm(`Bạn có chắc muốn ${action} tài khoản ${member.email}?`)) return;
    setError('');
    try {
      await api.patch(`/staff/${member.id}/status`, { is_active: nextActive });
      await loadStaff();
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };

  const resetStaffPassword = async (member) => {
    if (!window.confirm(`Đặt lại mật khẩu cho ${member.email}? Mật khẩu mới chỉ hiển thị một lần.`)) return;
    setError('');
    try {
      const { data } = await api.post(`/staff/${member.id}/reset-password`);
      setTemporaryPassword(data.data.temporary_password);
      setTemporaryPasswordUser(data.data.email);
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };

  const savePrice = async (kind, item) => {
    const key = `${kind}-${item.id}`;
    const price = Number(priceValues[key]);
    if (!Number.isSafeInteger(price) || price < 1 || price > MAX_PRICE) {
      setError('Giá phải là số nguyên VND từ 1 đến 100.000.000.');
      return;
    }
    const oldPrice = Number(kind === 'room' ? item.base_price : item.price);
    if (price === oldPrice) return;
    if ((oldPrice === 0 ? price !== 0 : Math.abs(price - oldPrice) / oldPrice > PRICE_CONFIRMATION_THRESHOLD) &&
        !window.confirm('Giá thay đổi hơn 30% so với hiện tại. Bạn có muốn tiếp tục?')) return;

    setError('');
    setSavingPriceKey(key);
    try {
      const route = kind === 'room'
        ? `/rooms/types/${item.id}/price`
        : `/services/${item.id}/price`;
      await api.patch(route, { price });
      if (kind === 'room') {
        setRoomTypes((current) => current.map((entry) =>
          entry.id === item.id ? { ...entry, base_price: price } : entry));
      } else {
        setServices((current) => current.map((entry) =>
          entry.id === item.id ? { ...entry, price } : entry));
      }
      setPriceValues((current) => ({ ...current, [key]: String(price) }));
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setSavingPriceKey('');
    }
  };

  const refreshCurrentTab = () => {
    if (activeTab === 'staff') loadStaff();
    if (activeTab === 'prices') loadPrices();
    if (activeTab === 'audit') loadAudit();
  };

  const renderStaffTab = () => (
    <>
      <div className="page-header flex-between">
        <div>
          <h2>Quản lý nhân viên</h2>
          <p>Tạo và quản lý tài khoản Admin, Lễ tân.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={openCreateStaff}>
          <Plus size={16} aria-hidden="true" /> Thêm nhân viên
        </button>
      </div>

      <div className="admin-filter-row">
        <label>
          Vai trò
          <select
            className="form-control"
            value={staffFilter.role}
            onChange={(event) => {
              setStaffPage(1);
              setStaffFilter((current) => ({ ...current, role: event.target.value }));
            }}
          >
            <option value="">Tất cả</option>
            <option value="Admin">Admin</option>
            <option value="Receptionist">Lễ tân</option>
          </select>
        </label>
        <label>
          Trạng thái
          <select
            className="form-control"
            value={staffFilter.status}
            onChange={(event) => {
              setStaffPage(1);
              setStaffFilter((current) => ({ ...current, status: event.target.value }));
            }}
          >
            <option value="">Tất cả</option>
            <option value="active">Đang hoạt động</option>
            <option value="inactive">Đã vô hiệu hóa</option>
          </select>
        </label>
      </div>

      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Nhân viên</th><th>Email</th><th>Số điện thoại</th><th>Vai trò</th>
              <th>Trạng thái</th><th>Đăng nhập gần nhất</th><th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {staff.map((member) => (
              <tr key={member.id}>
                <td>{member.full_name}</td>
                <td>{member.email}</td>
                <td>{member.phone || '—'}</td>
                <td>{member.role === 'Admin' ? 'Admin' : 'Lễ tân'}</td>
                <td>{member.is_active ? 'Đang hoạt động' : 'Đã khóa'}</td>
                <td>{formatDate(member.last_login)}</td>
                <td>
                  <div className="admin-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditStaff(member)}>
                      Sửa
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleStaffStatus(member)}>
                      {member.is_active ? 'Khóa' : 'Mở khóa'}
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => resetStaffPassword(member)}>
                      Đặt lại mật khẩu
                    </button>
                  </div>
                  {member.must_change_password && <small className="admin-muted">Đang chờ đổi mật khẩu</small>}
                </td>
              </tr>
            ))}
            {!loading && staff.length === 0 && (
              <tr><td colSpan="7" className="admin-empty">Không có nhân viên phù hợp.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="admin-pagination">
        <span>{staffTotal} nhân viên</span>
        <div>
          <button type="button" className="btn btn-secondary btn-sm" disabled={staffPage <= 1} onClick={() => setStaffPage((page) => page - 1)}>Trước</button>
          <span> Trang {staffPage} </span>
          <button type="button" className="btn btn-secondary btn-sm" disabled={staffPage * 20 >= staffTotal} onClick={() => setStaffPage((page) => page + 1)}>Sau</button>
        </div>
      </div>
    </>
  );

  const renderPriceRow = (kind, item) => {
    const key = `${kind}-${item.id}`;
    const currentPrice = kind === 'room' ? item.base_price : item.price;
    return (
      <tr key={key}>
        <td>{item.name}</td>
        <td>{kind === 'room' ? item.description || 'Loại phòng' : item.category || 'Dịch vụ'}</td>
        <td>{formatPrice(currentPrice)}</td>
        <td>
          <div className="admin-price-editor">
            <input
              type="number"
              className="form-control"
              min="1"
              max={MAX_PRICE}
              step="1"
              value={priceValues[key] ?? ''}
              aria-label={`Giá mới ${item.name}`}
              onChange={(event) => setPriceValues((current) => ({ ...current, [key]: event.target.value }))}
            />
            <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(savingPriceKey)} onClick={() => savePrice(kind, item)}>
              <Save size={14} aria-hidden="true" /> {savingPriceKey === key ? 'Đang lưu...' : 'Lưu'}
            </button>
          </div>
        </td>
        <td>{kind === 'service' && (item.is_available ? 'Đang bán' : 'Ngừng bán')}</td>
      </tr>
    );
  };

  const renderPricesTab = () => (
    <>
      <div className="page-header">
        <h2>Quản lý giá</h2>
        <p>Đơn giá mới chỉ áp dụng cho giao dịch tạo sau khi cập nhật.</p>
      </div>
      <h3 className="admin-section-heading">Loại phòng</h3>
      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead><tr><th>Tên</th><th>Loại</th><th>Giá hiện tại</th><th>Cập nhật giá (VND)</th><th /></tr></thead>
          <tbody>
            {roomTypes.map((item) => renderPriceRow('room', item))}
            {!loading && roomTypes.length === 0 && <tr><td colSpan="5" className="admin-empty">Chưa có loại phòng.</td></tr>}
          </tbody>
        </table>
      </div>
      <h3 className="admin-section-heading">Dịch vụ</h3>
      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead><tr><th>Tên</th><th>Danh mục</th><th>Giá hiện tại</th><th>Cập nhật giá (VND)</th><th>Trạng thái</th></tr></thead>
          <tbody>
            {services.map((item) => renderPriceRow('service', item))}
            {!loading && services.length === 0 && <tr><td colSpan="5" className="admin-empty">Chưa có dịch vụ.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );

  const renderAuditTab = () => (
    <>
      <div className="page-header">
        <h2>Nhật ký thao tác</h2>
        <p>Nhật ký chỉ đọc các thao tác quản trị và vận hành nhạy cảm.</p>
      </div>
      <div className="admin-filter-row admin-audit-filters">
        <label>Mã nhân viên
          <input className="form-control" type="number" min="1" value={auditFilters.actorId} onChange={(event) => setAuditFilters((current) => ({ ...current, actorId: event.target.value }))} />
        </label>
        <label>Thao tác
          <input className="form-control" value={auditFilters.action} onChange={(event) => setAuditFilters((current) => ({ ...current, action: event.target.value }))} placeholder="Ví dụ: UPDATE_ROOM_PRICE" />
        </label>
        <label>Từ ngày
          <input className="form-control" type="date" value={auditFilters.from} onChange={(event) => setAuditFilters((current) => ({ ...current, from: event.target.value }))} />
        </label>
        <label>Đến ngày
          <input className="form-control" type="date" value={auditFilters.to} onChange={(event) => setAuditFilters((current) => ({ ...current, to: event.target.value }))} />
        </label>
        <button type="button" className="btn btn-primary" onClick={() => {
          setAuditPage(1);
          setAuditQuery(auditFilters);
          setAuditRefresh((refresh) => refresh + 1);
        }}>Lọc</button>
      </div>
      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead><tr><th>Thời gian</th><th>Người thao tác</th><th>Thao tác</th><th>Đối tượng</th><th>Thay đổi</th><th>IP</th></tr></thead>
          <tbody>
            {auditLogs.map((entry) => (
              <tr key={entry.id}>
                <td>{formatDate(entry.created_at)}</td>
                <td>{entry.actor_id || '—'} ({entry.actor_role || '—'})</td>
                <td>{entry.action}</td>
                <td>{entry.entity_type} #{entry.entity_id || '—'}</td>
                <td className="admin-audit-values">
                  <small>Cũ: {entry.old_value ? JSON.stringify(entry.old_value) : '—'}</small>
                  <small>Mới: {entry.new_value ? JSON.stringify(entry.new_value) : '—'}</small>
                </td>
                <td>{entry.ip || '—'}</td>
              </tr>
            ))}
            {!loading && auditLogs.length === 0 && <tr><td colSpan="6" className="admin-empty">Chưa có bản ghi.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="admin-pagination">
        <span>{auditTotal} bản ghi</span>
        <div>
          <button type="button" className="btn btn-secondary btn-sm" disabled={auditPage <= 1} onClick={() => setAuditPage((page) => page - 1)}>Trước</button>
          <span> Trang {auditPage} </span>
          <button type="button" className="btn btn-secondary btn-sm" disabled={auditPage * 50 >= auditTotal} onClick={() => setAuditPage((page) => page + 1)}>Sau</button>
        </div>
      </div>
    </>
  );

  return (
    <div className="admin-management">
      <div className="admin-management-toolbar">
        <div className="admin-tabs" role="tablist" aria-label="Quản trị">
          {[
            ['staff', 'Nhân viên'],
            ['prices', 'Giá'],
            ['audit', 'Audit log'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              className={`admin-tab ${activeTab === id ? 'active' : ''}`}
              onClick={() => { setError(''); setActiveTab(id); }}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-secondary" onClick={refreshCurrentTab} aria-label="Tải lại dữ liệu">
          <RefreshCw size={15} aria-hidden="true" /> Tải lại
        </button>
      </div>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {loading && <div className="admin-loading" role="status">Đang tải dữ liệu...</div>}

      {activeTab === 'staff' && renderStaffTab()}
      {activeTab === 'prices' && renderPricesTab()}
      {activeTab === 'audit' && renderAuditTab()}

      {staffModal && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-content" role="dialog" aria-modal="true" aria-labelledby="staff-dialog-title">
            <div className="modal-header">
              <h3 id="staff-dialog-title">{staffModal.mode === 'create' ? 'Thêm nhân viên' : 'Sửa thông tin nhân viên'}</h3>
              <button type="button" className="btn-close" onClick={() => setStaffModal(null)} aria-label="Đóng">×</button>
            </div>
            <form onSubmit={submitStaff}>
              <div className="modal-body">
                {error && <div className="alert alert-danger" role="alert">{error}</div>}
                <div className="form-group">
                  <label htmlFor="staff-full-name">Họ tên</label>
                  <input id="staff-full-name" className="form-control" value={staffForm.full_name} minLength="2" maxLength="100" required onChange={(event) => setStaffForm((current) => ({ ...current, full_name: event.target.value }))} />
                </div>
                {staffModal.mode === 'create' && (
                  <div className="form-group">
                    <label htmlFor="staff-email">Email đăng nhập</label>
                    <input id="staff-email" type="email" className="form-control" value={staffForm.email} maxLength="100" required onChange={(event) => setStaffForm((current) => ({ ...current, email: event.target.value }))} />
                  </div>
                )}
                <div className="form-group">
                  <label htmlFor="staff-phone">Số điện thoại</label>
                  <input id="staff-phone" type="tel" className="form-control" value={staffForm.phone} onChange={(event) => setStaffForm((current) => ({ ...current, phone: event.target.value }))} />
                </div>
                <div className="form-group">
                  <label htmlFor="staff-role">Vai trò</label>
                  <select id="staff-role" className="form-control" value={staffForm.role} onChange={(event) => setStaffForm((current) => ({ ...current, role: event.target.value }))}>
                    <option value="Receptionist">Lễ tân</option>
                    <option value="Admin">Admin</option>
                  </select>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setStaffModal(null)} disabled={savingStaff}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={savingStaff}>{savingStaff ? 'Đang lưu...' : 'Lưu'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {temporaryPassword && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-content" role="dialog" aria-modal="true" aria-labelledby="temporary-password-title">
            <div className="modal-header">
              <h3 id="temporary-password-title">Mật khẩu tạm thời</h3>
              <button type="button" className="btn-close" aria-label="Đóng" onClick={() => setTemporaryPassword('')}>×</button>
            </div>
            <div className="modal-body">
              <p>Tài khoản: <strong>{temporaryPasswordUser}</strong></p>
              <p>Hãy gửi mật khẩu này cho nhân viên qua kênh an toàn. Mật khẩu sẽ không hiển thị lại.</p>
              <code className="admin-temp-password">{temporaryPassword}</code>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-primary" onClick={() => setTemporaryPassword('')}>Đã lưu an toàn</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
