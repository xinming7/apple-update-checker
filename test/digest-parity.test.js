/**
 * daily-digest TypeScript 迁移 parity。
 * 旧脚本在 require 时缓存环境变量，因此这里固定 HUB_URL 后比较消息正文。
 */
const test = require('node:test');
const assert = require('node:assert');

process.env.UPDATE_HUB_URL = 'https://hub.example.com/';
const oldDigest = require('../scripts/daily-digest');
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

test('digest parity: message formatting', () => {
  assert.strictEqual(
    digestService.formatDailyDigestMessage(sample, 'https://hub.example.com'),
    oldDigest.formatMessage(sample),
  );
});

test('digest parity: empty projects and no stats', () => {
  const cases = [
    { total: 0, date: '2026-12-15' },
    { total: 2, date: '2026-12-15', projects: [] },
    { total: 1, projects: [{ icon: '', label: '', count: 1, updates: [] }] },
  ];
  for (const item of cases) {
    assert.strictEqual(
      digestService.formatDailyDigestMessage(item, 'https://hub.example.com'),
      oldDigest.formatMessage(item),
    );
  }
});

test('digest parity: config parsing', () => {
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
    const cfg = digestService.readDailyDigestConfig();
    assert.strictEqual(cfg.hubUrl, 'https://hub.example.com');
    assert.strictEqual(cfg.hubToken, 'hub-token');
    assert.strictEqual(cfg.telegramToken, 'tg-token');
    assert.strictEqual(cfg.chatId, 'chat');
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
