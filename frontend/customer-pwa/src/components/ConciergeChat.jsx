import React, { useCallback, useEffect, useRef, useState } from 'react';
import AccessibleDialog from './AccessibleDialog.jsx';
import {
  clearConciergeConversation,
  fetchConciergeHealth,
  getStoredConversationId,
  sendConciergeMessage,
  setStoredConversationId,
} from '../services/conciergeApi';

const WELCOME =
  'Xin chào! Em là LuxBot — trợ lý lễ tân ảo của LuxStay. Quý khách cần hỗ trợ về phòng, ăn uống, spa hay tham quan Đà Nẵng, cứ nhắn em nhé!';

const QUICK_PROMPTS = [
  { icon: '🍳', text: 'Giờ ăn sáng và nhà hàng ở đâu?' },
  { icon: '📶', text: 'Lấy mật khẩu WiFi thế nào?' },
  { icon: '🚗', text: 'Đặt xe đón sân bay được không?' },
];

const FRIENDLY_FALLBACK_ERROR =
  'LuxBot đang bận một chút, quý khách vui lòng thử lại sau giây lát hoặc liên hệ lễ tân qua số 1800-588-879 ạ.';

function getFriendlyErrorMessage(err) {
  const candidate = err?.response?.data?.message || err?.message || '';
  const trimmed = String(candidate).trim();
  if (
    !trimmed ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    trimmed.startsWith('<') ||
    /Network Error|timeout of|Request failed with status code|ECONN|ENOTFOUND|API_KEY/i.test(trimmed)
  ) {
    return FRIENDLY_FALLBACK_ERROR;
  }
  return trimmed;
}

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function ConciergeChat({
  bookingContext,
  onSuggestedAction,
  open: openProp,
  onOpenChange,
  compact = false,
}) {
  const [openInternal, setOpenInternal] = useState(false);
  const open = openProp !== undefined ? openProp : openInternal;
  const setOpen = onOpenChange || setOpenInternal;
  const [messages, setMessages] = useState([
    { id: 'welcome', role: 'assistant', text: WELCOME, at: new Date().toISOString() },
  ]);
  const [input, setInput] = useState('');
  const [suggestedActions, setSuggestedActions] = useState([]);
  const [conversationId, setConversationId] = useState(() => getStoredConversationId());
  const [sending, setSending] = useState(false);
  const [aiStatus, setAiStatus] = useState('unknown');
  const listRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    fetchConciergeHealth()
      .then((h) => setAiStatus(h?.geminiKeyConfigured ? 'ready' : 'offline'))
      .catch(() => setAiStatus('offline'));
  }, []);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, sending, open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const sendMessage = useCallback(
    async (text) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;

      const userMsg = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: trimmed,
        at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setSuggestedActions([]);
      setSending(true);

      try {
        const result = await sendConciergeMessage({
          message: trimmed,
          conversationId: conversationId || undefined,
          bookingContext: bookingContext || undefined,
        });
        setConversationId(result.conversationId);
        setStoredConversationId(result.conversationId);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: result.reply,
            at: result.timestamp || new Date().toISOString(),
          },
        ]);
        setSuggestedActions(result.suggestedActions || []);
      } catch (err) {
        const fallback = getFriendlyErrorMessage(err);
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            text: fallback,
            at: new Date().toISOString(),
            error: true,
          },
        ]);
      } finally {
        setSending(false);
      }
    },
    [bookingContext, conversationId, sending]
  );

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleReset = async () => {
    if (conversationId) {
      try {
        await clearConciergeConversation(conversationId);
      } catch {
        setStoredConversationId(null);
      }
    }
    setConversationId(null);
    setSuggestedActions([]);
    setMessages([
      { id: 'welcome', role: 'assistant', text: WELCOME, at: new Date().toISOString() },
    ]);
  };

  const handleActionClick = (action) => {
    if (onSuggestedAction) onSuggestedAction(action);
    if (action.action === 'CALL_RECEPTION') {
      window.location.href = 'tel:1800588879';
    }
    if (action.action === 'GET_WIFI_PASSWORD') {
      sendMessage('Cho tôi biết cách lấy mật khẩu WiFi tại LuxStay');
    }
  };

  return (
    <>
      <div className="concierge-fab-anchor" style={open ? { display: 'none' } : undefined}>
        <button
          type="button"
          className={`concierge-fab${compact ? ' is-compact' : ''}`}
          onClick={() => setOpen(true)}
          aria-label="Mở trợ lý LuxBot"
          tabIndex={open ? -1 : 0}
        >
          <span className="concierge-fab-icon">💬</span>
          <span className="concierge-fab-label">LuxBot</span>
        </button>
      </div>

      {open && (
        <AccessibleDialog
          className="concierge-panel"
          ariaLabelledBy="concierge-dialog-title"
          onClose={() => setOpen(false)}
        >
          <header className="concierge-header">
            <div>
              <div className="concierge-title" id="concierge-dialog-title" role="heading" aria-level="2">
                <span className="concierge-avatar" aria-hidden="true">🤖</span> LuxBot Concierge
              </div>
              <div className={`concierge-subtitle${aiStatus === 'ready' ? ' is-online' : ''}`}>
                {aiStatus === 'ready' ? 'Trực tuyến 24/7' : 'Hỗ trợ nhanh 24/7 — Lễ tân 1800-588-879'}
              </div>
            </div>
            <div className="concierge-header-actions">
              <button type="button" className="concierge-icon-btn" onClick={handleReset} title="Cuộc trò chuyện mới" aria-label="Bắt đầu cuộc trò chuyện mới">
                ↺
              </button>
              <button type="button" className="concierge-icon-btn" onClick={() => setOpen(false)} aria-label="Đóng">
                ✕
              </button>
            </div>
          </header>

          <div className="concierge-messages" ref={listRef}>
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`concierge-bubble-wrap ${msg.role === 'user' ? 'is-user' : 'is-bot'}`}
              >
                <div className={`concierge-bubble ${msg.error ? 'is-error' : ''}`}>{msg.text}</div>
                <span className="concierge-time">{formatTime(msg.at)}</span>
              </div>
            ))}
            {sending && (
              <div className="concierge-bubble-wrap is-bot">
                <div className="concierge-bubble concierge-typing">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}
          </div>

          {suggestedActions.length > 0 && (
            <div className="concierge-actions">
              {suggestedActions.map((act) => (
                <button
                  key={act.action}
                  type="button"
                  className="concierge-action-chip"
                  onClick={() => handleActionClick(act)}
                >
                  {act.label}
                </button>
              ))}
            </div>
          )}

          {messages.length === 1 && (
            <div className="concierge-quick" role="group" aria-label="Gợi ý câu hỏi">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q.text}
                  type="button"
                  className="concierge-quick-chip"
                  disabled={sending}
                  onClick={() => sendMessage(q.text)}
                >
                  <span aria-hidden="true">{q.icon}</span>
                  {q.text}
                </button>
              ))}
            </div>
          )}

          <form className="concierge-input-row" onSubmit={handleSubmit}>
            <input
              ref={inputRef}
              type="text"
              className="concierge-input"
              placeholder="Nhắn tin cho LuxBot..."
              value={input}
              maxLength={2000}
              disabled={sending}
              onChange={(e) => setInput(e.target.value)}
            />
            <button type="submit" className="concierge-send" disabled={sending || !input.trim()} aria-label="Gửi tin nhắn">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 12h14M13 5l7 7-7 7" />
              </svg>
            </button>
          </form>
        </AccessibleDialog>
      )}
    </>
  );
}
