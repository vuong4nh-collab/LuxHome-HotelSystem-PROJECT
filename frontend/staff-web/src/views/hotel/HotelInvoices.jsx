import React, { useState, useEffect, useCallback } from 'react';
import {
  fetchInvoices,
  fetchInvoiceById,
  processPayment,
  fetchPendingQrPayments,
  confirmQrPayment,
} from '../../services/bookingService';

const STATUS_LABEL = {
  Draft: 'Nháp',
  Issued: 'Đã xuất',
  Paid: 'Đã thanh toán',
  Cancelled: 'Đã huỷ',
  Overdue: 'Quá hạn',
};

const STATUS_CLASS = {
  Draft: 'pending',
  Issued: 'confirmed',
  Paid: 'checkedin',
  Cancelled: 'cancelled',
  Overdue: 'noshow',
};

const PAYMENT_METHODS = [
  { value: 'Cash', label: 'Tiền mặt' },
  { value: 'Card', label: 'Thẻ tín dụng / ghi nợ' },
  { value: 'BankTransfer', label: 'Chuyển khoản ngân hàng' },
  { value: 'QR', label: 'QR Code' },
];

const formatMoney = (val) =>
  (parseFloat(val) || 0).toLocaleString('vi-VN') + ' đ';

export default function HotelInvoices() {
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Detail modal
  const [detailModal, setDetailModal] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Payment modal
  const [payModal, setPayModal] = useState(null); // invoice object
  const [payMethod, setPayMethod] = useState('Cash');
  const [payRef, setPayRef] = useState('');
  const [payLoading, setPayLoading] = useState(false);
  const [pendingQrPayments, setPendingQrPayments] = useState([]);
  const [pendingQrLoading, setPendingQrLoading] = useState(false);
  const [pendingQrError, setPendingQrError] = useState('');
  const [confirmingPaymentId, setConfirmingPaymentId] = useState('');
  const [bankRefs, setBankRefs] = useState({});

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      const res = await fetchInvoices(params);
      setInvoices(res.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tải danh sách hóa đơn');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadInvoices();
  }, [loadInvoices]);

  const loadPendingQrPayments = useCallback(async () => {
    setPendingQrLoading(true);
    setPendingQrError('');
    try {
      const res = await fetchPendingQrPayments();
      setPendingQrPayments(res.data || []);
    } catch (err) {
      setPendingQrError(err.response?.data?.message || 'Không thể tải giao dịch QR đang chờ xác nhận');
    } finally {
      setPendingQrLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPendingQrPayments();
  }, [loadPendingQrPayments]);

  const handleConfirmQrPayment = async (payment) => {
    setConfirmingPaymentId(payment.paymentId);
    setPendingQrError('');
    try {
      const bankReference = (bankRefs[payment.paymentId] || '').trim();
      await confirmQrPayment(payment.paymentId, bankReference ? { bankReference } : {});
      setPendingQrPayments((current) => current.filter((item) => item.paymentId !== payment.paymentId));
      await loadInvoices();
    } catch (err) {
      setPendingQrError(err.response?.data?.message || 'Không thể xác nhận giao dịch QR');
    } finally {
      setConfirmingPaymentId('');
    }
  };

  // ─── Mở chi tiết ────────────────────────────
  const openDetail = async (invoice) => {
    setDetailModal(null);
    setDetailLoading(true);
    try {
      const res = await fetchInvoiceById(invoice.id);
      setDetailModal(res.data);
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể tải chi tiết hóa đơn');
    } finally {
      setDetailLoading(false);
    }
  };

  // ─── Thanh toán ─────────────────────────────
  const openPayModal = (invoice) => {
    setPayModal(invoice);
    setPayMethod('Cash');
    setPayRef('');
  };

  const handlePay = async () => {
    if (!payModal) return;
    setPayLoading(true);
    try {
      await processPayment(payModal.id, {
        amount: payModal.total_amount,
        payment_method: payMethod,
        transaction_ref: payRef,
      });
      setPayModal(null);
      await loadInvoices();
    } catch (err) {
      alert(err.response?.data?.message || 'Thanh toán thất bại');
    } finally {
      setPayLoading(false);
    }
  };

  const getCustomerName = (inv) =>
    inv.booking?.customer?.full_name || inv.customer?.full_name || '—';

  return (
    <div className="tab-invoices">
      <div className="page-header flex-between">
        <div>
          <h2>Hóa Đơn & Báo Cáo Tài Chính</h2>
          <p>Lịch sử thanh toán và thống kê chi tiết</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <select
            className="form-control"
            style={{ width: 'auto', minWidth: '160px' }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Tất cả trạng thái</option>
            {Object.entries(STATUS_LABEL).map(([val, label]) => (
              <option key={val} value={val}>{label}</option>
            ))}
          </select>
          <button className="btn btn-outline" onClick={loadInvoices} disabled={loading}>
            ↻ Làm mới
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="panel">
        <div className="flex-between" style={{ marginBottom: 12 }}>
          <div>
            <h3>Chuyển khoản QR chờ xác nhận</h3>
            <p>Bấm xác nhận để cập nhật trạng thái thanh toán và báo cho khách hàng. Chỉ xác nhận đúng giao dịch.</p>
          </div>
          <button className="btn btn-outline" onClick={loadPendingQrPayments} disabled={pendingQrLoading}>
            ↻ Làm mới
          </button>
        </div>
        {pendingQrError && <div className="alert alert-danger">{pendingQrError}</div>}
        {pendingQrLoading ? (
          <div className="text-center" style={{ padding: 20 }}>⏳ Đang tải giao dịch...</div>
        ) : pendingQrPayments.length === 0 ? (
          <div className="text-center" style={{ padding: 20, color: 'var(--text-muted)' }}>
            Không có giao dịch QR nào đang chờ xác nhận.
          </div>
        ) : (
          <table className="custom-table">
            <thead>
              <tr>
                <th>Mã booking/đơn</th>
                <th>Nội dung CK</th>
                <th>Số tiền</th>
                <th>Thời gian tạo</th>
                <th>Mã sao kê / Ghi chú</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {pendingQrPayments.map((payment) => (
                <tr key={payment.paymentId}>
                  <td><strong>{payment.orderId || '—'}</strong><br /><small style={{ color: 'var(--text-muted)' }}>{payment.paymentId}</small></td>
                  <td><code>{payment.transferContent || payment.orderId || '—'}</code></td>
                  <td><strong>{formatMoney(payment.amount)}</strong></td>
                  <td>{payment.createdAt ? new Date(payment.createdAt).toLocaleString('vi-VN') : '—'}</td>
                  <td>
                    <input
                      type="text"
                      className="form-control"
                      style={{ minWidth: 150, fontSize: 13 }}
                      placeholder="VD: FT2633012345"
                      value={bankRefs[payment.paymentId] || ''}
                      onChange={(e) => setBankRefs((prev) => ({ ...prev, [payment.paymentId]: e.target.value }))}
                    />
                  </td>
                  <td>
                    <button
                      className="btn btn-sm btn-primary"
                      disabled={confirmingPaymentId === payment.paymentId}
                      onClick={() => handleConfirmQrPayment(payment)}
                    >
                      {confirmingPaymentId === payment.paymentId ? 'Đang xác nhận...' : 'Xác nhận đã nhận tiền'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h3>Danh Sách Hóa Đơn</h3>

        {loading ? (
          <div className="text-center" style={{ padding: '40px', color: 'var(--text-muted)' }}>
            ⏳ Đang tải dữ liệu...
          </div>
        ) : invoices.length === 0 ? (
          <div className="text-center" style={{ padding: '40px', color: 'var(--text-muted)' }}>
            Không có hóa đơn nào{statusFilter ? ` với trạng thái "${STATUS_LABEL[statusFilter]}"` : ''}.
          </div>
        ) : (
          <table className="custom-table">
            <thead>
              <tr>
                <th>Số HĐ</th>
                <th>Mã Booking</th>
                <th>Khách Hàng</th>
                <th>Tiền Phòng</th>
                <th>Dịch Vụ</th>
                <th>Tổng Tiền</th>
                <th>Trạng Thái</th>
                <th>Ngày Xuất</th>
                <th>Thao Tác</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td><strong>{inv.invoice_number}</strong></td>
                  <td>{inv.booking_id || inv.booking?.id || '—'}</td>
                  <td>{getCustomerName(inv)}</td>
                  <td>{formatMoney(inv.room_charge)}</td>
                  <td>{formatMoney(inv.service_charge)}</td>
                  <td><strong>{formatMoney(inv.total_amount)}</strong></td>
                  <td>
                    <span className={`status-badge ${STATUS_CLASS[inv.status] || ''}`}>
                      {STATUS_LABEL[inv.status] || inv.status}
                    </span>
                  </td>
                  <td>{inv.issued_at ? new Date(inv.issued_at).toLocaleDateString('vi-VN') : '—'}</td>
                  <td style={{ display: 'flex', gap: '4px' }}>
                    <button
                      className="btn btn-sm btn-outline"
                      disabled={detailLoading}
                      onClick={() => openDetail(inv)}
                    >
                      Xem Chi Tiết
                    </button>
                    {['Issued', 'Draft'].includes(inv.status) && (
                      <button
                        className="btn btn-sm btn-primary"
                        style={{ backgroundColor: '#2eb85c', borderColor: '#2eb85c', color: '#fff' }}
                        onClick={() => openPayModal(inv)}
                      >
                        Thanh Toán
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* ─── MODAL: CHI TIẾT HÓA ĐƠN ─── */}
      {(detailLoading || detailModal) && (
        <div className="modal-backdrop">
          <div className="modal-content modal-lg">
            <div className="modal-header">
              <h3>Chi Tiết Hóa Đơn{detailModal ? ` — ${detailModal.invoice_number}` : ''}</h3>
              <button type="button" className="btn-close" onClick={() => setDetailModal(null)}>✕</button>
            </div>

            {detailLoading ? (
              <div className="modal-body text-center" style={{ padding: '40px' }}>⏳ Đang tải...</div>
            ) : detailModal && (
              <div className="modal-body">
                <div className="invoice-header text-center">
                  <img src="/icons/icon-192.png" alt="LuxHome" width="48" height="48" />
                  <h2>LuxHome Hotel &amp; Resorts</h2>
                  <p>123 Trần Phú, Quận 1, TP. Hồ Chí Minh | Hotline: 1900 8888</p>
                  <hr className="divider" />
                  <h3>HÓA ĐƠN GIAO DỊCH</h3>
                  <p>Số HĐ: <strong>{detailModal.invoice_number}</strong></p>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', margin: '16px 0' }}>
                  <div>
                    <p><strong>Khách hàng:</strong> {getCustomerName(detailModal)}</p>
                    <p><strong>Booking:</strong> #{detailModal.booking_id}</p>
                  </div>
                  <div>
                    <p><strong>Ngày nhận:</strong> {detailModal.booking?.checkin_date || '—'}</p>
                    <p><strong>Ngày trả:</strong> {detailModal.booking?.checkout_date || '—'}</p>
                  </div>
                </div>

                {/* Items */}
                {detailModal.items?.length > 0 && (
                  <div style={{ marginBottom: '16px' }}>
                    <h4>Dịch Vụ</h4>
                    <table className="custom-table">
                      <thead>
                        <tr><th>Tên dịch vụ</th><th>SL</th><th>Đơn giá</th><th>Thành tiền</th></tr>
                      </thead>
                      <tbody>
                        {detailModal.items.map((item, i) => (
                          <tr key={i}>
                            <td>{item.description || item.service_name}</td>
                            <td>{item.quantity}</td>
                            <td>{formatMoney(item.unit_price)}</td>
                            <td>{formatMoney(item.subtotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="invoice-summary" style={{ background: 'var(--bg-secondary, #f8f9fa)', padding: '16px', borderRadius: '8px' }}>
                  <p style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Tiền phòng:</span><strong>{formatMoney(detailModal.room_charge)}</strong>
                  </p>
                  <p style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Dịch vụ:</span><strong>{formatMoney(detailModal.service_charge)}</strong>
                  </p>
                  {parseFloat(detailModal.extra_fee) > 0 && (
                    <p style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Phụ phí:</span><strong>{formatMoney(detailModal.extra_fee)}</strong>
                    </p>
                  )}
                  <p style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Giảm giá:</span><strong>- {formatMoney(detailModal.discount_amount)}</strong>
                  </p>
                  <p style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>VAT (10%):</span><strong>{formatMoney(detailModal.tax_amount)}</strong>
                  </p>
                  <hr />
                  <p style={{ display: 'flex', justifyContent: 'space-between', fontSize: '18px', fontWeight: 'bold', color: 'var(--primary, #321fdb)' }}>
                    <span>Tổng thanh toán:</span>
                    <span>{formatMoney(detailModal.total_amount)}</span>
                  </p>
                </div>

                {/* Lịch sử thanh toán */}
                {detailModal.payments?.length > 0 && (
                  <div style={{ marginTop: '16px' }}>
                    <h4>Lịch Sử Thanh Toán</h4>
                    {detailModal.payments.map((p, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                        <span>{p.payment_method} — {p.transaction_ref || '—'}</span>
                        <strong>{formatMoney(p.amount)}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setDetailModal(null)}>Đóng</button>
              {detailModal && ['Issued', 'Draft'].includes(detailModal.status) && (
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ backgroundColor: '#2eb85c', borderColor: '#2eb85c', color: '#fff' }}
                  onClick={() => { setDetailModal(null); openPayModal(detailModal); }}
                >
                  Thanh Toán Ngay
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ─── MODAL: THANH TOÁN ─── */}
      {payModal && (
        <div className="modal-backdrop">
          <div className="modal-content">
            <div className="modal-header">
              <h3>Thanh Toán — {payModal.invoice_number}</h3>
              <button type="button" className="btn-close" onClick={() => setPayModal(null)}>✕</button>
            </div>
            <div className="modal-body">
              <div className="invoice-summary" style={{ background: 'var(--bg-secondary, #f8f9fa)', padding: '16px', borderRadius: '8px', marginBottom: '16px' }}>
                <p style={{ display: 'flex', justifyContent: 'space-between', fontSize: '18px', fontWeight: 'bold', color: 'var(--primary, #321fdb)' }}>
                  <span>Số tiền cần thu:</span>
                  <span>{formatMoney(payModal.total_amount)}</span>
                </p>
              </div>

              <div className="form-group">
                <label>Phương thức thanh toán</label>
                <select
                  className="form-control"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>Mã giao dịch / tham chiếu (tuỳ chọn)</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="VD: TXN20261005XXXX"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setPayModal(null)}>Huỷ</button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ backgroundColor: '#2eb85c', borderColor: '#2eb85c', color: '#fff' }}
                disabled={payLoading}
                onClick={handlePay}
              >
                {payLoading ? '⏳ Đang xử lý...' : 'Xác Nhận Thanh Toán ✓'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
