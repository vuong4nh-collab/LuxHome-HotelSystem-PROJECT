import React, { useCallback, useEffect, useState } from 'react';
import { BedDouble, CalendarCheck, RefreshCw, TrendingUp, Users } from 'lucide-react';
import api from '../../api';

const formatMoney = (value) => `${Number(value || 0).toLocaleString('vi-VN')} đ`;
const formatDate = (value) => new Date(`${value}T00:00:00`).toLocaleDateString('vi-VN', {
  day: '2-digit',
  month: '2-digit',
});

const getDateRange = () => {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 6);
  const asDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };
  return { from: asDate(from), to: asDate(to) };
};

export default function AdminDashboard() {
  const [summary, setSummary] = useState(null);
  const [revenue, setRevenue] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const range = getDateRange();
      const [summaryResponse, revenueResponse] = await Promise.all([
        api.get('/dashboard/summary'),
        api.get('/dashboard/revenue', { params: { ...range, group: 'day' } }),
      ]);
      setSummary(summaryResponse.data?.data || null);
      setRevenue(Array.isArray(revenueResponse.data?.data) ? revenueResponse.data.data : []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể tải dữ liệu thống kê.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const revenueMax = Math.max(...revenue.map((item) => Number(item.total) || 0), 0);
  const metrics = [
    {
      label: 'Tỷ lệ lấp đầy hiện tại',
      value: `${Number(summary?.occupancyRate || 0).toLocaleString('vi-VN')}%`,
      detail: `${summary?.rooms?.occupied || 0} / ${summary?.rooms?.total || 0} phòng đang có khách`,
      Icon: BedDouble,
      color: '#321fdb',
    },
    {
      label: 'Doanh thu hôm nay',
      value: formatMoney(summary?.today?.revenue),
      detail: 'Từ các giao dịch đã thanh toán',
      Icon: TrendingUp,
      color: '#2eb85c',
    },
    {
      label: 'Nhận phòng hôm nay',
      value: Number(summary?.today?.checkins || 0).toLocaleString('vi-VN'),
      detail: 'Đơn dự kiến nhận phòng',
      Icon: CalendarCheck,
      color: '#3399ff',
    },
    {
      label: 'Khách hàng',
      value: Number(summary?.customers?.total || 0).toLocaleString('vi-VN'),
      detail: 'Tài khoản đang hoạt động',
      Icon: Users,
      color: '#f9b115',
    },
  ];

  return (
    <section className="admin-dashboard">
      <header className="page-header flex-between">
        <div>
          <h2>Dashboard thống kê</h2>
          <p>Doanh thu và tình hình hoạt động khách sạn</p>
        </div>
        <button className="btn btn-outline" type="button" onClick={loadDashboard} disabled={loading}>
          <RefreshCw size={16} aria-hidden="true" /> {loading ? 'Đang tải...' : 'Làm mới'}
        </button>
      </header>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {loading && !summary ? (
        <div className="panel text-center" role="status">Đang tải dữ liệu thống kê...</div>
      ) : summary && (
        <>
          <div className="admin-dashboard-metrics">
            {metrics.map(({ label, value, detail, Icon, color }) => (
              <article className="panel admin-dashboard-metric" key={label}>
                <div className="admin-dashboard-metric-icon" style={{ color, backgroundColor: `${color}14` }}>
                  <Icon size={20} aria-hidden="true" />
                </div>
                <div className="admin-dashboard-metric-label">{label}</div>
                <strong className="admin-dashboard-metric-value">{value}</strong>
                <div className="admin-dashboard-metric-detail">{detail}</div>
              </article>
            ))}
          </div>

          <article className="panel admin-dashboard-chart">
            <header className="flex-between">
              <div>
                <h3>Doanh thu 7 ngày gần nhất</h3>
                <p>Tổng các giao dịch có trạng thái đã thanh toán</p>
              </div>
            </header>
            {revenue.length === 0 ? (
              <p className="admin-dashboard-empty">Chưa có giao dịch thanh toán trong khoảng thời gian này.</p>
            ) : (
              <div className="admin-dashboard-bars" role="img" aria-label="Biểu đồ doanh thu 7 ngày gần nhất">
                {revenue.map((item) => {
                  const amount = Number(item.total) || 0;
                  const height = revenueMax > 0 ? Math.max((amount / revenueMax) * 100, 4) : 4;
                  return (
                    <div className="admin-dashboard-bar-column" key={item.period}>
                      <strong>{formatMoney(amount)}</strong>
                      <div className="admin-dashboard-bar-track">
                        <div className="admin-dashboard-bar" style={{ height: `${height}%` }} />
                      </div>
                      <span>{formatDate(item.period)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </article>

          <article className="panel admin-dashboard-rooms">
            <h3>Tình trạng phòng hiện tại</h3>
            <div className="admin-dashboard-room-stats">
              <div><span>Trống</span><strong>{Number(summary.rooms?.available || 0).toLocaleString('vi-VN')}</strong></div>
              <div><span>Đang có khách</span><strong>{Number(summary.rooms?.occupied || 0).toLocaleString('vi-VN')}</strong></div>
              <div><span>Đang dọn</span><strong>{Number(summary.rooms?.cleaning || 0).toLocaleString('vi-VN')}</strong></div>
            </div>
          </article>
        </>
      )}
    </section>
  );
}
