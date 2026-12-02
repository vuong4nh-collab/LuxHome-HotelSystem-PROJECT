const { v4: uuidv4 } = require('uuid');
const defaultAiService = require('./ai.service');

const FRIENDLY_BUSY_MESSAGE =
  'LuxBot đang bận một chút, quý khách vui lòng thử lại sau giây lát hoặc liên hệ lễ tân qua số hotline 1800-588-879 (nội bộ 0) để được hỗ trợ ngay ạ.';

const FRIENDLY_UNAVAILABLE_MESSAGE =
  'LuxBot đang bảo trì một chút, quý khách vui lòng liên hệ lễ tân qua số hotline 1800-588-879 (nội bộ 0) để được hỗ trợ ngay ạ.';

/**
 * Tạo các handler cho AI Concierge (hỗ trợ inject service khi unit test).
 */
const createAiHandlers = (aiService = defaultAiService) => {
  /**
   * POST /api/ai/concierge/chat
   * Nhận tin nhắn từ khách và trả lời thông qua AI Concierge.
   *
   * Body:
   *   - message        {string}  [Bắt buộc] Tin nhắn của khách
   *   - conversationId {string}  [Tùy chọn] ID phiên hội thoại. Nếu bỏ trống sẽ tạo mới.
   *   - bookingContext  {object}  [Tùy chọn] Thông tin đặt phòng để AI cá nhân hóa
   *       - guestName       {string}
   *       - roomNumber      {string}
   *       - roomType        {string}
   *       - checkinDate     {string}
   *       - checkoutDate    {string}
   *       - includesBreakfast {boolean}
   */
  const conciergeChatHandler = async (req, res) => {
    try {
      const { message, conversationId: clientConvId, bookingContext } = req.body || {};

      // Validate: message là bắt buộc
      if (!message || typeof message !== 'string' || message.trim().length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Trường "message" là bắt buộc và không được để trống.',
        });
      }

      if (message.trim().length > 2000) {
        return res.status(400).json({
          success: false,
          message: 'Tin nhắn quá dài. Vui lòng giới hạn dưới 2000 ký tự.',
        });
      }

      // Dùng conversationId từ client nếu có, nếu không thì tạo mới
      const conversationId = clientConvId || uuidv4();

      const result = await aiService.chatWithConcierge({
        conversationId,
        message: message.trim(),
        guestContext: bookingContext || null,
      });

      return res.json({
        success: true,
        data: {
          conversationId: result.conversationId,
          reply: result.reply,
          suggestedActions: result.suggestedActions,
          source: result.source,
          timestamp: new Date().toISOString(),
        },
      });
    } catch (err) {
      const status = aiService.extractErrorStatus(err);
      const isAuth = aiService.isAuthError(err);

      // Chỉ log chi tiết kỹ thuật ở backend, tuyệt đối không trả chuỗi JSON lỗi thô về client
      console.error('[AI Concierge] Chat request failed:', {
        status,
        code: err?.code,
        name: err?.name,
        message: err?.message,
      });

      if (isAuth) {
        return res.status(503).json({
          success: false,
          message: FRIENDLY_UNAVAILABLE_MESSAGE,
          error: 'AI_UNAVAILABLE',
        });
      }

      const isQuotaOrRate =
        status === 429 ||
        /quota|RESOURCE_EXHAUSTED|rate limit/i.test(String(err?.message || ''));

      return res.status(503).json({
        success: false,
        message: FRIENDLY_BUSY_MESSAGE,
        error: isQuotaOrRate ? 'QUOTA_EXCEEDED' : 'AI_TEMPORARILY_UNAVAILABLE',
      });
    }
  };

  /**
   * DELETE /api/ai/concierge/chat/:conversationId
   * Xóa lịch sử hội thoại (khi khách check-out hoặc bắt đầu lại).
   */
  const clearChatHandler = (req, res) => {
    const { conversationId } = req.params;
    if (!conversationId) {
      return res.status(400).json({ success: false, message: 'conversationId là bắt buộc.' });
    }
    aiService.clearConversation(conversationId);
    return res.json({ success: true, message: 'Lịch sử hội thoại đã được xóa.' });
  };

  /**
   * GET /api/ai/concierge/health
   * Kiểm tra trạng thái kết nối Gemini API (dùng cho healthcheck / admin).
   */
  const aiHealthHandler = async (req, res) => {
    const hasKey = !!process.env.GEMINI_API_KEY?.trim();
    const models = aiService.getModelChain();
    return res.json({
      success: true,
      data: {
        module: 'AI Concierge',
        status: hasKey ? 'READY' : 'NOT_CONFIGURED',
        geminiKeyConfigured: hasKey,
        model: models[0],
        fallbackModels: models.slice(1),
        timestamp: new Date().toISOString(),
      },
    });
  };

  return { conciergeChatHandler, clearChatHandler, aiHealthHandler };
};

const { conciergeChatHandler, clearChatHandler, aiHealthHandler } = createAiHandlers();

module.exports = {
  conciergeChatHandler,
  clearChatHandler,
  aiHealthHandler,
  createAiHandlers,
  FRIENDLY_BUSY_MESSAGE,
  FRIENDLY_UNAVAILABLE_MESSAGE,
};
