import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api';

const formatTime = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
};

export default function HotelServices() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState('');

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/services/orders');
      if (!Array.isArray(data?.data)) throw new Error('Dữ liệu order dịch vụ không hợp lệ.');
      setOrders(data.data);
    } catch (loadError) {
      setError(loadError.response?.data?.message || loadError.message || 'Không thể tải order dịch vụ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const completeOrder = async (orderId) => {
    setSavingId(orderId);
    setError('');
    try {
      const { data } = await api.patch(`/services/orders/${orderId}/status`, { status: 'Completed' });
      if (!data?.data) throw new Error('Máy chủ không trả về order đã cập nhật.');
      setOrders((current) => current.map((order) => order.id === orderId
        ? { ...order, status: data.data.status }
        : order));
    } catch (updateError) {
      setError(updateError.response?.data?.message || updateError.message || 'Không thể cập nhật order dịch vụ.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="tab-services">
      <div className="page-header flex-between">
        <div>
          <h2>Order Dịch Vụ Từ Khách Hàng</h2>
          <p>Yêu cầu đồ ăn, thức uống, spa, giặt ủi gửi trực tiếp từ Customer PWA</p>
        </div>
        <button type="button" className="btn btn-sm btn-secondary" onClick={loadOrders} disabled={loading}>
          Làm mới
        </button>
      </div>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}

      <div className="panel">
        <table className="custom-table">
          <thead>
            <tr>
              <th>Mã Order</th>
              <th>Phòng</th>
              <th>Nội Dung Chi Tiết</th>
              <th>Tổng Tiền</th>
              <th>Thời Gian</th>
              <th>Trạng Thái</th>
              <th>Xử Lý</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="7" role="status">Đang tải order dịch vụ...</td></tr>
            ) : orders.length === 0 ? (
              <tr><td colSpan="7">Chưa có order dịch vụ.</td></tr>
            ) : orders.map((order) => (
              <tr key={order.id}>
                <td><strong>{order.id}</strong></td>
                <td><span className="room-pill">P.{order.booking?.room?.room_number || '—'}</span></td>
                <td>{(order.items || []).map((item) =>
                  `${item.quantity}x ${item.service?.name || 'Dịch vụ'}`
                ).join(', ') || '—'}</td>
                <td>{Number(order.total_amount || 0).toLocaleString('vi-VN')} đ</td>
                <td>{formatTime(order.created_at)}</td>
                <td><span className={`status-badge ${String(order.status || '').toLowerCase()}`}>{order.status}</span></td>
                <td>
                  {order.status !== 'Completed' && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={savingId === order.id}
                      onClick={() => completeOrder(order.id)}
                    >
                      {savingId === order.id ? 'Đang lưu...' : 'Hoàn Thành ✓'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
