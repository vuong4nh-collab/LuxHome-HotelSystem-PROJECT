'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const aiService = require('../src/modules/ai/ai.service');
const {
  createAiHandlers,
  FRIENDLY_BUSY_MESSAGE,
  FRIENDLY_UNAVAILABLE_MESSAGE,
} = require('../src/modules/ai/ai.controller');

const makeRes = () => {
  const res = {
    _status: 200,
    _body: null,
    status(code) {
      this._status = code;
      return this;
    },
    json(payload) {
      this._body = payload;
      return this;
    },
  };
  return res;
};

test('callWithRetry retries on 503 and 429 with exponential backoff (1s, 2s) and succeeds', async () => {
  const sleeps = [];
  let attempts = 0;

  const result = await aiService.callWithRetry(
    async () => {
      attempts += 1;
      if (attempts === 1) {
        const err = new Error('{"error":{"code":503,"message":"The model is overloaded.","status":"UNAVAILABLE"}}');
        err.status = 503;
        throw err;
      }
      if (attempts === 2) {
        throw new Error('{"error":{"code":429,"message":"Resource exhausted","status":"RESOURCE_EXHAUSTED"}}');
      }
      return 'ok';
    },
    {
      retries: 3,
      baseDelayMs: 1000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    }
  );

  assert.equal(result, 'ok');
  assert.equal(attempts, 3);
  assert.deepEqual(sleeps, [1000, 2000]);
});

test('callWithRetry does not retry non-retryable 400 or auth errors', async () => {
  const sleeps = [];
  let attempts = 0;

  await assert.rejects(
    () =>
      aiService.callWithRetry(
        async () => {
          attempts += 1;
          const err = new Error('API_KEY_INVALID');
          err.status = 403;
          throw err;
        },
        {
          retries: 3,
          baseDelayMs: 1000,
          sleep: async (ms) => sleeps.push(ms),
        }
      ),
    /API_KEY_INVALID/
  );

  assert.equal(attempts, 1);
  assert.deepEqual(sleeps, []);
});

test('chatWithConcierge falls back to secondary model when primary model fails', async () => {
  aiService.clearCache();
  aiService.clearConversation('conv-fallback');

  const calledModels = [];
  const result = await aiService.chatWithConcierge({
    conversationId: 'conv-fallback',
    message: 'Hồ bơi mở cửa mấy giờ vậy?',
    _testDeps: {
      models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
      retryOptions: { retries: 2, baseDelayMs: 0 },
      generateFn: async (model) => {
        calledModels.push(model);
        if (model === 'gemini-2.5-pro') {
          const err = new Error('{"error":{"code":503,"message":"Overloaded"}}');
          err.status = 503;
          throw err;
        }
        return 'Dạ hồ bơi vô cực tại Tầng 9 mở cửa từ 07:00 đến 21:00 hàng ngày ạ.';
      },
    },
  });

  assert.deepEqual(calledModels, ['gemini-2.5-pro', 'gemini-2.5-pro', 'gemini-2.5-flash']);
  assert.equal(result.model, 'gemini-2.5-flash');
  assert.equal(result.source, 'ai');
  assert.match(result.reply, /07:00/);
});

test('chatWithConcierge fails fast on auth errors without cycling fallback models', async () => {
  aiService.clearCache();
  aiService.clearConversation('conv-auth');

  const calledModels = [];
  await assert.rejects(
    () =>
      aiService.chatWithConcierge({
        conversationId: 'conv-auth',
        message: 'Khách sạn có bãi đỗ xe không?',
        _testDeps: {
          models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
          retryOptions: { retries: 3, baseDelayMs: 0 },
          generateFn: async (model) => {
            calledModels.push(model);
            const err = new Error('API key not valid');
            err.status = 401;
            throw err;
          },
        },
      }),
    /API key not valid/
  );

  assert.deepEqual(calledModels, ['gemini-2.5-flash']);
});

test('hardcoded FAQ answers the 3 quick prompts and variations without calling AI', async () => {
  const quickPrompts = [
    { msg: 'Giờ ăn sáng và nhà hàng ở đâu?', expect: /Ocean Palace.*06:00.*10:00/i },
    { msg: 'Lấy mật khẩu WiFi thế nào?', expect: /LuxStay_Guest/i },
    { msg: 'Đặt xe đón sân bay được không?', expect: /350\.000 VNĐ/i },
    { msg: 'Cho tôi biết cách lấy mật khẩu WiFi tại LuxStay', expect: /LuxStay_Guest/i },
    { msg: 'gio an sang may gio?', expect: /06:00/i },
    { msg: 'mat khau wifi la gi', expect: /LuxStay_Guest/i },
    { msg: 'dat xe san bay', expect: /350\.000/i },
  ];

  let aiCalls = 0;
  for (let i = 0; i < quickPrompts.length; i++) {
    const convId = `conv-faq-${i}`;
    aiService.clearConversation(convId);
    const res = await aiService.chatWithConcierge({
      conversationId: convId,
      message: quickPrompts[i].msg,
      guestContext: { guestName: 'Minh', includesBreakfast: true },
      _testDeps: {
        generateFn: async () => {
          aiCalls += 1;
          throw new Error('Should not be called');
        },
      },
    });
    assert.equal(res.source, 'faq');
    assert.equal(res.model, null);
    assert.match(res.reply, quickPrompts[i].expect);
    assert.match(res.reply, /Minh/);
  }

  assert.equal(aiCalls, 0);
});

test('response cache serves repeated standalone questions without extra AI calls and isolates follow-ups', async () => {
  aiService.clearCache();
  aiService.clearConversation('conv-cache-1');
  aiService.clearConversation('conv-cache-2');

  let aiCalls = 0;
  const generateFn = async () => {
    aiCalls += 1;
    return `Phản hồi lần ${aiCalls}: Spa tầng 3 mở từ 09:00 đến 21:00 ạ.`;
  };

  const first = await aiService.chatWithConcierge({
    conversationId: 'conv-cache-1',
    message: 'Spa mở cửa đến mấy giờ?',
    _testDeps: { generateFn },
  });
  assert.equal(first.source, 'ai');
  assert.equal(aiCalls, 1);

  const second = await aiService.chatWithConcierge({
    conversationId: 'conv-cache-2',
    message: '  spa mở cửa đến mấy giờ  ',
    _testDeps: { generateFn },
  });
  assert.equal(second.source, 'cache');
  assert.equal(second.reply, first.reply);
  assert.equal(aiCalls, 1);

  // Follow-up in a conversation with different history should NOT collide with a different root turn
  const followUp = await aiService.chatWithConcierge({
    conversationId: 'conv-cache-1',
    message: 'Còn giá dịch vụ thì sao?',
    _testDeps: {
      generateFn: async () => {
        aiCalls += 1;
        return 'Bảng giá Spa bắt đầu từ 400.000 VNĐ ạ.';
      },
    },
  });
  assert.equal(followUp.source, 'ai');
  assert.equal(aiCalls, 2);
});

test('conciergeChatHandler catches raw Gemini JSON errors and returns friendly Vietnamese message without calling next()', async () => {
  let nextCalled = false;
  const { conciergeChatHandler } = createAiHandlers({
    ...aiService,
    chatWithConcierge: async () => {
      const err = new Error(
        '{"error":{"code":503,"message":"The model is overloaded. Please try again later.","status":"UNAVAILABLE"}}'
      );
      err.status = 503;
      throw err;
    },
  });

  const req = { body: { message: 'Gợi ý tour Đà Nẵng giúp tôi' } };
  const res = makeRes();

  await conciergeChatHandler(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res._status, 503);
  assert.equal(res._body.success, false);
  assert.equal(res._body.message, FRIENDLY_BUSY_MESSAGE);
  assert.ok(!res._body.message.includes('{'));
  assert.ok(!res._body.message.includes('UNAVAILABLE'));
});

test('conciergeChatHandler returns friendly unavailable message on missing/invalid API key', async () => {
  const { conciergeChatHandler } = createAiHandlers({
    ...aiService,
    chatWithConcierge: async () => {
      const err = new Error('GEMINI_API_KEY is not configured');
      err.code = 'GEMINI_KEY_ERROR';
      err.status = 503;
      throw err;
    },
  });

  const req = { body: { message: 'Cho tôi hỏi về dịch vụ phòng' } };
  const res = makeRes();
  await conciergeChatHandler(req, res, () => {});

  assert.equal(res._status, 503);
  assert.equal(res._body.success, false);
  assert.equal(res._body.message, FRIENDLY_UNAVAILABLE_MESSAGE);
  assert.equal(res._body.error, 'AI_UNAVAILABLE');
});
