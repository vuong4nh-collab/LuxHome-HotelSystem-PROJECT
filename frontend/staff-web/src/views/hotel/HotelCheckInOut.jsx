import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  doCheckOut,
  fetchRoomsForBooking,
  fetchStaffArrivals,
  fetchStaffBooking,
  finalizeStaffCheckIn,
  revealStaffGuestId,
  searchStaffBookings,
} from '../../services/bookingService';

const STATUS_LABEL = {
  Confirmed: 'Đã xác nhận',
  PreCheckedIn: 'Đã khai trước',
  CheckedIn: 'Đang lưu trú',
  CheckedOut: 'Đã trả phòng',
};

const emptyGuest = { fullName: '', docType: 'CCCD', docNumber: '', phone: '' };
const hasCurrentRegistration = (booking) =>
  Boolean(booking?.stayRegistrations?.length)
  && booking.stayRegistrations.every((guest) => guest.can_reveal);

export default function HotelCheckInOut() {
  const searchRef = useRef(null);
  const searchSequence = useRef(0);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [arrivals, setArrivals] = useState([]);
  const [selected, setSelected] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [selectedRoom, setSelectedRoom] = useState('');
  const [directGuests, setDirectGuests] = useState([{ ...emptyGuest }]);
  const [idVerified, setIdVerified] = useState(false);
  const [extraFee, setExtraFee] = useState('');
  const [extraFeeNote, setExtraFeeNote] = useState('');
  const [revealedIds, setRevealedIds] = useState({});
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadArrivals = useCallback(async () => {
    try {
      const response = await fetchStaffArrivals();
      setArrivals(Array.isArray(response.data) ? response.data : []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể tải danh sách khách sắp đến.');
    }
  }, []);

  useEffect(() => {
    searchRef.current?.focus();
    loadArrivals();
  }, [loadArrivals]);

  const runSearch = useCallback(async (term) => {
    const requestId = searchSequence.current + 1;
    searchSequence.current = requestId;
    if (term.length < 3) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await searchStaffBookings(term);
      if (searchSequence.current === requestId) {
        setResults(Array.isArray(response.data) ? response.data : []);
      }
    } catch (requestError) {
      if (searchSequence.current === requestId) {
        setError(requestError.response?.data?.message || 'Không thể tra cứu đặt phòng.');
        setResults([]);
      }
    } finally {
      if (searchSequence.current === requestId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => runSearch(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query, runSearch]);

  const selectBooking = async (bookingId) => {
    setLoading(true);
    setError('');
    setNotice('');
    setRevealedIds({});
    try {
      const response = await fetchStaffBooking(bookingId);
      const booking = response.data;
      setSelected(booking);
      setSelectedRoom(String(booking.room_id || booking.room?.id || ''));
      setIdVerified(false);
      const savedGuests = booking.stayRegistrations || [];
      setDirectGuests(savedGuests.length && !savedGuests.every((guest) => guest.can_reveal)
        ? savedGuests.map((guest) => ({
          fullName: guest.full_name,
          docType: guest.doc_type === 'PASSPORT' ? 'PASSPORT' : 'CCCD',
          docNumber: '',
          phone: guest.phone || '',
        }))
        : [{ ...emptyGuest }]);
      if (['Confirmed', 'PreCheckedIn'].includes(booking.status)) {
        const roomResponse = await fetchRoomsForBooking(bookingId);
        setRooms(Array.isArray(roomResponse.data) ? roomResponse.data : []);
      } else {
        setRooms([]);
      }
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể tải chi tiết đặt phòng.');
    } finally {
      setLoading(false);
    }
  };

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    runSearch(query.trim());
  };

  const revealId = async (guestId) => {
    setError('');
    try {
      const response = await revealStaffGuestId(selected.id, guestId);
      setRevealedIds((previous) => ({ ...previous, [guestId]: response.data.id_number }));
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể hiển thị giấy tờ.');
    }
  };

  const handleCheckIn = async (event) => {
    event.preventDefault();
    if (!selected || !selectedRoom || actionLoading) return;
    setActionLoading(true);
    setError('');
    setNotice('');
    try {
      const guests = hasCurrentRegistration(selected) ? [] : directGuests.map((guest) => ({
        fullName: guest.fullName.trim(),
        docType: guest.docType,
        docNumber: guest.docNumber.trim(),
        phone: guest.phone.trim(),
      }));
      if (!hasCurrentRegistration(selected) && guests.some((guest) => !guest.fullName || !guest.docNumber)) {
        throw new Error('Vui lòng nhập đầy đủ họ tên và số giấy tờ của khách.');
      }

      await finalizeStaffCheckIn(selected.id, {
        room_id: Number(selectedRoom),
        id_verified: idVerified,
        guests,
      });
      await selectBooking(selected.id);
      await loadArrivals();
      setNotice('Check-in thành công. Phòng đã được chuyển sang trạng thái đang có khách.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Check-in thất bại.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleCheckOut = async (event) => {
    event.preventDefault();
    if (!selected || actionLoading) return;
    setActionLoading(true);
    setError('');
    setNotice('');
    try {
      const response = await doCheckOut(selected.id, {
        extra_fee: Number(extraFee || 0),
        extra_fee_note: extraFeeNote.trim(),
      });
      const successMessage = response.data?.emailSent
        ? 'Check-out thành công. Hóa đơn đã được gửi qua email.'
        : 'Check-out thành công. Không gửi được email hóa đơn; vui lòng kiểm tra cấu hình email.';
      await selectBooking(selected.id);
      await loadArrivals();
      setNotice(successMessage);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Check-out thất bại.');
    } finally {
      setActionLoading(false);
    }
  };

  const updateDirectGuest = (index, field, value) => {
    setDirectGuests((previous) => previous.map((guest, guestIndex) => (
      guestIndex === index ? { ...guest, [field]: value } : guest
    )));
  };

  return (
    <div className="tab-checkin">
      <div className="page-header">
        <h2>Check-in / Check-out</h2>
        <p>Tra cứu đặt phòng, đối chiếu giấy tờ gốc và xác nhận tại quầy.</p>
      </div>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}

      <section className="panel" style={{ marginBottom: 20 }}>
        <h3>Khách sắp đến hôm nay</h3>
        {arrivals.length === 0 ? (
          <p className="text-muted">Không có khách đến hôm nay.</p>
        ) : (
          <div className="flow-list">
            {arrivals.map((booking) => (
              <button
                type="button"
                key={booking.id}
                className="flow-item"
                onClick={() => selectBooking(booking.id)}
                style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
              >
                <span>
                  <strong>{booking.guestName || 'Khách lưu trú'}</strong>
                  <span style={{ display: 'block' }}>
                    {booking.shortCode || booking.bookingCode} · {booking.roomType || 'Chưa rõ loại phòng'}
                    {booking.phoneLast4 ? ` · SĐT ***${booking.phoneLast4}` : ''}
                  </span>
                </span>
                <span>{STATUS_LABEL[booking.status] || booking.status}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <form onSubmit={handleSearchSubmit} className="form-group">
          <label htmlFor="checkin-booking-search">Tra cứu đặt phòng</label>
          <input
            ref={searchRef}
            id="checkin-booking-search"
            type="search"
            className="form-control"
            autoComplete="off"
            placeholder="Nhập mã đơn, SĐT, họ tên, email hoặc số phòng"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <small className="text-muted">Nhập tối thiểu 3 ký tự. Kết quả tự cập nhật sau 300 ms.</small>
        </form>

        {loading && <p className="text-muted">Đang tải...</p>}
        {results.length > 0 && (
          <>
            <p className="text-muted">Đối chiếu ngày đặt, ngày lưu trú và loại phòng trước khi mở đơn.</p>
            <div className="flow-list">
              {results.map((booking) => (
                <button
                  type="button"
                  key={booking.id}
                  className="flow-item"
                  onClick={() => selectBooking(booking.id)}
                  style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                >
                  <span>
                    <strong>{booking.short_code || booking.booking_code} · {booking.guest_name || 'Khách lưu trú'}</strong>
                    <span style={{ display: 'block' }}>
                      Đặt {booking.booking_date?.slice(0, 10) || '—'} · {booking.room_type || 'Chưa rõ loại phòng'}
                      {' · '}Nhận {booking.checkin_date} · Trả {booking.checkout_date}
                      {booking.phone_last4 ? ` · SĐT ***${booking.phone_last4}` : ''}
                    </span>
                  </span>
                  <span>{STATUS_LABEL[booking.status] || booking.status}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {query.trim().length >= 3 && !loading && results.length === 0 && (
          <p className="text-muted">Không tìm thấy đơn đang hoạt động. Thử tra cứu bằng số điện thoại.</p>
        )}
      </section>

      {selected && (
        <section className="panel" style={{ marginTop: 20 }}>
          <div className="flex-between">
            <div>
              <h3>{selected.guest_name || selected.customer?.full_name || 'Khách lưu trú'}</h3>
              <p>
                Mã ngắn <strong>{selected.short_code}</strong> · Mã đơn {selected.booking_code}
                {' · '}{STATUS_LABEL[selected.status] || selected.status}
              </p>
              <p>
                {selected.room?.roomType?.name || 'Loại phòng'} · Nhận {selected.checkin_date} · Trả {selected.checkout_date}
              </p>
              {selected.eta && <p>Giờ đến dự kiến: {selected.eta}</p>}
              {selected.special_requests && <p>Yêu cầu: {selected.special_requests}</p>}
            </div>
            <button type="button" className="btn btn-outline" onClick={() => setSelected(null)}>Đóng</button>
          </div>

          <h4>Khách lưu trú</h4>
          {selected.stayRegistrations?.length ? (
            <div className="flow-list">
              {selected.stayRegistrations.map((guest) => (
                <div className="flow-item" key={guest.id}>
                  <span>
                    <strong>{guest.full_name}</strong> · {guest.doc_type} · {guest.id_number_masked}
                    {guest.phone ? ` · SĐT ${guest.phone}` : ''}
                    {revealedIds[guest.id] && (
                      <strong style={{ display: 'block' }}>Số giấy tờ: {revealedIds[guest.id]}</strong>
                    )}
                    {!guest.can_reveal && <small style={{ display: 'block' }}>Cần khai báo lại giấy tờ tại quầy.</small>}
                  </span>
                  {guest.can_reveal && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => {
                        if (revealedIds[guest.id]) {
                          setRevealedIds((previous) => {
                            const next = { ...previous };
                            delete next[guest.id];
                            return next;
                          });
                        } else {
                          revealId(guest.id);
                        }
                      }}
                    >
                      {revealedIds[guest.id] ? 'Ẩn số đầy đủ' : 'Hiện đầy đủ'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : selected.status === 'Confirmed' || selected.status === 'PreCheckedIn' ? (
            <p className="text-muted">Khách chưa khai báo trước. Nhập thông tin giấy tờ tại quầy bên dưới.</p>
          ) : (
            <p className="text-muted">Không có thông tin khai báo lưu trú.</p>
          )}

          {['Confirmed', 'PreCheckedIn'].includes(selected.status) && (
            <form onSubmit={handleCheckIn} style={{ marginTop: 18 }}>
              <div className="form-group">
                <label htmlFor="checkin-room">Phòng trống cùng loại</label>
                <select
                  id="checkin-room"
                  className="form-control"
                  value={selectedRoom}
                  onChange={(event) => setSelectedRoom(event.target.value)}
                  required
                >
                  <option value="">Chọn phòng</option>
                  {rooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.room_number} · {room.status === 'Reserved' ? 'Phòng dự kiến' : 'Trống'}
                    </option>
                  ))}
                </select>
              </div>

              {!hasCurrentRegistration(selected) && directGuests.map((guest, index) => (
                <div className="form-group" key={index}>
                  <label>Khách {index + 1}</label>
                  <div className="form-row">
                    <input
                      className="form-control"
                      placeholder="Họ và tên"
                      value={guest.fullName}
                      maxLength={120}
                      onChange={(event) => updateDirectGuest(index, 'fullName', event.target.value)}
                      required
                    />
                    <select
                      className="form-control"
                      value={guest.docType}
                      onChange={(event) => updateDirectGuest(index, 'docType', event.target.value)}
                    >
                      <option value="CCCD">CCCD</option>
                      <option value="PASSPORT">Hộ chiếu</option>
                    </select>
                  </div>
                  <div className="form-row" style={{ marginTop: 8 }}>
                    <input
                      className="form-control"
                      placeholder="Số giấy tờ"
                      value={guest.docNumber}
                      inputMode={guest.docType === 'CCCD' ? 'numeric' : 'text'}
                      maxLength={guest.docType === 'CCCD' ? 12 : 9}
                      onChange={(event) => updateDirectGuest(index, 'docNumber', event.target.value)}
                      required
                    />
                    <input
                      className="form-control"
                      placeholder="Số điện thoại (tùy chọn)"
                      value={guest.phone}
                      inputMode="numeric"
                      onChange={(event) => updateDirectGuest(index, 'phone', event.target.value)}
                    />
                    {directGuests.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => setDirectGuests((previous) => previous.filter((_, guestIndex) => guestIndex !== index))}
                      >
                        Xóa
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {!hasCurrentRegistration(selected) && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setDirectGuests((previous) => [...previous, { ...emptyGuest }])}
                >
                  + Thêm khách
                </button>
              )}

              <label className="checkbox-label" style={{ display: 'block', margin: '16px 0' }}>
                <input
                  type="checkbox"
                  checked={idVerified}
                  onChange={(event) => setIdVerified(event.target.checked)}
                  required
                />
                <span>Đã đối chiếu giấy tờ gốc</span>
              </label>
              <button type="submit" className="btn btn-primary" disabled={actionLoading || !selectedRoom}>
                {actionLoading ? 'Đang xử lý...' : 'Check-in'}
              </button>
            </form>
          )}

          {selected.status === 'CheckedIn' && (
            <form onSubmit={handleCheckOut} style={{ marginTop: 18 }}>
              <h4>Check-out</h4>
              <p>Phòng {selected.room?.room_number || '—'}</p>
              {selected.checkout_requested_at && (
                <div className="alert alert-info">
                  Khách đã yêu cầu check-out lúc {new Date(selected.checkout_requested_at).toLocaleString('vi-VN')}
                  {selected.late_checkout_requested ? ' · Xin trả muộn' : ''}
                  {selected.checkout_request_note ? ` · ${selected.checkout_request_note}` : ''}
                </div>
              )}
              <div className="form-group">
                <label htmlFor="checkout-extra-fee">Phụ phí phát sinh</label>
                <input
                  id="checkout-extra-fee"
                  type="number"
                  className="form-control"
                  min="0"
                  value={extraFee}
                  onChange={(event) => setExtraFee(event.target.value)}
                  placeholder="0"
                />
              </div>
              <div className="form-group">
                <label htmlFor="checkout-extra-note">Ghi chú phụ phí</label>
                <input
                  id="checkout-extra-note"
                  className="form-control"
                  maxLength={255}
                  value={extraFeeNote}
                  onChange={(event) => setExtraFeeNote(event.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={actionLoading}>
                {actionLoading ? 'Đang xử lý...' : 'Check-out'}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
