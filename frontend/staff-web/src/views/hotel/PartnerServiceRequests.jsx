import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api';

const STATUS_FILTERS = [
  { id: '', label: 'Tất cả' },
  { id: 'requested', label: 'Chờ xác nhận' },
  { id: 'confirmed', label: 'Đã xác nhận' },
  { id: 'completed', label: 'Hoàn tất' },
  { id: 'rejected', label: 'Từ chối' },
  { id: 'cancelled', label: 'Đã hủy' },
];

const TYPE_FILTERS = [
  { id: '', label: 'Tour & Xe' },
  { id: 'tour', label: 'Tour du lịch' },
  { id: 'car', label: 'Thuê xe' },
];

const STATUS_META = {
  requested: { label: 'Chờ xác nhận', badgeClass: 'pending' },
  confirmed: { label: 'Đã xác nhận', badgeClass: 'confirmed' },
  completed: { label: 'Hoàn tất', badgeClass: 'completed' },
  rejected: { label: 'Từ chối', badgeClass: 'maintenance' },
  cancelled: { label: 'Đã hủy', badgeClass: 'maintenance' },
};

const formatDateTime = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('vi-VN', { hour12: false });
};

export default function PartnerServiceRequests({ onPendingCountChange }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [selectedReq, setSelectedReq] = useState(null);
  const [staffNote, setStaffNote] = useState('');
  const [actionError, setActionError] = useState('');
  const [saving, setSaving] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      if (typeFilter) params.type = typeFilter;
      const { data } = await api.get('/staff/service-requests', { params });
      const rows = Array.isArray(data?.data) ? data.data : [];
      setRequests(rows);
      if (onPendingCountChange && !statusFilter && !typeFilter) {
        onPendingCountChange(rows.filter((r) => r.status === 'requested').length);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tải danh sách yêu cầu Tour & Thuê xe.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter, onPendingCountChange]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const openDetail = (reqItem) => {
    setSelectedReq(reqItem);
    setStaffNote(reqItem.staff_note || '');
    setActionError('');
  };

  const handleStatusUpdate = async (nextStatus) => {
    if (!selectedReq) return;
    setActionError('');
    if (nextStatus === 'rejected' && !staffNote.trim()) {
      setActionError('Vui lòng nhập lý do từ chối vào ô Ghi chú để thông báo cho khách.');
      return;
    }

    setSaving(true);
    try {
      await api.patch(`/staff/service-requests/${selectedReq.id}/status`, {
        status: nextStatus,
        staff_note: staffNote.trim(),
      });
      setSelectedReq(null);
      await loadRequests();
    } catch (err) {
      setActionError(err.response?.data?.message || 'Không thể cập nhật trạng thái yêu cầu.');
    } finally {
      setSaving(false);
    }
  };

  const requestedCount = requests.filter((r) => r.status === 'requested').length;

  return (
    <div className="tab-services">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2>Yêu Cầu Tour &amp; Thuê Xe (Đối Tác)</h2>
          <p>Tiếp nhận yêu cầu khách hàng, liên hệ đối tác xác nhận lịch trống/giá và cập nhật trạng thái</p>
        </div>
        <button type="button" className="btn btn-outline" onClick={loadRequests} disabled={loading}>
          {loading ? 'Đang tải...' : 'Làm mới'}
        </button>
      </div>

      {/* Filter Bar */}
      <div className="panel" style={{ marginBottom: 16, padding: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {STATUS_FILTERS.map((st) => (
              <button
                key={st.id || 'all'}
                type="button"
                className={`filter-badge ${statusFilter === st.id ? 'active' : ''}`}
                style={{ cursor: 'pointer', border: '1px solid #cbd5e1', background: statusFilter === st.id ? undefined : '#fff' }}
                onClick={() => setStatusFilter(st.id)}
              >
                {st.label}
                {st.id === 'requested' && requestedCount > 0 ? ` (${requestedCount})` : ''}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            {TYPE_FILTERS.map((tp) => (
              <button
                key={tp.id || 'all-type'}
                type="button"
                className={`filter-badge ${typeFilter === tp.id ? 'active' : ''}`}
                style={{ cursor: 'pointer', border: '1px solid #cbd5e1', background: typeFilter === tp.id ? undefined : '#fff' }}
                onClick={() => setTypeFilter(tp.id)}
              >
                {tp.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      <div className="panel">
        {loading ? (
          <div style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>Đang tải yêu cầu...</div>
        ) : requests.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>
            Chưa có yêu cầu Tour / Thuê xe nào phù hợp bộ lọc.
          </div>
        ) : (
          <table className="custom-table">
            <thead>
              <tr>
                <th>Mã YC</th>
                <th>Loại</th>
                <th>Dịch Vụ &amp; Lịch Trình</th>
                <th>Khách Hàng</th>
                <th>Đối Tác Liên Hệ</th>
                <th>Trạng Thái</th>
                <th>Xử Lý</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((sr) => {
                const meta = STATUS_META[sr.status] || { label: sr.status, badgeClass: 'pending' };
                const isNew = sr.status === 'requested';
                return (
                  <tr
                    key={sr.id}
                    style={isNew ? { backgroundColor: '#fffbeb' } : undefined}
                  >
                    <td>
                      <strong>#SR-{sr.id}</strong>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{sr.order?.order_code}</div>
                      <div style={{ fontSize: 11, color: '#94a3b8' }}>{formatDateTime(sr.created_at)}</div>
                    </td>
                    <td>
                      <span className="room-pill">
                        {sr.service?.service_type === 'car' ? '🚗 Thuê xe' : '🧭 Tour'}
                      </span>
                    </td>
                    <td>
                      <strong>{sr.service?.title || '—'}</strong>
                      <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                        Bắt đầu: {formatDateTime(sr.start_at)}
                        {sr.end_at ? ` → ${formatDateTime(sr.end_at)}` : ''}
                      </div>
                      <div style={{ fontSize: 12, color: '#64748b' }}>
                        {sr.people_count ? `${sr.people_count} người · ` : ''}
                        {sr.pickup_location ? `Đón: ${sr.pickup_location}` : ''}
                      </div>
                    </td>
                    <td>
                      <strong>{sr.order?.contact_name || '—'}</strong>
                      <div style={{ fontSize: 12, color: '#475569' }}>{sr.order?.contact_phone || '—'}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{sr.order?.contact_email || '—'}</div>
                    </td>
                    <td>
                      <strong>{sr.partner?.name || '—'}</strong>
                      <div style={{ fontSize: 12, color: '#475569' }}>{sr.partner?.phone || '—'}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{sr.partner?.email || '—'}</div>
                    </td>
                    <td>
                      <span className={`status-badge ${meta.badgeClass}`}>{meta.label}</span>
                      {sr.staff_note && (
                        <div style={{ fontSize: 11, color: '#64748b', marginTop: 4, maxWidth: 180 }}>
                          {sr.staff_note}
                        </div>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => openDetail(sr)}
                      >
                        {isNew ? 'Xác nhận / Xử lý' : 'Chi tiết'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Modal xử lý chi tiết */}
      {selectedReq && (
        <div className="modal-backdrop" onClick={() => !saving && setSelectedReq(null)}>
          <div className="modal-content" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                Xử lý yêu cầu #SR-{selectedReq.id} ({selectedReq.order?.order_code})
              </h3>
              <button
                type="button"
                className="btn-close"
                onClick={() => !saving && setSelectedReq(null)}
              >
                ✕
              </button>
            </div>

            <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
              {actionError && (
                <div className="alert alert-danger" role="alert" style={{ marginBottom: 12 }}>
                  {actionError}
                </div>
              )}

              <div className="grid-2col" style={{ gap: 12, marginBottom: 14 }}>
                <div style={{ padding: 12, background: '#f8fafc', borderRadius: 8 }}>
                  <div style={{ fontSize: 12, color: '#64748b', fontWeight: 700, marginBottom: 4 }}>KHÁCH HÀNG</div>
                  <div><strong>{selectedReq.order?.contact_name}</strong></div>
                  <div style={{ fontSize: 13 }}>SĐT: {selectedReq.order?.contact_phone}</div>
                  <div style={{ fontSize: 13 }}>Email: {selectedReq.order?.contact_email}</div>
                </div>
                <div style={{ padding: 12, background: '#f8fafc', borderRadius: 8 }}>
                  <div style={{ fontSize: 12, color: '#64748b', fontWeight: 700, marginBottom: 4 }}>ĐỐI TÁC CUNG CẤP</div>
                  <div><strong>{selectedReq.partner?.name}</strong></div>
                  <div style={{ fontSize: 13 }}>Liên hệ: {selectedReq.partner?.contact_name || '—'} · {selectedReq.partner?.phone || '—'}</div>
                  <div style={{ fontSize: 13 }}>Email: {selectedReq.partner?.email || '—'}</div>
                </div>
              </div>

              <div style={{ padding: 12, background: '#f0fdfa', borderRadius: 8, marginBottom: 14 }}>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>
                  {selectedReq.service?.title} ({selectedReq.service?.service_type === 'car' ? 'Thuê xe' : 'Tour'})
                </div>
                <div style={{ fontSize: 13 }}>
                  Thời gian: <strong>{formatDateTime(selectedReq.start_at)}</strong>
                  {selectedReq.end_at ? ` → ${formatDateTime(selectedReq.end_at)}` : ''}
                </div>
                {selectedReq.people_count && (
                  <div style={{ fontSize: 13 }}>Số người: <strong>{selectedReq.people_count}</strong></div>
                )}
                {selectedReq.pickup_location && (
                  <div style={{ fontSize: 13 }}>Địa điểm đón/nhận: <strong>{selectedReq.pickup_location}</strong></div>
                )}
                <div style={{ fontSize: 13 }}>
                  Giá tham khảo: <strong>Từ {Number(selectedReq.service?.price_from || 0).toLocaleString('vi-VN')} đ/{selectedReq.service?.price_unit}</strong> (khách trả trực tiếp đối tác)
                </div>
                {selectedReq.customer_note && (
                  <div style={{ fontSize: 13, marginTop: 6 }}>
                    <strong>Ghi chú của khách:</strong> {selectedReq.customer_note}
                  </div>
                )}
                {selectedReq.partner?.cancel_policy && (
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 6 }}>
                    <strong>Chính sách hủy:</strong> {selectedReq.partner.cancel_policy}
                  </div>
                )}
              </div>

              <div className="form-group">
                <label>Ghi chú nội bộ / Lý do từ chối (bắt buộc nếu Từ chối)</label>
                <textarea
                  className="form-control"
                  rows={3}
                  placeholder="VD: Đối tác đã xác nhận xe biển số 43A-xxx giao lúc 09:00 / Hoặc lý do hết chỗ..."
                  value={staffNote}
                  onChange={(e) => setStaffNote(e.target.value)}
                  disabled={['rejected', 'cancelled', 'completed'].includes(selectedReq.status)}
                />
              </div>
            </div>

            <div className="modal-footer" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setSelectedReq(null)}
                disabled={saving}
              >
                Đóng
              </button>

              {selectedReq.status === 'requested' && (
                <>
                  <button
                    type="button"
                    className="btn"
                    style={{ background: '#dc2626', color: '#fff', borderColor: '#dc2626' }}
                    onClick={() => handleStatusUpdate('rejected')}
                    disabled={saving}
                  >
                    Từ chối
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => handleStatusUpdate('cancelled')}
                    disabled={saving}
                  >
                    Hủy yêu cầu
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleStatusUpdate('confirmed')}
                    disabled={saving}
                  >
                    {saving ? 'Đang lưu...' : 'Xác nhận với đối tác'}
                  </button>
                </>
              )}

              {selectedReq.status === 'confirmed' && (
                <>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => handleStatusUpdate('cancelled')}
                    disabled={saving}
                  >
                    Hủy yêu cầu
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleStatusUpdate('completed')}
                    disabled={saving}
                  >
                    {saving ? 'Đang lưu...' : 'Đánh dấu hoàn tất'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
