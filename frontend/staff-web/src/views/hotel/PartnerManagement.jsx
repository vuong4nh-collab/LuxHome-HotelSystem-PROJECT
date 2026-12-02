import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api';

const EMPTY_PARTNER = {
  name: '',
  service_type: 'tour',
  contact_name: '',
  phone: '',
  email: '',
  cancel_policy: '',
  is_active: true,
};

const EMPTY_SERVICE = {
  partner_id: '',
  service_type: 'tour',
  title: '',
  description: '',
  city_name: 'Đà Nẵng',
  price_from: '',
  price_unit: 'người',
  image_url: '',
  is_active: true,
};

export default function PartnerManagement() {
  const [subTab, setSubTab] = useState('partners');
  const [partners, setPartners] = useState([]);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [partnerModal, setPartnerModal] = useState(null);
  const [partnerForm, setPartnerForm] = useState(EMPTY_PARTNER);
  const [serviceModal, setServiceModal] = useState(null);
  const [serviceForm, setServiceForm] = useState(EMPTY_SERVICE);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [pRes, sRes] = await Promise.all([
        api.get('/admin/partners'),
        api.get('/admin/services'),
      ]);
      setPartners(Array.isArray(pRes.data?.data) ? pRes.data.data : []);
      setServices(Array.isArray(sRes.data?.data) ? sRes.data.data : []);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tải dữ liệu đối tác & dịch vụ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openPartnerModal = (partner = null) => {
    setFormError('');
    if (partner) {
      setPartnerForm({
        name: partner.name || '',
        service_type: partner.service_type || 'tour',
        contact_name: partner.contact_name || '',
        phone: partner.phone || '',
        email: partner.email || '',
        cancel_policy: partner.cancel_policy || '',
        is_active: partner.is_active !== false,
      });
      setPartnerModal(partner);
    } else {
      setPartnerForm(EMPTY_PARTNER);
      setPartnerModal({ isNew: true });
    }
  };

  const handleSavePartner = async (e) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      if (partnerModal?.isNew) {
        await api.post('/admin/partners', partnerForm);
      } else {
        await api.put(`/admin/partners/${partnerModal.id}`, partnerForm);
      }
      setPartnerModal(null);
      await loadData();
    } catch (err) {
      setFormError(err.response?.data?.message || 'Không thể lưu đối tác.');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePartnerActive = async (partner) => {
    try {
      await api.patch(`/admin/partners/${partner.id}`, { is_active: !partner.is_active });
      await loadData();
    } catch (err) {
      window.alert(err.response?.data?.message || 'Không thể cập nhật trạng thái đối tác.');
    }
  };

  const openServiceModal = (service = null) => {
    setFormError('');
    if (service) {
      setServiceForm({
        partner_id: String(service.partner_id || ''),
        service_type: service.service_type || 'tour',
        title: service.title || '',
        description: service.description || '',
        city_name: service.city_name || '',
        price_from: String(service.price_from ?? ''),
        price_unit: service.price_unit || 'người',
        image_url: service.image_url || '',
        is_active: service.is_active !== false,
      });
      setServiceModal(service);
    } else {
      const firstPartner = partners[0];
      setServiceForm({
        ...EMPTY_SERVICE,
        partner_id: firstPartner ? String(firstPartner.id) : '',
        service_type: firstPartner?.service_type || 'tour',
        price_unit: firstPartner?.service_type === 'car' ? 'ngày' : 'người',
      });
      setServiceModal({ isNew: true });
    }
  };

  const handleSaveService = async (e) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const payload = {
        ...serviceForm,
        partner_id: Number(serviceForm.partner_id),
        price_from: Number(serviceForm.price_from || 0),
      };
      if (serviceModal?.isNew) {
        await api.post('/admin/services', payload);
      } else {
        await api.put(`/admin/services/${serviceModal.id}`, payload);
      }
      setServiceModal(null);
      await loadData();
    } catch (err) {
      setFormError(err.response?.data?.message || 'Không thể lưu dịch vụ.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleServiceActive = async (svc) => {
    try {
      await api.patch(`/admin/services/${svc.id}`, { is_active: !svc.is_active });
      await loadData();
    } catch (err) {
      window.alert(err.response?.data?.message || 'Không thể cập nhật trạng thái dịch vụ.');
    }
  };

  return (
    <div className="tab-services">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2>Quản Lý Đối Tác &amp; Dịch Vụ Tour/Xe</h2>
          <p>Quản trị danh sách đối tác ngoài và các gói tour du lịch / thuê xe hiển thị trên Customer PWA</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => (subTab === 'partners' ? openPartnerModal() : openServiceModal())}
            disabled={subTab === 'services' && partners.length === 0}
          >
            + {subTab === 'partners' ? 'Thêm đối tác' : 'Thêm dịch vụ'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button
          type="button"
          className={`filter-badge ${subTab === 'partners' ? 'active' : ''}`}
          style={{ cursor: 'pointer', border: '1px solid #cbd5e1', background: subTab === 'partners' ? undefined : '#fff' }}
          onClick={() => setSubTab('partners')}
        >
          Đối tác ({partners.length})
        </button>
        <button
          type="button"
          className={`filter-badge ${subTab === 'services' ? 'active' : ''}`}
          style={{ cursor: 'pointer', border: '1px solid #cbd5e1', background: subTab === 'services' ? undefined : '#fff' }}
          onClick={() => setSubTab('services')}
        >
          Dịch vụ Tour &amp; Xe ({services.length})
        </button>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="panel" style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>
          Đang tải dữ liệu...
        </div>
      ) : subTab === 'partners' ? (
        <div className="panel">
          <table className="custom-table">
            <thead>
              <tr>
                <th>Đối tác</th>
                <th>Loại</th>
                <th>Người liên hệ</th>
                <th>SĐT / Email</th>
                <th>Chính sách hủy</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {partners.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.name}</strong></td>
                  <td><span className="room-pill">{p.service_type === 'car' ? '🚗 Thuê xe' : '🧭 Tour'}</span></td>
                  <td>{p.contact_name || '—'}</td>
                  <td>
                    <div>{p.phone || '—'}</div>
                    <div style={{ fontSize: 12, color: '#64748b' }}>{p.email || '—'}</div>
                  </td>
                  <td style={{ maxWidth: 260, fontSize: 12, color: '#475569' }}>{p.cancel_policy || '—'}</td>
                  <td>
                    <span className={`status-badge ${p.is_active ? 'confirmed' : 'maintenance'}`}>
                      {p.is_active ? 'Đang hoạt động' : 'Đã ẩn'}
                    </span>
                  </td>
                  <td style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => openPartnerModal(p)}>
                      Sửa
                    </button>
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => handleTogglePartnerActive(p)}>
                      {p.is_active ? 'Tắt' : 'Bật'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="panel">
          <table className="custom-table">
            <thead>
              <tr>
                <th>Dịch vụ</th>
                <th>Loại</th>
                <th>Đối tác</th>
                <th>Thành phố</th>
                <th>Giá từ</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {services.map((s) => (
                <tr key={s.id}>
                  <td>
                    <strong>{s.title}</strong>
                    <div style={{ fontSize: 12, color: '#64748b', maxWidth: 280 }}>{s.description}</div>
                  </td>
                  <td><span className="room-pill">{s.service_type === 'car' ? '🚗 Xe' : '🧭 Tour'}</span></td>
                  <td>{s.partner?.name || '—'}</td>
                  <td>{s.city_name || '—'}</td>
                  <td>
                    <strong>{Number(s.price_from || 0).toLocaleString('vi-VN')} đ</strong>/{s.price_unit}
                  </td>
                  <td>
                    <span className={`status-badge ${s.is_active ? 'confirmed' : 'maintenance'}`}>
                      {s.is_active ? 'Hiển thị' : 'Đã ẩn'}
                    </span>
                  </td>
                  <td style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => openServiceModal(s)}>
                      Sửa
                    </button>
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => handleToggleServiceActive(s)}>
                      {s.is_active ? 'Ẩn' : 'Hiện'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Partner Modal */}
      {partnerModal && (
        <div className="modal-backdrop" onClick={() => !saving && setPartnerModal(null)}>
          <div className="modal-content" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{partnerModal.isNew ? 'Thêm đối tác mới' : `Cập nhật đối tác: ${partnerModal.name}`}</h3>
              <button type="button" className="btn-close" onClick={() => !saving && setPartnerModal(null)}>✕</button>
            </div>
            <form onSubmit={handleSavePartner}>
              <div className="modal-body">
                {formError && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{formError}</div>}
                <div className="form-group">
                  <label>Tên đối tác *</label>
                  <input
                    type="text"
                    className="form-control"
                    value={partnerForm.name}
                    onChange={(e) => setPartnerForm({ ...partnerForm, name: e.target.value })}
                    required
                  />
                </div>
                <div className="grid-2col">
                  <div className="form-group">
                    <label>Loại dịch vụ *</label>
                    <select
                      className="form-control"
                      value={partnerForm.service_type}
                      onChange={(e) => setPartnerForm({ ...partnerForm, service_type: e.target.value })}
                    >
                      <option value="tour">Tour du lịch</option>
                      <option value="car">Thuê xe</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Người liên hệ</label>
                    <input
                      type="text"
                      className="form-control"
                      value={partnerForm.contact_name}
                      onChange={(e) => setPartnerForm({ ...partnerForm, contact_name: e.target.value })}
                    />
                  </div>
                </div>
                <div className="grid-2col">
                  <div className="form-group">
                    <label>Số điện thoại</label>
                    <input
                      type="tel"
                      className="form-control"
                      value={partnerForm.phone}
                      onChange={(e) => setPartnerForm({ ...partnerForm, phone: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label>Email</label>
                    <input
                      type="email"
                      className="form-control"
                      value={partnerForm.email}
                      onChange={(e) => setPartnerForm({ ...partnerForm, email: e.target.value })}
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label>Chính sách hủy</label>
                  <textarea
                    className="form-control"
                    rows={3}
                    value={partnerForm.cancel_policy}
                    onChange={(e) => setPartnerForm({ ...partnerForm, cancel_policy: e.target.value })}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setPartnerModal(null)} disabled={saving}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Đang lưu...' : 'Lưu đối tác'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Service Modal */}
      {serviceModal && (
        <div className="modal-backdrop" onClick={() => !saving && setServiceModal(null)}>
          <div className="modal-content" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{serviceModal.isNew ? 'Thêm dịch vụ Tour / Xe' : 'Cập nhật dịch vụ'}</h3>
              <button type="button" className="btn-close" onClick={() => !saving && setServiceModal(null)}>✕</button>
            </div>
            <form onSubmit={handleSaveService}>
              <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
                {formError && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{formError}</div>}
                <div className="grid-2col">
                  <div className="form-group">
                    <label>Đối tác *</label>
                    <select
                      className="form-control"
                      value={serviceForm.partner_id}
                      onChange={(e) => {
                        const chosen = partners.find((p) => String(p.id) === e.target.value);
                        setServiceForm({
                          ...serviceForm,
                          partner_id: e.target.value,
                          service_type: chosen?.service_type || serviceForm.service_type,
                          price_unit: chosen?.service_type === 'car' ? 'ngày' : 'người',
                        });
                      }}
                      required
                    >
                      {partners.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.service_type === 'car' ? 'Thuê xe' : 'Tour'})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Thành phố / Điểm đến</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Đà Nẵng, Phú Quốc..."
                      value={serviceForm.city_name}
                      onChange={(e) => setServiceForm({ ...serviceForm, city_name: e.target.value })}
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label>Tên dịch vụ *</label>
                  <input
                    type="text"
                    className="form-control"
                    value={serviceForm.title}
                    onChange={(e) => setServiceForm({ ...serviceForm, title: e.target.value })}
                    required
                  />
                </div>
                <div className="grid-2col">
                  <div className="form-group">
                    <label>Giá tham khảo "Từ ..." (VNĐ) *</label>
                    <input
                      type="number"
                      min="0"
                      className="form-control"
                      value={serviceForm.price_from}
                      onChange={(e) => setServiceForm({ ...serviceForm, price_from: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Đơn vị tính *</label>
                    <select
                      className="form-control"
                      value={serviceForm.price_unit}
                      onChange={(e) => setServiceForm({ ...serviceForm, price_unit: e.target.value })}
                    >
                      <option value="người">người</option>
                      <option value="ngày">ngày</option>
                      <option value="chuyến">chuyến</option>
                    </select>
                  </div>
                </div>
                <div className="form-group">
                  <label>URL hình ảnh</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="https://..."
                    value={serviceForm.image_url}
                    onChange={(e) => setServiceForm({ ...serviceForm, image_url: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>Mô tả chi tiết</label>
                  <textarea
                    className="form-control"
                    rows={3}
                    value={serviceForm.description}
                    onChange={(e) => setServiceForm({ ...serviceForm, description: e.target.value })}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setServiceModal(null)} disabled={saving}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Đang lưu...' : 'Lưu dịch vụ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
