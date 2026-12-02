const { GoogleGenAI } = require('@google/genai');
const { CONCIERGE_SYSTEM_PROMPT } = require('./prompts/concierge.prompt');

// Khởi tạo Gemini client lazy (Singleton) để tránh cảnh báo khi chạy fallback/FAQ không cần API key
let genAIClient = null;
const getGenAIClient = () => {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured');
    err.code = 'GEMINI_KEY_ERROR';
    err.status = 503;
    throw err;
  }
  if (!genAIClient) {
    genAIClient = new GoogleGenAI({ apiKey });
  }
  return genAIClient;
};

// In-memory conversation store: { [conversationId]: history[] }
// Trong production, nên dùng Redis để scale ngang.
const conversationStore = new Map();

// In-memory response cache cho các câu hỏi lặp lại
const responseCache = new Map();
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 phút
const MAX_CACHE_ENTRIES = 200;

const DEFAULT_MODEL_CHAIN = [
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
];

const DEFAULT_RETRY_ATTEMPTS = 3;
const DEFAULT_RETRY_BASE_DELAY_MS = 1000;

/**
 * Lấy danh sách model theo thứ tự ưu tiên (model chính -> model dự phòng).
 * @returns {string[]}
 */
const getModelChain = () => {
  const envPrimary = process.env.GEMINI_MODEL?.trim();
  const envFallbacks = (process.env.GEMINI_FALLBACK_MODELS || '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);

  const combined = [
    ...(envPrimary ? [envPrimary] : []),
    ...envFallbacks,
    ...DEFAULT_MODEL_CHAIN,
  ];
  return [...new Set(combined)];
};

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Trích xuất HTTP status / error code từ các định dạng lỗi khác nhau của SDK Gemini hoặc HTTP client.
 * @param {any} err
 * @returns {number|undefined}
 */
const extractErrorStatus = (err) => {
  if (!err) return undefined;
  const direct = err.status ?? err.statusCode ?? err.error?.code ?? err.response?.status;
  if (typeof direct === 'number') return direct;
  if (typeof direct === 'string' && /^\d+$/.test(direct)) return Number(direct);

  const msg = typeof err.message === 'string' ? err.message.trim() : '';
  if (msg.startsWith('{')) {
    try {
      const parsed = JSON.parse(msg);
      const nested = parsed?.error?.code ?? parsed?.code ?? parsed?.status;
      if (typeof nested === 'number') return nested;
      if (typeof nested === 'string' && /^\d+$/.test(nested)) return Number(nested);
    } catch {
      // Ignore malformed JSON
    }
  }
  return undefined;
};

/**
 * Kiểm tra lỗi có phải lỗi xác thực / API key không (fail fast, không retry/fallback vô ích).
 * @param {any} err
 * @returns {boolean}
 */
const isAuthError = (err) => {
  if (!err) return false;
  if (err.code === 'GEMINI_KEY_ERROR') return true;
  const status = extractErrorStatus(err);
  if (status === 401 || status === 403) return true;
  const msg = String(err.message || '');
  return /API_KEY|API key not valid|PERMISSION_DENIED|UNAUTHENTICATED/i.test(msg);
};

/**
 * Kiểm tra lỗi tạm thời có thể retry với exponential backoff (503, 429, quá tải, lỗi mạng tạm thời).
 * @param {any} err
 * @returns {boolean}
 */
const isRetryableError = (err) => {
  if (!err || isAuthError(err)) return false;
  const status = extractErrorStatus(err);
  if (status === 503 || status === 429) return true;

  const code = String(err.code || '').toUpperCase();
  if (code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'EAI_AGAIN') return true;

  const msg = String(err.message || '');
  return /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded|Too Many Requests|rate limit|quota/i.test(msg);
};

/**
 * Thực thi một tác vụ bất đồng bộ với retry + exponential backoff khi gặp 503/429.
 * @param {Function} fn - Hàm async trả về kết quả
 * @param {number|object} retriesOrOptions - Số lần thử (mặc định 3) hoặc object cấu hình
 * @returns {Promise<any>}
 */
async function callWithRetry(fn, retriesOrOptions = DEFAULT_RETRY_ATTEMPTS) {
  const options =
    typeof retriesOrOptions === 'number'
      ? { retries: retriesOrOptions }
      : (retriesOrOptions || {});

  const retries = options.retries ?? DEFAULT_RETRY_ATTEMPTS;
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
  const sleep = options.sleep ?? defaultSleep;

  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (err) {
      if (isRetryableError(err) && i < retries - 1) {
        const delayMs = baseDelayMs * (2 ** i);
        if (delayMs > 0) {
          await sleep(delayMs);
        }
        continue;
      }
      throw err;
    }
  }
}

/**
 * Chuẩn hóa văn bản tiếng Việt (bỏ dấu, chữ thường, bỏ dấu câu thừa) để so khớp FAQ và cache.
 * @param {string} text
 * @returns {string}
 */
const normalizeText = (text) =>
  String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Tạo lời chào cá nhân hóa nếu có tên khách.
 * @param {object|null} guestContext
 * @returns {string}
 */
const buildGreetingPrefix = (guestContext) =>
  guestContext?.guestName ? `Dạ chào ${guestContext.guestName}, ` : 'Dạ ';

/**
 * Trả lời cứng từ dữ liệu khách sạn cho 3 nhóm câu hỏi phổ biến (không cần gọi AI).
 * Đảm bảo chatbot vẫn hoạt động khi model AI quá tải hoặc mất kết nối.
 * @param {string} message
 * @param {object|null} guestContext
 * @returns {string|null}
 */
const matchHardcodedFallback = (message, guestContext = null) => {
  const normalized = normalizeText(message);
  if (!normalized) return null;

  const prefix = buildGreetingPrefix(guestContext);

  // 1. Giờ ăn sáng & nhà hàng
  const isBreakfastFaq =
    normalized === normalizeText('Giờ ăn sáng và nhà hàng ở đâu?') ||
    /\b(gio an sang|an sang|buffet sang|bua sang|breakfast)\b/.test(normalized) ||
    /\b(nha hang|ocean palace)\b.*\b(o dau|may gio|gio mo cua|tang may)\b/.test(normalized);

  if (isBreakfastFaq && !/\b(spa|massage|wifi|san bay|airport|thue xe may)\b/.test(normalized)) {
    let breakfastNote =
      'Buffet sáng đã bao gồm cho các hạng phòng Deluxe, Suite và Family.';
    if (guestContext?.includesBreakfast === true) {
      breakfastNote = 'Gói phòng của quý khách ĐÃ BAO GỒM buffet sáng miễn phí ạ.';
    } else if (guestContext?.includesBreakfast === false) {
      breakfastNote =
        'Gói phòng hiện tại chưa bao gồm ăn sáng, quý khách có thể dùng bữa tại nhà hàng hoặc đăng ký thêm tại quầy lễ tân ạ.';
    }

    return (
      `${prefix}Nhà hàng **Ocean Palace** tại **Tầng 2** phục vụ **Buffet ăn sáng từ 06:00 đến 10:00** hàng ngày. ` +
      `${breakfastNote}\n` +
      `Ngoài ra, nhà hàng phục vụ A-la-carte trưa & tối từ **11:00 – 22:00**, Sky Bar & Lounge tại **Tầng 10** mở cửa **17:00 – 23:00**, và dịch vụ phòng (Room Service) phục vụ **24/7** (gọi số nội bộ **0**). ` +
      `Quý khách có muốn xem thêm thực đơn nhà hàng không ạ?`
    );
  }

  // 2. Mật khẩu WiFi
  const isWifiFaq =
    normalized === normalizeText('Lấy mật khẩu WiFi thế nào?') ||
    normalized === normalizeText('Cho tôi biết cách lấy mật khẩu WiFi tại LuxStay') ||
    /\b(wifi|wi fi)\b/.test(normalized);

  if (isWifiFaq && !/\b(spa|massage|an sang|san bay|airport)\b/.test(normalized)) {
    return (
      `${prefix}tại LuxStay quý khách sử dụng mạng WiFi miễn phí tên **LuxStay_Guest**. ` +
      `Quý khách có thể xem **mật khẩu WiFi trên thẻ chào mừng đặt trong phòng**, hoặc nhận trực tiếp tại **quầy lễ tân (Tầng 1)** / gọi hotline miễn phí **1800-588-879** (số nội bộ **0**). ` +
      `Nếu cần hỗ trợ kết nối ngay, quý khách bấm nút gọi lễ tân bên dưới nhé!`
    );
  }

  // 3. Đặt xe đưa đón sân bay
  const isAirportTransferFaq =
    normalized === normalizeText('Đặt xe đón sân bay được không?') ||
    /\b(dat xe|dua don|don|tien|taxi|xe)\b.*\b(san bay|airport)\b/.test(normalized) ||
    /\b(san bay|airport)\b.*\b(dat xe|dua don|don|tien|taxi|xe|gia)\b/.test(normalized);

  if (isAirportTransferFaq && !/\b(spa|massage|an sang|wifi)\b/.test(normalized)) {
    return (
      `${prefix}LuxStay có dịch vụ **xe Sedan đưa/tiễn sân bay** với chi phí **350.000 VNĐ/chuyến**. ` +
      `Quý khách vui lòng **đặt trước ít nhất 2 tiếng** qua **quầy lễ tân (Tầng 1)**, hotline **1800-588-879** (số nội bộ **0**), hoặc chọn mục **Đặt xe đưa đón** ngay trên ứng dụng. ` +
      `Quý khách cần đặt xe cho khung giờ nào để em hỗ trợ chuyển thông tin ạ?`
    );
  }

  return null;
};

/**
 * Tạo khóa cache dựa trên câu hỏi, ngữ cảnh khách và ngữ cảnh lượt trước (nếu có).
 */
const buildCacheKey = (message, guestContext, history) => {
  const normMsg = normalizeText(message);
  const ctxKey = guestContext
    ? JSON.stringify({
        guestName: guestContext.guestName || '',
        roomType: guestContext.roomType || '',
        includesBreakfast: guestContext.includesBreakfast ?? null,
      })
    : 'anon';
  const prevTurn =
    history.length > 0
      ? normalizeText(history[history.length - 1]?.parts?.[0]?.text || '').slice(0, 120)
      : 'root';
  return `${normMsg}::${ctxKey}::${prevTurn}`;
};

const getCachedReply = (cacheKey, now = Date.now()) => {
  const entry = responseCache.get(cacheKey);
  if (!entry) return null;
  if (now > entry.expiresAt) {
    responseCache.delete(cacheKey);
    return null;
  }
  return entry;
};

const setCachedReply = (cacheKey, value, now = Date.now()) => {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) {
      responseCache.delete(oldestKey);
    }
  }
  responseCache.set(cacheKey, {
    ...value,
    expiresAt: now + CACHE_TTL_MS,
  });
};

/**
 * Xây dựng system instruction với ngữ cảnh khách hàng.
 */
const buildSystemInstruction = (guestContext) => {
  let systemInstruction = CONCIERGE_SYSTEM_PROMPT;
  if (guestContext) {
    systemInstruction += `\n\n## THÔNG TIN KHÁCH ĐANG CHAT\n`;
    if (guestContext.guestName) systemInstruction += `- Tên khách: ${guestContext.guestName}\n`;
    if (guestContext.roomNumber) systemInstruction += `- Số phòng: ${guestContext.roomNumber}\n`;
    if (guestContext.roomType) systemInstruction += `- Loại phòng: ${guestContext.roomType}\n`;
    if (guestContext.checkinDate) systemInstruction += `- Ngày check-in: ${guestContext.checkinDate}\n`;
    if (guestContext.checkoutDate) systemInstruction += `- Ngày check-out: ${guestContext.checkoutDate}\n`;
    if (guestContext.includesBreakfast !== undefined) {
      systemInstruction += `- Ăn sáng: ${guestContext.includesBreakfast ? 'ĐÃ BAO GỒM trong gói phòng' : 'KHÔNG bao gồm'}\n`;
    }
  }
  return systemInstruction;
};

/**
 * Lấy hoặc khởi tạo lịch sử hội thoại của một phòng/khách.
 * @param {string} conversationId - UUID phiên hội thoại
 * @returns {Array} Mảng lịch sử tin nhắn (định dạng Gemini)
 */
const getOrCreateHistory = (conversationId) => {
  if (!conversationStore.has(conversationId)) {
    conversationStore.set(conversationId, []);
  }
  return conversationStore.get(conversationId);
};

const appendConversationTurn = (conversationId, history, userMessage, reply) => {
  history.push({ role: 'user', parts: [{ text: userMessage }] });
  history.push({ role: 'model', parts: [{ text: reply }] });

  // Giới hạn lịch sử tối đa 20 lượt (40 tin nhắn) để tránh vượt context window
  if (history.length > 40) {
    conversationStore.set(conversationId, history.slice(-40));
  }
};

/**
 * Gọi Gemini với cơ chế retry + fallback lần lượt qua danh sách model.
 */
const generateWithFallbackModels = async ({
  message,
  history,
  systemInstruction,
  models = getModelChain(),
  retryOptions = {},
  generateFn = null,
}) => {
  const invokeModel =
    generateFn ||
    (async (modelName) => {
      const client = getGenAIClient();
      const chat = client.chats.create({
        model: modelName,
        config: {
          systemInstruction,
          temperature: 0.7,
          maxOutputTokens: 512,
          topP: 0.9,
        },
        history,
      });
      const result = await chat.sendMessage({ message });
      return result?.text;
    });

  let lastError = null;
  for (let idx = 0; idx < models.length; idx++) {
    const modelName = models[idx];
    try {
      const reply = await callWithRetry(() => invokeModel(modelName), retryOptions);
      if (!reply || !String(reply).trim()) {
        throw new Error(`Empty response from model ${modelName}`);
      }
      return { reply: String(reply).trim(), model: modelName };
    } catch (err) {
      lastError = err;
      if (isAuthError(err)) {
        throw err;
      }
      if (idx < models.length - 1) {
        console.warn(
          `[AI Concierge] Model ${modelName} failed (${extractErrorStatus(err) || err.code || 'ERR'}), falling back to ${models[idx + 1]}`
        );
      }
    }
  }

  throw lastError || new Error('All AI models failed');
};

/**
 * Gửi tin nhắn đến AI Concierge và nhận phản hồi.
 * Thứ tự xử lý:
 *   1. Hardcoded FAQ cho 3 nhóm câu hỏi phổ biến (không cần gọi AI)
 *   2. Response Cache cho các câu hỏi lặp lại
 *   3. Gemini API với retry (exponential backoff) + fallback model
 *
 * @param {object} params
 * @param {string} params.conversationId - ID phiên hội thoại (để duy trì ngữ cảnh)
 * @param {string} params.message - Tin nhắn từ khách
 * @param {object|null} params.guestContext - Ngữ cảnh khách hàng (tên, số phòng, booking...) nếu có
 * @param {object} [params._testDeps] - Dependency injection phục vụ unit test
 * @returns {Promise<{reply: string, conversationId: string, suggestedActions: Array, source: string, model: string|null}>}
 */
const chatWithConcierge = async ({
  conversationId,
  message,
  guestContext = null,
  _testDeps = {},
}) => {
  const history = getOrCreateHistory(conversationId);

  // 1. Hardcoded FAQ fallback: hoạt động ngay cả khi model sập hoặc chưa cấu hình API key
  const faqReply = matchHardcodedFallback(message, guestContext);
  if (faqReply) {
    appendConversationTurn(conversationId, history, message, faqReply);
    return {
      reply: faqReply,
      conversationId,
      suggestedActions: buildSuggestedActions(message, faqReply),
      source: 'faq',
      model: null,
    };
  }

  // 2. Cache cho các câu hỏi lặp lại
  const cacheKey = buildCacheKey(message, guestContext, history);
  const cached = getCachedReply(cacheKey);
  if (cached) {
    appendConversationTurn(conversationId, history, message, cached.reply);
    return {
      reply: cached.reply,
      conversationId,
      suggestedActions: buildSuggestedActions(message, cached.reply),
      source: 'cache',
      model: cached.model,
    };
  }

  // 3. Gọi Gemini với retry (exponential backoff) & fallback model
  const systemInstruction = buildSystemInstruction(guestContext);
  const { reply, model } = await generateWithFallbackModels({
    message,
    history,
    systemInstruction,
    models: _testDeps.models || getModelChain(),
    retryOptions: _testDeps.retryOptions,
    generateFn: _testDeps.generateFn,
  });

  setCachedReply(cacheKey, { reply, model });
  appendConversationTurn(conversationId, history, message, reply);

  return {
    reply,
    conversationId,
    suggestedActions: buildSuggestedActions(message, reply),
    source: 'ai',
    model,
  };
};

/**
 * Xóa lịch sử hội thoại (khi khách bắt đầu phiên mới hoặc check-out)
 * @param {string} conversationId
 */
const clearConversation = (conversationId) => {
  conversationStore.delete(conversationId);
};

/**
 * Xóa cache phản hồi (phục vụ kiểm thử hoặc làm mới dữ liệu)
 */
const clearCache = () => {
  responseCache.clear();
};

/**
 * Tạo danh sách gợi ý hành động nhanh dựa trên nội dung tin nhắn.
 * (Rule-based, không cần thêm AI call)
 * @param {string} userMessage
 * @param {string} aiReply
 * @returns {Array<{label: string, action: string}>}
 */
const buildSuggestedActions = (userMessage, aiReply) => {
  const lowerMsg = (userMessage + ' ' + aiReply).toLowerCase();
  const actions = [];

  if (lowerMsg.includes('ăn sáng') || lowerMsg.includes('nhà hàng') || lowerMsg.includes('menu') || lowerMsg.includes('breakfast')) {
    actions.push({ label: '🍳 Xem thực đơn nhà hàng', action: 'VIEW_RESTAURANT_MENU' });
  }
  if (lowerMsg.includes('dịch vụ') || lowerMsg.includes('gọi đồ') || lowerMsg.includes('room service') || lowerMsg.includes('đặt đồ')) {
    actions.push({ label: '🛎 Gọi dịch vụ phòng', action: 'ORDER_ROOM_SERVICE' });
  }
  if (lowerMsg.includes('spa') || lowerMsg.includes('massage') || lowerMsg.includes('đặt lịch')) {
    actions.push({ label: '💆 Đặt lịch Spa', action: 'BOOK_SPA' });
  }
  if (lowerMsg.includes('check-out') || lowerMsg.includes('trả phòng') || lowerMsg.includes('hóa đơn') || lowerMsg.includes('thanh toán')) {
    actions.push({ label: '🧾 Xem hóa đơn của tôi', action: 'VIEW_INVOICE' });
  }
  if (lowerMsg.includes('wifi') || lowerMsg.includes('mật khẩu')) {
    actions.push({ label: '📶 Lấy mật khẩu WiFi', action: 'GET_WIFI_PASSWORD' });
  }
  if (lowerMsg.includes('sân bay') || lowerMsg.includes('taxi') || lowerMsg.includes('xe') || lowerMsg.includes('transport')) {
    actions.push({ label: '🚕 Đặt xe đưa đón', action: 'BOOK_TRANSPORT' });
  }

  // Mặc định: luôn có nút liên hệ lễ tân
  if (actions.length === 0 || actions.length > 3) {
    actions.push({ label: '📞 Gọi quầy lễ tân', action: 'CALL_RECEPTION' });
  }

  return actions.slice(0, 3); // Tối đa 3 gợi ý để giao diện gọn
};

module.exports = {
  chatWithConcierge,
  clearConversation,
  clearCache,
  callWithRetry,
  matchHardcodedFallback,
  getModelChain,
  extractErrorStatus,
  isAuthError,
  isRetryableError,
};
