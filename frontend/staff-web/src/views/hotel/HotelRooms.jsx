import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, X, BedDouble } from 'lucide-react';
import api from '../../api';

const EMPTY_FORM = {
  room_number: '',
  floor: '',
  room_type_id: '',
  status: 'Available',
  description: '',
};

export default function HotelRooms({ onUpdateRoomStatus }) {
  // Lấy user từ localStorage để kiểm tra role
  const user = JSON.parse(localStorage.getItem('luxstay_user') || '{}');
  const isAdmin = user?.role === 'Admin';

  const [rooms, setRooms] = useState([]);
  const [roomTypes, setRoomTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingRoom, setEditingRoom] = useState(null); // null = tạo mới
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Delete confirm
  const [deletingId, setDeletingId] = useState(null);

  // Load phòng từ API
  const loadRooms = useCallback(async () => {
    try {
      const res = await api.get('/rooms');
      const data = res.data?.data || [];
      setRooms(data.map(r => ({
        id: r.id,
        roomNumber: r.room_number,
        type: r.roomType?.name || '—',
        room_type_id: r.room_type_id,
        price: Number(r.roomType?.base_price || 0),
        status: r.status,
        floor: r.floor,
        housekeeper: '',
      })));
    } catch {
      // fallback: giữ nguyên nếu API lỗi
    } finally {
      setLoading(false);
    }
  }, []);

  // Load loại phòng (chỉ cần cho Admin)
  const loadRoomTypes = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await api.get('/rooms/types');
      setRoomTypes(res.data?.data || []);
    } catch { /* silent */ }
  }, [isAdmin]);

  useEffect(() => {
    loadRooms();
    loadRoomTypes();
  }, [loadRooms, loadRoomTypes]);

  // Đổi trạng thái phòng (gọi API + cập nhật local)
  const handleStatusChange = async (roomId, newStatus) => {
    try {
      await api.patch(`/rooms/${roomId}/status`, { status: newStatus });
      setRooms(prev => prev.map(r => r.id === roomId ? { ...r, status: newStatus } : r));
      onUpdateRoomStatus?.(roomId, newStatus);
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể cập nhật trạng thái');
    }
  };

  // Mở modal thêm mới
  const openAddModal = () => {
    setEditingRoom(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setShowModal(true);
  };

  // Mở modal chỉnh sửa
  const openEditModal = (room) => {
    setEditingRoom(room);
    setForm({
      room_number: room.roomNumber,
      floor: String(room.floor),
      room_type_id: String(room.room_type_id || ''),
      status: room.status,
      description: '',
    });
    setFormError('');
    setShowModal(true);
  };

  // Lưu (tạo hoặc cập nhật)
  const handleSave = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!form.room_number.trim()) { setFormError('Vui lòng nhập số phòng.'); return; }
    if (!form.floor) { setFormError('Vui lòng nhập tầng.'); return; }
    if (!form.room_type_id) { setFormError('Vui lòng chọn loại phòng.'); return; }

    setSaving(true);
    try {
      const payload = {
        room_number: form.room_number.trim(),
        floor: parseInt(form.floor),
        room_type_id: parseInt(form.room_type_id),
        status: form.status,
        ...(form.description && { description: form.description }),
      };

      if (editingRoom) {
        await api.put(`/rooms/${editingRoom.id}`, payload);
      } else {
        await api.post('/rooms', payload);
      }

      await loadRooms();
      setShowModal(false);
    } catch (err) {
      setFormError(err.response?.data?.message || 'Có lỗi xảy ra, vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  // Xóa phòng
  const handleDelete = async (roomId) => {
    setDeletingId(roomId);
    try {
      await api.delete(`/rooms/${roomId}`);
      setRooms(prev => prev.filter(r => r.id !== roomId));
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể xóa phòng.');
    } finally {
      setDeletingId(null);
    }
  };

  // Filter
  const filtered = filterStatus === 'all' ? rooms : rooms.filter(r => r.status === filterStatus);

  const statusFilters = [
    { key: 'all', label: `Tất cả (${rooms.length})`, cls: 'active' },
    { key: 'Available', label: `Trống (${rooms.filter(r => r.status === 'Available').length})`, cls: 'green' },
    { key: 'Occupied', label: `Có Khách (${rooms.filter(r => r.status === 'Occupied').length})`, cls: 'blue' },
    { key: 'Dirty', label: `Cần Dọn (${rooms.filter(r => r.status === 'Dirty').length})`, cls: 'yellow' },
    { key: 'Maintenance', label: `Bảo Trì (${rooms.filter(r => r.status === 'Maintenance').length})`, cls: 'red' },
  ];

  return (
    <div className="tab-rooms">
      {/* ── Header ── */}
      <div
        className="page-header"
        style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}
      >
        <div>
          <h2>Sơ Đồ Phòng &amp; Quản Lý Phòng</h2>
          <div className="filters" style={{ marginTop: 8 }}>
            {statusFilters.map(f => (
              <span
                key={f.key}
                className={`filter-badge ${filterStatus === f.key ? f.cls : ''}`}
                style={{ cursor: 'pointer', opacity: filterStatus === f.key ? 1 : 0.55 }}
                onClick={() => setFilterStatus(f.key)}
              >
                {f.label}
              </span>
            ))}
          </div>
        </div>

        {/* Nút Thêm Phòng — chỉ hiện với Admin */}
        {isAdmin && (
          <button
            className="btn btn-primary"
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              backgroundColor: '#321fdb', color: '#fff', border: 'none',
              borderRadius: 6, padding: '8px 16px', fontWeight: 600, fontSize: 14,
            }}
            onClick={openAddModal}
          >
            <Plus size={16} /> Thêm Phòng
          </button>
        )}
      </div>

      {/* ── Grid phòng ── */}
      {loading ? (
        <div style={{ padding: 40, textAlign: 'center', color: '#768192' }}>Đang tải danh sách phòng…</div>
      ) : filtered.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: '#768192' }}>Không có phòng nào.</div>
      ) : (
        <div className="room-grid">
          {filtered.map(room => (
            <div key={room.id} className={`room-card border-${room.status.toLowerCase()}`}>
              <div className="room-card-header">
                <h3>Phòng {room.roomNumber}</h3>
                <span className={`status-tag ${room.status.toLowerCase()}`}>{room.status}</span>
              </div>
              <div className="room-card-body">
                <p className="room-type">{room.type}</p>
                <p className="room-price">{room.price.toLocaleString('vi-VN')} đ / đêm</p>
                <p className="room-floor">Tầng {room.floor}</p>
                {room.housekeeper && <p className="room-hk">🧹 HK: {room.housekeeper}</p>}
              </div>
              <div className="room-card-footer" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <select
                  className="form-control-sm"
                  style={{ flex: 1 }}
                  value={room.status}
                  onChange={(e) => handleStatusChange(room.id, e.target.value)}
                >
                  <option value="Available">Available (Trống)</option>
                  <option value="Occupied">Occupied (Có khách)</option>
                  <option value="Dirty">Dirty (Cần dọn)</option>
                  <option value="Reserved">Reserved (Đã đặt)</option>
                  <option value="Maintenance">Maintenance (Bảo trì)</option>
                </select>

                {/* Nút Sửa & Xóa chỉ Admin */}
                {isAdmin && (
                  <>
                    <button
                      title="Chỉnh sửa phòng"
                      style={{ padding: '4px 8px', borderRadius: 4, background: '#ebedef', border: 'none', cursor: 'pointer', color: '#321fdb' }}
                      onClick={() => openEditModal(room)}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      title="Xóa phòng"
                      style={{ padding: '4px 8px', borderRadius: 4, background: '#ebedef', border: 'none', cursor: 'pointer', color: '#e55353' }}
                      disabled={deletingId === room.id}
                      onClick={() => {
                        if (window.confirm(`Xóa phòng ${room.roomNumber}? Thao tác này không thể hoàn tác.`)) {
                          handleDelete(room.id);
                        }
                      }}
                    >
                      {deletingId === room.id ? '…' : <Trash2 size={14} />}
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Modal Thêm / Sửa Phòng ── */}
      {showModal && (
        <div className="modal-backdrop">
          <div className="modal-content" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <BedDouble size={18} />
                {editingRoom ? `Chỉnh Sửa Phòng ${editingRoom.roomNumber}` : 'Thêm Phòng Mới'}
              </h3>
              <button className="btn-close" onClick={() => setShowModal(false)}><X size={16} /></button>
            </div>

            <form onSubmit={handleSave}>
              <div className="modal-body">
                {formError && <div className="alert alert-danger">{formError}</div>}

                <div className="grid-2col">
                  <div className="form-group">
                    <label>Số phòng <span style={{ color: 'red' }}>*</span></label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="VD: 101, 202A"
                      value={form.room_number}
                      onChange={e => setForm({ ...form, room_number: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Tầng <span style={{ color: 'red' }}>*</span></label>
                    <input
                      type="number"
                      className="form-control"
                      placeholder="VD: 1, 2, 3"
                      min={1}
                      max={99}
                      value={form.floor}
                      onChange={e => setForm({ ...form, floor: e.target.value })}
                      required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label>Loại phòng <span style={{ color: 'red' }}>*</span></label>
                  {roomTypes.length === 0 ? (
                    <div style={{ fontSize: 13, color: '#768192', padding: '8px 0' }}>
                      Chưa có loại phòng nào. Vui lòng tạo loại phòng trước qua API <code>POST /api/rooms/types</code>.
                    </div>
                  ) : (
                    <select
                      className="form-control"
                      value={form.room_type_id}
                      onChange={e => setForm({ ...form, room_type_id: e.target.value })}
                      required
                    >
                      <option value="">— Chọn loại phòng —</option>
                      {roomTypes.map(t => (
                        <option key={t.id} value={t.id}>
                          {t.name} — {Number(t.base_price).toLocaleString('vi-VN')} đ/đêm
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="form-group">
                  <label>Trạng thái ban đầu</label>
                  <select
                    className="form-control"
                    value={form.status}
                    onChange={e => setForm({ ...form, status: e.target.value })}
                  >
                    <option value="Available">Available (Trống)</option>
                    <option value="Maintenance">Maintenance (Bảo trì)</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Ghi chú</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Mô tả thêm (tùy chọn)"
                    value={form.description}
                    onChange={e => setForm({ ...form, description: e.target.value })}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setShowModal(false)}
                  disabled={saving}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ backgroundColor: '#321fdb', borderColor: '#321fdb', color: '#fff' }}
                  disabled={saving}
                >
                  {saving ? 'Đang lưu…' : editingRoom ? 'Cập Nhật Phòng' : 'Thêm Phòng'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
