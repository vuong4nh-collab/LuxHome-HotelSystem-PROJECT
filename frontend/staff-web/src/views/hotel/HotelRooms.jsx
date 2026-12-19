import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  X,
  BedDouble,
  Image as ImageIcon,
  Upload,
  RotateCcw,
  MapPin,
  Building2,
  ChevronDown,
  ChevronRight,
  Search,
} from 'lucide-react';
import api from '../../api';

const EMPTY_FORM = {
  room_number: '',
  floor: '',
  room_type_id: '',
  hotel_branch_id: '',
  status: 'Available',
  description: '',
  image_url: '',
};

const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;
const STATUS_OPTIONS = [
  { value: 'Available', label: 'Available (Trống)' },
  { value: 'Occupied', label: 'Occupied (Có khách)' },
  { value: 'Dirty', label: 'Dirty (Cần dọn)' },
  { value: 'Cleaning', label: 'Cleaning (Đang dọn)' },
  { value: 'Reserved', label: 'Reserved (Đã đặt)' },
  { value: 'Maintenance', label: 'Maintenance (Bảo trì)' },
];

const compareRooms = (a, b) => {
  if (a.floor !== b.floor) return (a.floor || 0) - (b.floor || 0);
  return String(a.roomNumber || '').localeCompare(String(b.roomNumber || ''), 'vi', { numeric: true });
};

export default function HotelRooms({ onUpdateRoomStatus }) {
  const user = JSON.parse(localStorage.getItem('luxstay_user') || '{}');
  const isAdmin = user?.role === 'Admin';

  const [rooms, setRooms] = useState([]);
  const [roomTypes, setRoomTypes] = useState([]);
  const [loading, setLoading] = useState(true);

  // Hierarchical filters: Địa điểm (city) -> Khách sạn (hotel branch) -> Trạng thái / Từ khóa
  const [selectedCity, setSelectedCity] = useState('');
  const [selectedBranchId, setSelectedBranchId] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [collapsedBranches, setCollapsedBranches] = useState({});

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingRoom, setEditingRoom] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const [thumbPreviewError, setThumbPreviewError] = useState(false);
  const fileInputRef = useRef(null);

  // Delete confirm
  const [deletingId, setDeletingId] = useState(null);

  const loadRooms = useCallback(async () => {
    try {
      const res = await api.get('/rooms');
      const data = res.data?.data || [];
      setRooms(data.map((r) => {
        const cityName = r.branch?.hotel?.cityDetails?.name
          || r.branch?.hotel?.city
          || r.branch?.city
          || 'Khác';
        const hotelName = r.branch?.hotel?.name
          || r.branch?.name
          || `Khách sạn #${r.hotel_branch_id}`;
        const branchName = r.branch?.name || '';
        const address = r.branch?.address || r.branch?.hotel?.address || '';

        return {
          id: r.id,
          roomNumber: r.room_number,
          type: r.roomType?.name || '—',
          room_type_id: r.room_type_id,
          price: Number(r.roomType?.base_price || 0),
          status: r.status,
          floor: r.floor,
          description: r.description || '',
          image_url: r.image_url || '',
          roomTypeImageUrl: r.roomType?.image_url || '',
          branchId: r.hotel_branch_id,
          branchName,
          hotelId: r.branch?.hotel?.id || null,
          hotelName,
          cityName,
          address,
          housekeeper: '',
        };
      }));
    } catch {
      // giữ nguyên danh sách hiện tại nếu API lỗi tạm thời
    } finally {
      setLoading(false);
    }
  }, []);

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

  // Danh sách địa điểm (thành phố) và số lượng phòng/khách sạn trong từng địa điểm
  const cityGroups = useMemo(() => {
    const map = new Map();
    rooms.forEach((room) => {
      if (!map.has(room.cityName)) {
        map.set(room.cityName, { city: room.cityName, rooms: [], branchIds: new Set() });
      }
      const entry = map.get(room.cityName);
      entry.rooms.push(room);
      entry.branchIds.add(room.branchId);
    });
    return Array.from(map.values())
      .map((entry) => ({
        city: entry.city,
        roomCount: entry.rooms.length,
        hotelCount: entry.branchIds.size,
      }))
      .sort((a, b) => b.roomCount - a.roomCount || a.city.localeCompare(b.city, 'vi'));
  }, [rooms]);

  // Tự động chọn địa điểm mặc định (nơi có nhiều phòng nhất — tránh đổ toàn bộ 55 phòng ra một lưới phẳng)
  useEffect(() => {
    if (!cityGroups.length) return;
    const exists = cityGroups.some((g) => g.city === selectedCity);
    if (!selectedCity || !exists) {
      setSelectedCity(cityGroups[0].city);
      setSelectedBranchId('all');
    }
  }, [cityGroups, selectedCity]);

  // Các khách sạn/chi nhánh thuộc địa điểm đang chọn
  const cityRooms = useMemo(
    () => rooms.filter((r) => r.cityName === selectedCity),
    [rooms, selectedCity],
  );

  const hotelsInCity = useMemo(() => {
    const map = new Map();
    cityRooms.forEach((room) => {
      if (!map.has(room.branchId)) {
        map.set(room.branchId, {
          branchId: room.branchId,
          hotelName: room.hotelName,
          branchName: room.branchName,
          address: room.address,
          cityName: room.cityName,
          rooms: [],
        });
      }
      map.get(room.branchId).rooms.push(room);
    });
    return Array.from(map.values())
      .map((hotel) => ({ ...hotel, rooms: [...hotel.rooms].sort(compareRooms) }))
      .sort((a, b) => b.rooms.length - a.rooms.length || a.hotelName.localeCompare(b.hotelName, 'vi'));
  }, [cityRooms]);

  // Toàn bộ chi nhánh nhóm theo thành phố (cho dropdown trong modal Thêm/Sửa)
  const branchOptionsByCity = useMemo(() => {
    const map = new Map();
    rooms.forEach((room) => {
      if (!map.has(room.cityName)) map.set(room.cityName, new Map());
      const branches = map.get(room.cityName);
      if (!branches.has(room.branchId)) {
        branches.set(room.branchId, {
          branchId: room.branchId,
          label: room.branchName && room.branchName !== room.hotelName
            ? `${room.hotelName} (${room.branchName})`
            : room.hotelName,
        });
      }
    });
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0], 'vi'))
      .map(([city, branchMap]) => ({
        city,
        branches: Array.from(branchMap.values()).sort((a, b) => a.label.localeCompare(b.label, 'vi')),
      }));
  }, [rooms]);

  // Tập phòng để đếm badge trạng thái (theo địa điểm + khách sạn đang chọn)
  const scopedRooms = useMemo(
    () => (selectedBranchId === 'all'
      ? cityRooms
      : cityRooms.filter((r) => String(r.branchId) === String(selectedBranchId))),
    [cityRooms, selectedBranchId],
  );

  const normalizedSearch = searchTerm.trim().toLowerCase();

  // Danh sách nhóm khách sạn hiển thị sau khi áp dụng bộ lọc khách sạn + trạng thái + tìm kiếm
  const visibleHotelGroups = useMemo(() => {
    return hotelsInCity
      .filter((hotel) => selectedBranchId === 'all' || String(hotel.branchId) === String(selectedBranchId))
      .map((hotel) => {
        const filteredRooms = hotel.rooms.filter((room) => {
          const matchStatus = filterStatus === 'all'
            || (filterStatus === 'Dirty'
              ? (room.status === 'Dirty' || room.status === 'Cleaning')
              : room.status === filterStatus);
          if (!matchStatus) return false;
          if (!normalizedSearch) return true;
          return (
            String(room.roomNumber).toLowerCase().includes(normalizedSearch)
            || String(room.type).toLowerCase().includes(normalizedSearch)
            || String(room.hotelName).toLowerCase().includes(normalizedSearch)
            || String(room.address).toLowerCase().includes(normalizedSearch)
          );
        });
        return { ...hotel, filteredRooms };
      })
      .filter((hotel) => hotel.filteredRooms.length > 0);
  }, [hotelsInCity, selectedBranchId, filterStatus, normalizedSearch]);

  const statusFilters = [
    { key: 'all', label: `Tất cả (${scopedRooms.length})`, cls: 'active' },
    { key: 'Available', label: `Trống (${scopedRooms.filter((r) => r.status === 'Available').length})`, cls: 'green' },
    { key: 'Occupied', label: `Có Khách (${scopedRooms.filter((r) => r.status === 'Occupied').length})`, cls: 'blue' },
    {
      key: 'Dirty',
      label: `Cần Dọn (${scopedRooms.filter((r) => r.status === 'Dirty' || r.status === 'Cleaning').length})`,
      cls: 'yellow',
    },
    { key: 'Maintenance', label: `Bảo Trì (${scopedRooms.filter((r) => r.status === 'Maintenance').length})`, cls: 'red' },
  ];

  const handleSelectCity = (cityName) => {
    setSelectedCity(cityName);
    setSelectedBranchId('all');
    setFilterStatus('all');
    setSearchTerm('');
  };

  const toggleBranchCollapse = (branchId) => {
    setCollapsedBranches((prev) => ({ ...prev, [branchId]: !prev[branchId] }));
  };

  const allVisibleCollapsed = visibleHotelGroups.length > 0
    && visibleHotelGroups.every((h) => collapsedBranches[h.branchId]);

  const toggleAllVisible = () => {
    const nextState = {};
    visibleHotelGroups.forEach((h) => {
      nextState[h.branchId] = !allVisibleCollapsed;
    });
    setCollapsedBranches((prev) => ({ ...prev, ...nextState }));
  };

  const handleStatusChange = async (roomId, newStatus) => {
    try {
      await api.patch(`/rooms/${roomId}/status`, { status: newStatus });
      setRooms((prev) => prev.map((r) => (r.id === roomId ? { ...r, status: newStatus } : r)));
      onUpdateRoomStatus?.(roomId, newStatus);
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể cập nhật trạng thái');
    }
  };

  const openAddModal = (presetBranchId = '') => {
    const defaultBranchId = presetBranchId
      || (selectedBranchId !== 'all' ? selectedBranchId : hotelsInCity[0]?.branchId || '');
    setEditingRoom(null);
    setForm({ ...EMPTY_FORM, hotel_branch_id: String(defaultBranchId) });
    setFormError('');
    setThumbPreviewError(false);
    setShowModal(true);
  };

  const openEditModal = (room) => {
    setEditingRoom(room);
    setForm({
      room_number: room.roomNumber,
      floor: String(room.floor),
      room_type_id: String(room.room_type_id || ''),
      hotel_branch_id: String(room.branchId || ''),
      status: room.status,
      description: room.description || '',
      image_url: room.image_url || '',
    });
    setFormError('');
    setThumbPreviewError(false);
    setShowModal(true);
  };

  const handleThumbnailUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setFormError('Chỉ hỗ trợ ảnh định dạng JPG, PNG hoặc WEBP.');
      return;
    }
    if (file.size > MAX_THUMBNAIL_BYTES) {
      setFormError('Kích thước ảnh vượt quá giới hạn 5 MB.');
      return;
    }

    setFormError('');
    setUploadingThumb(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh.'));
        reader.readAsDataURL(file);
      });

      const res = await api.post('/rooms/thumbnail', { image_data: dataUrl });
      const uploadedUrl = res.data?.data?.image_url;
      if (!uploadedUrl) throw new Error('Phản hồi tải ảnh không hợp lệ.');

      setForm((prev) => ({ ...prev, image_url: uploadedUrl }));
      setThumbPreviewError(false);
    } catch (err) {
      setFormError(err.response?.data?.message || err.message || 'Không thể tải ảnh lên.');
    } finally {
      setUploadingThumb(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!form.room_number.trim()) { setFormError('Vui lòng nhập số phòng.'); return; }
    if (!form.floor) { setFormError('Vui lòng nhập tầng.'); return; }
    if (!form.room_type_id) { setFormError('Vui lòng chọn loại phòng.'); return; }
    if (!form.hotel_branch_id) { setFormError('Vui lòng chọn khách sạn / chi nhánh.'); return; }

    const trimmedThumb = form.image_url.trim();
    if (trimmedThumb && trimmedThumb.length > 255) {
      setFormError('Đường dẫn ảnh thumbnail không được vượt quá 255 ký tự.');
      return;
    }
    if (trimmedThumb && !trimmedThumb.startsWith('/uploads/') && !/^https?:\/\//i.test(trimmedThumb)) {
      setFormError('URL ảnh thumbnail chỉ chấp nhận http://, https:// hoặc ảnh tải lên từ máy.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        room_number: form.room_number.trim(),
        floor: parseInt(form.floor, 10),
        room_type_id: parseInt(form.room_type_id, 10),
        hotel_branch_id: parseInt(form.hotel_branch_id, 10),
        status: form.status,
        description: form.description.trim() || null,
        image_url: trimmedThumb || null,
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

  const handleDelete = async (roomId) => {
    setDeletingId(roomId);
    try {
      await api.delete(`/rooms/${roomId}`);
      setRooms((prev) => prev.filter((r) => r.id !== roomId));
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể xóa phòng.');
    } finally {
      setDeletingId(null);
    }
  };

  const selectedRoomType = roomTypes.find((t) => String(t.id) === String(form.room_type_id));
  const fallbackTypeThumb = selectedRoomType?.image_url || editingRoom?.roomTypeImageUrl || '';
  const activePreviewUrl = form.image_url.trim() || fallbackTypeThumb;
  const thumbBadge = form.image_url.trim()
    ? 'Ảnh riêng của phòng'
    : fallbackTypeThumb
      ? 'Ảnh mặc định theo loại phòng'
      : 'Chưa có ảnh';

  const modalStatusOptions = editingRoom
    ? STATUS_OPTIONS.filter((opt) => opt.value === 'Available' || opt.value === 'Maintenance' || opt.value === editingRoom.status)
    : STATUS_OPTIONS.filter((opt) => opt.value === 'Available' || opt.value === 'Maintenance');

  return (
    <div className="tab-rooms">
      {/* ── Header ── */}
      <div
        className="page-header"
        style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}
      >
        <div>
          <h2>Sơ Đồ Phòng &amp; Quản Lý Phòng</h2>
          <p style={{ margin: '4px 0 0', fontSize: 13.5, color: '#64748b' }}>
            Phân nhóm theo địa điểm và từng khách sạn · {cityGroups.length} địa điểm · {rooms.length} phòng toàn hệ thống
          </p>
        </div>

        {isAdmin && (
          <button
            className="btn btn-primary"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              backgroundColor: '#321fdb',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              padding: '8px 16px',
              fontWeight: 600,
              fontSize: 14,
            }}
            onClick={() => openAddModal()}
          >
            <Plus size={16} /> Thêm Phòng
          </button>
        )}
      </div>

      {/* ── Thanh chọn Địa điểm (Thành phố) ── */}
      {!loading && cityGroups.length > 0 && (
        <div
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            padding: '14px 16px',
            marginBottom: 18,
            boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
            <MapPin size={15} color="#321fdb" />
            <span style={{ fontSize: 12.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, color: '#475569' }}>
              Địa điểm
            </span>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
            {cityGroups.map((group) => {
              const active = group.city === selectedCity;
              return (
                <button
                  key={group.city}
                  type="button"
                  onClick={() => handleSelectCity(group.city)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '7px 14px',
                    borderRadius: 999,
                    border: active ? '1px solid #321fdb' : '1px solid #cbd5e1',
                    backgroundColor: active ? '#321fdb' : '#f8fafc',
                    color: active ? '#fff' : '#1e293b',
                    fontSize: 13.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <span>{group.city}</span>
                  <span
                    style={{
                      fontSize: 11.5,
                      padding: '1px 7px',
                      borderRadius: 999,
                      backgroundColor: active ? 'rgba(255,255,255,0.22)' : '#e2e8f0',
                      color: active ? '#fff' : '#475569',
                    }}
                  >
                    {group.hotelCount} KS · {group.roomCount} phòng
                  </span>
                </button>
              );
            })}
          </div>

          {/* ── Bộ lọc Khách sạn + Tìm kiếm + Trạng thái ── */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', paddingTop: 12, borderTop: '1px solid #f1f5f9' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 260, flex: '1 1 260px', maxWidth: 380 }}>
              <Building2 size={15} color="#64748b" style={{ flexShrink: 0 }} />
              <select
                className="form-control"
                aria-label="Lọc theo khách sạn"
                style={{ padding: '7px 10px', fontSize: 13.5 }}
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
              >
                <option value="all">Tất cả khách sạn tại {selectedCity} ({hotelsInCity.length})</option>
                {hotelsInCity.map((hotel) => (
                  <option key={hotel.branchId} value={String(hotel.branchId)}>
                    {hotel.hotelName} ({hotel.rooms.length} phòng)
                  </option>
                ))}
              </select>
            </div>

            <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: 280 }}>
              <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
              <input
                type="text"
                className="form-control"
                placeholder="Tìm số phòng, loại phòng…"
                style={{ padding: '7px 10px 7px 32px', fontSize: 13.5 }}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>

            {visibleHotelGroups.length > 1 && (
              <button
                type="button"
                className="btn btn-outline"
                style={{ fontSize: 12.5, padding: '6px 12px', marginLeft: 'auto' }}
                onClick={toggleAllVisible}
              >
                {allVisibleCollapsed ? 'Mở rộng tất cả' : 'Thu gọn tất cả'}
              </button>
            )}
          </div>

          <div className="filters" style={{ marginTop: 12 }}>
            {statusFilters.map((f) => (
              <span
                key={f.key}
                className={`filter-badge ${filterStatus === f.key ? f.cls : ''}`}
                style={{ cursor: 'pointer', opacity: filterStatus === f.key ? 1 : 0.6 }}
                onClick={() => setFilterStatus(f.key)}
              >
                {f.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ── Danh sách phòng nhóm theo từng Khách sạn ── */}
      {loading ? (
        <div style={{ padding: 40, textAlign: 'center', color: '#768192' }}>Đang tải danh sách phòng…</div>
      ) : visibleHotelGroups.length === 0 ? (
        <div
          style={{
            padding: 40,
            textAlign: 'center',
            color: '#64748b',
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
          }}
        >
          Không có phòng nào phù hợp với bộ lọc hiện tại.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {visibleHotelGroups.map((hotel) => {
            const isCollapsed = Boolean(collapsedBranches[hotel.branchId]);
            const availableCount = hotel.rooms.filter((r) => r.status === 'Available').length;
            const occupiedCount = hotel.rooms.filter((r) => r.status === 'Occupied').length;
            const cleaningCount = hotel.rooms.filter((r) => r.status === 'Dirty' || r.status === 'Cleaning').length;
            const maintCount = hotel.rooms.filter((r) => r.status === 'Maintenance').length;

            return (
              <section
                key={hotel.branchId}
                className="hotel-room-section"
                style={{
                  background: '#fff',
                  border: '1px solid #e2e8f0',
                  borderRadius: 10,
                  overflow: 'hidden',
                  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
                }}
              >
                {/* Header từng khách sạn */}
                <div
                  onClick={() => toggleBranchCollapse(hotel.branchId)}
                  style={{
                    padding: '13px 18px',
                    backgroundColor: '#f8fafc',
                    borderBottom: isCollapsed ? 'none' : '1px solid #e2e8f0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <span
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 8,
                        backgroundColor: '#ede9fe',
                        color: '#5b21b6',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Building2 size={18} />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: '#0f172a' }}>
                          {hotel.hotelName}
                        </h3>
                        {hotel.branchName && hotel.branchName !== hotel.hotelName && (
                          <span style={{ fontSize: 12, color: '#64748b', fontWeight: 500 }}>
                            · {hotel.branchName}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12.5, color: '#64748b', marginTop: 2 }}>
                        <MapPin size={12} />
                        <span>
                          {hotel.address
                            ? (hotel.address.toLowerCase().includes(hotel.cityName.toLowerCase())
                              ? hotel.address
                              : `${hotel.address}, ${hotel.cityName}`)
                            : hotel.cityName}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }} onClick={(e) => e.stopPropagation()}>
                    <span style={{ fontSize: 12, fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: '#e2e8f0', color: '#1e293b' }}>
                      {hotel.filteredRooms.length} phòng
                    </span>
                    {availableCount > 0 && (
                      <span style={{ fontSize: 12, fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: '#dcfce7', color: '#166534' }}>
                        {availableCount} trống
                      </span>
                    )}
                    {occupiedCount > 0 && (
                      <span style={{ fontSize: 12, fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: '#dbeafe', color: '#1d4ed8' }}>
                        {occupiedCount} có khách
                      </span>
                    )}
                    {cleaningCount > 0 && (
                      <span style={{ fontSize: 12, fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: '#fef3c7', color: '#b45309' }}>
                        {cleaningCount} cần dọn
                      </span>
                    )}
                    {maintCount > 0 && (
                      <span style={{ fontSize: 12, fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: '#fee2e2', color: '#b91c1c' }}>
                        {maintCount} bảo trì
                      </span>
                    )}

                    {isAdmin && (
                      <button
                        type="button"
                        title={`Thêm phòng vào ${hotel.hotelName}`}
                        onClick={() => openAddModal(String(hotel.branchId))}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 12,
                          fontWeight: 600,
                          padding: '4px 10px',
                          borderRadius: 6,
                          border: '1px solid #c7d2fe',
                          background: '#eef2ff',
                          color: '#3730a3',
                          cursor: 'pointer',
                        }}
                      >
                        <Plus size={13} /> Thêm phòng
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label={isCollapsed ? `Mở rộng ${hotel.hotelName}` : `Thu gọn ${hotel.hotelName}`}
                      onClick={() => toggleBranchCollapse(hotel.branchId)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        cursor: 'pointer',
                        color: '#475569',
                        padding: 4,
                        display: 'inline-flex',
                      }}
                    >
                      {isCollapsed ? <ChevronRight size={18} /> : <ChevronDown size={18} />}
                    </button>
                  </div>
                </div>

                {/* Lưới phòng bên trong khách sạn */}
                {!isCollapsed && (
                  <div className="room-grid" style={{ marginTop: 0, padding: 16 }}>
                    {hotel.filteredRooms.map((room) => {
                      const cardThumb = room.image_url || room.roomTypeImageUrl;
                      return (
                        <div key={room.id} className={`room-card border-${room.status.toLowerCase()}`}>
                          {cardThumb && (
                            <div
                              style={{
                                margin: '-16px -16px 12px -16px',
                                height: 112,
                                overflow: 'hidden',
                                backgroundColor: '#f1f5f9',
                                borderBottom: '1px solid #e2e8f0',
                              }}
                            >
                              <img
                                src={cardThumb}
                                alt={`Ảnh phòng ${room.roomNumber}`}
                                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                                onError={(e) => { e.currentTarget.style.display = 'none'; }}
                              />
                            </div>
                          )}
                          <div className="room-card-header">
                            <h3>Phòng {room.roomNumber}</h3>
                            <span className={`status-tag ${room.status.toLowerCase()}`}>{room.status}</span>
                          </div>
                          <div className="room-card-body">
                            <p className="room-type">{room.type}</p>
                            <p className="room-price">{room.price.toLocaleString('vi-VN')} đ / đêm</p>
                            <p className="room-floor">Tầng {room.floor}</p>
                            {room.housekeeper && <p className="room-hk">HK: {room.housekeeper}</p>}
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
                              <option value="Cleaning">Cleaning (Đang dọn)</option>
                              <option value="Reserved">Reserved (Đã đặt)</option>
                              <option value="Maintenance">Maintenance (Bảo trì)</option>
                            </select>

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
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* ── Modal Thêm / Sửa Phòng ── */}
      {showModal && (
        <div className="modal-backdrop">
          <div className="modal-content" style={{ maxWidth: 520 }}>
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

                {/* ── Ảnh thumbnail ── */}
                <div className="form-group">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <label style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <ImageIcon size={15} /> Ảnh thumbnail phòng
                    </label>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: 999,
                        backgroundColor: form.image_url.trim() ? '#ede9fe' : '#f1f5f9',
                        color: form.image_url.trim() ? '#5b21b6' : '#64748b',
                      }}
                    >
                      {thumbBadge}
                    </span>
                  </div>

                  <div
                    style={{
                      width: '100%',
                      height: 152,
                      borderRadius: 8,
                      border: '1px dashed #cbd5e1',
                      backgroundColor: '#f8fafc',
                      overflow: 'hidden',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: 8,
                    }}
                  >
                    {activePreviewUrl && !thumbPreviewError ? (
                      <img
                        src={activePreviewUrl}
                        alt="Xem trước ảnh thumbnail phòng"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        onError={() => setThumbPreviewError(true)}
                      />
                    ) : (
                      <div style={{ textAlign: 'center', color: '#64748b', padding: 12 }}>
                        <ImageIcon size={28} strokeWidth={1.6} style={{ marginBottom: 6, opacity: 0.7 }} />
                        <div style={{ fontSize: 12.5 }}>
                          {thumbPreviewError ? 'Không tải được ảnh từ đường dẫn này' : 'Chưa có ảnh thumbnail'}
                        </div>
                      </div>
                    )}
                  </div>

                  <input
                    type="text"
                    className="form-control"
                    placeholder="Dán URL ảnh (https://...) hoặc tải ảnh từ máy"
                    value={form.image_url}
                    maxLength={255}
                    onChange={(e) => {
                      setForm({ ...form, image_url: e.target.value });
                      setThumbPreviewError(false);
                    }}
                  />

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      style={{ display: 'none' }}
                      onChange={handleThumbnailUpload}
                    />
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', fontSize: 13 }}
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadingThumb || saving}
                    >
                      <Upload size={14} /> {uploadingThumb ? 'Đang tải ảnh…' : 'Tải ảnh từ máy'}
                    </button>
                    {form.image_url.trim() && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', fontSize: 13, color: '#dc2626', borderColor: '#fecaca' }}
                        onClick={() => {
                          setForm({ ...form, image_url: '' });
                          setThumbPreviewError(false);
                        }}
                        disabled={uploadingThumb || saving}
                      >
                        <RotateCcw size={13} /> Xóa ảnh riêng
                      </button>
                    )}
                    <span style={{ fontSize: 11.5, color: '#64748b' }}>
                      JPG, PNG, WEBP ≤ 5 MB
                    </span>
                  </div>
                </div>

                <div className="form-group">
                  <label>Khách sạn / Chi nhánh <span style={{ color: 'red' }}>*</span></label>
                  <select
                    className="form-control"
                    value={form.hotel_branch_id}
                    onChange={(e) => setForm({ ...form, hotel_branch_id: e.target.value })}
                    required
                  >
                    <option value="">— Chọn khách sạn —</option>
                    {branchOptionsByCity.map((group) => (
                      <optgroup key={group.city} label={group.city}>
                        {group.branches.map((b) => (
                          <option key={b.branchId} value={String(b.branchId)}>{b.label}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                <div className="grid-2col">
                  <div className="form-group">
                    <label>Số phòng <span style={{ color: 'red' }}>*</span></label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="VD: 101, 202A"
                      value={form.room_number}
                      onChange={(e) => setForm({ ...form, room_number: e.target.value })}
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
                      onChange={(e) => setForm({ ...form, floor: e.target.value })}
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
                      onChange={(e) => setForm({ ...form, room_type_id: e.target.value })}
                      required
                    >
                      <option value="">— Chọn loại phòng —</option>
                      {roomTypes.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} — {Number(t.base_price).toLocaleString('vi-VN')} đ/đêm
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="form-group">
                  <label>{editingRoom ? 'Trạng thái phòng' : 'Trạng thái ban đầu'}</label>
                  <select
                    className="form-control"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                  >
                    {modalStatusOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>Ghi chú</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Mô tả thêm (tùy chọn)"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setShowModal(false)}
                  disabled={saving || uploadingThumb}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ backgroundColor: '#321fdb', borderColor: '#321fdb', color: '#fff' }}
                  disabled={saving || uploadingThumb}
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
