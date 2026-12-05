import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, XCircle, Clock, RefreshCw, ArrowLeft, ClipboardList } from 'lucide-react';
import api from '../api';
import { getPaymentAccessToken, paymentAccessConfig } from '../paymentAccess';

const POLL_INTERVAL_MS = 2500;

export default function PaymentResultView({ txnRef, onBackHome, onViewOrders }) {
  const [state, setState] = useState('loading'); // loading | pending | success | failed | expired | error
  const [info, setInfo] = useState(null);
  const [errMsg, setErrMsg] = useState('');

  const fetchStatus = useCallback(async () => {
    if (!txnRef) {
      setState('error');
      setErrMsg('Thiếu mã tham chiếu giao dịch (?ref=...) trên đường dẫn.');
      return null;
    }
    try {
      const { data } = await api.get(
        `/payments/${encodeURIComponent(txnRef)}/status`,
        paymentAccessConfig(getPaymentAccessToken(txnRef))
      );
      const payload = data?.data;
      setInfo(payload);
      const st = String(payload?.status || '').toLowerCase();
      if (st === 'success') setState('success');
      else if (st === 'failed') setState('failed');
      else if (st === 'expired') setState('expired');
      else setState('pending');
      setErrMsg('');
      return st;
    } catch (err) {
      setState('error');
      setErrMsg(err.response?.data?.message || 'Không thể kiểm tra trạng thái giao dịch.');
      return null;
    }
  }, [txnRef]);

  useEffect(() => {
    let active = true;
    let timerId = null;

    const poll = async () => {
      const st = await fetchStatus();
      if (!active) return;
      if (st === 'pending') {
        timerId = setTimeout(poll, POLL_INTERVAL_MS);
      }
    };

    poll();
    return () => {
      active = false;
      if (timerId) clearTimeout(timerId);
    };
  }, [fetchStatus]);

  return (
    <main className="auth-required-screen" style={{ maxWidth: 520, margin: '28px auto', padding: 24 }}>
      {state === 'loading' && (
        <>
          <RefreshCw size={44} className="spin-icon" style={{ color: '#6D28D9' }} />
          <h2>Đang xác minh giao dịch...</h2>
          <p>Hệ thống đang kiểm tra trạng thái thực tế từ máy chủ thanh toán.</p>
        </>
      )}

      {state === 'pending' && (
        <>
          <Clock size={48} style={{ color: '#D97706' }} />
          <h2>Đang chờ xác nhận thanh toán</h2>
          <p>
            Mã giao dịch: <strong>{txnRef}</strong>
          </p>
          <p style={{ fontSize: 13, color: '#6B7280' }}>
            {info?.provider === 'QRCode'
              ? 'Chờ khách sạn xác nhận giao dịch chuyển khoản VietQR.'
              : 'Đang chờ cổng thanh toán gửi IPN/callback. Trang sẽ tự động cập nhật.'}
          </p>
          <button type="button" className="auth-submit" onClick={fetchStatus} style={{ marginTop: 12 }}>
            <RefreshCw size={15} /> Kiểm tra lại ngay
          </button>
        </>
      )}

      {state === 'success' && (
        <>
          <CheckCircle2 size={56} style={{ color: '#16A34A' }} />
          <h2>Thanh toán thành công!</h2>
          <p>
            Đơn hàng <strong>{info?.orderId || txnRef}</strong> đã được xác nhận thanh toán.
          </p>
          {info?.amount > 0 && (
            <p style={{ fontSize: 18, fontWeight: 700, color: '#16A34A' }}>
              {Number(info.amount).toLocaleString('vi-VN')} đ
            </p>
          )}
          <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button type="button" className="auth-submit" onClick={onViewOrders}>
              <ClipboardList size={15} /> Xem đơn hàng
            </button>
            <button type="button" className="header-logout-btn" onClick={onBackHome}>
              <ArrowLeft size={15} /> Về trang chủ
            </button>
          </div>
        </>
      )}

      {(state === 'failed' || state === 'expired' || state === 'error') && (
        <>
          <XCircle size={54} style={{ color: '#DC2626' }} />
          <h2>
            {state === 'expired'
              ? 'Giao dịch đã hết hạn'
              : state === 'error'
                ? 'Không tìm thấy giao dịch'
                : 'Thanh toán không thành công'}
          </h2>
          <p>{errMsg || `Giao dịch ${txnRef} chưa hoàn tất hoặc đã bị hủy.`}</p>
          <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button type="button" className="auth-submit" onClick={onViewOrders}>
              <ClipboardList size={15} /> Thử lại trong Đơn hàng
            </button>
            <button type="button" className="header-logout-btn" onClick={onBackHome}>
              <ArrowLeft size={15} /> Về trang chủ
            </button>
          </div>
        </>
      )}
    </main>
  );
}
