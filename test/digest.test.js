/**
 * TypeScript daily digest behavior tests.
 */
const test = require('node:test');
const assert = require('node:assert');
const digestService = require('../dist/services/daily-digest');

const sample = {
  date: '2026-12-15',
  total: 7,
  stats: { changed: 3, errors: 1, ok: 3 },
  projects: [
    {
      icon: '🍎', label: 'Apple 系统更新', count: 6,
      updates: [
        { title: 'iOS 27.3', version: '27.3', status: 'changed', diff_url: 'https://example.com/ios' },
        { title: 'macOS 27.2.1', version: '27.2.1', status: 'ok' },
        { title: 'watchOS 27.2.1', version: '27.2.1', status: 'warning' },
        { title: 'tvOS 27.2.1', version: '27.2.1', status: 'error', diff_url: 'javascript:alert(1)' },
        { title: 'visionOS 27.2.1', version: '27.2.1', status: 'ok' },
        { title: 'extra', version: '1', status: 'ok' },
      ],
    },
    { icon: '🛡️', label: 'Security', count: 1, updates: [{ title: 'CVE <test> & fix', status: 'ok' }] },
  ],
};

test('digest: formats counts, projects, updates and links', () => {
  const msg = digestService.formatDailyDigestMessage(sample, 'https://hub.example.com');
  assert.match(msg, /Update Hub 每日汇总/);
  assert.match(msg, /📅 2026-12-15/);
  assert.match(msg, /🔵 3 变更 · 🔴 1 异常 · 🟢 3 正常/);
  assert.match(msg, /iOS 27\.3 <code>v27\.3<\/code>/);
  assert.match(msg, /https:\/\/example\.com\/ios/);
  assert.ok(!msg.includes('javascript:'));
  assert.match(msg, /\.\.\. 还有 1 条/);
  assert.match(msg, /CVE &lt;test&gt; &amp; fix/);
});

test('digest: config trims trailing slashes and reads credentials', () => {
  const saved = {
    UPDATE_HUB_URL: process.env.UPDATE_HUB_URL,
    UPDATE_HUB_TOKEN: process.env.UPDATE_HUB_TOKEN,
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
  };
  process.env.UPDATE_HUB_URL = 'https://hub.example.com///';
  process.env.UPDATE_HUB_TOKEN = 'hub-token';
  process.env.TELEGRAM_BOT_TOKEN = 'tg-token';
  process.env.TELEGRAM_CHAT_ID = 'chat';
  try {
    assert.deepStrictEqual(digestService.readDailyDigestConfig(), {
      hubUrl: 'https://hub.example.com',
      hubToken: 'hub-token',
      telegramToken: 'tg-token',
      chatId: 'chat',
    });
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
