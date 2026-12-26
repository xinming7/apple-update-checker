/**
 * TypeScript check-updates service behavior tests.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const beta = require('../dist/sources/beta');
const xprotect = require('../dist/sources/xprotect');
const notifier = require('../dist/services/notifier');
const apprise = require('../dist/services/apprise');
const renderer = require('../dist/renderers/update-status');

const sampleUpdates = [
  {
    platform: 'iOS', version: '27.2', build: '24C1', postingDate: '2026-12-01',
    downloadSize: 1234567890, _updateType: 'minor',
    _firmwareUrls: { apple: 'https://example.com/ios.ipsw' },
  },
  {
    platform: 'macOS', version: '27.0', build: '24A1', postingDate: '2026-11-01',
    _updateType: 'major',
  },
];
const sampleStats = {
  ios: { avgDays: 14, daysSinceLast: 2, history: [10, 18] },
  macos: { daysSinceLast: 5 },
};
const sampleBeta = [
  { platform: 'iOS', version: '27.3', betaNumber: 2 },
  { platform: 'visionOS', version: '27.3', betaNumber: 1 },
];

test('beta: parses Apple release-note titles', () => {
  assert.deepStrictEqual(
    beta.parseBetaVersion('iOS & iPadOS 27.2 Beta 2 Release Notes', 'iOS'),
    { platform: 'iOS', version: '27.2', betaNumber: 2 },
  );
  assert.deepStrictEqual(
    beta.parseBetaVersion('macOS 27.2 Golden Gate Beta 4 Release Notes', 'macOS'),
    { platform: 'macOS', version: '27.2', betaNumber: 4 },
  );
  assert.strictEqual(beta.parseBetaVersion('no beta here', 'iOS'), null);
});

test('xprotect: recursive lookup handles common payload shapes', () => {
  assert.deepStrictEqual(xprotect.findXProtectEntry({ XProtect: '20261201' }), { version: '20261201', date: '2026-12-01' });
  assert.deepStrictEqual(xprotect.findXProtectEntry({ nested: [{ XProtectPlistConfigData: { version: '2026.12.01' } }] }), { version: '2026', date: null });
  assert.strictEqual(xprotect.findXProtectEntry({ unrelated: true }), null);
});

test('notifier: formats mixed official and beta updates', () => {
  const oldRepo = process.env.REPO_URL;
  process.env.REPO_URL = 'https://github.com/xinming7/apple-update-checker';
  try {
    const msg = notifier.formatTelegramMessage(sampleUpdates, sampleStats, sampleBeta);
    assert.match(msg, /Apple 系统更新通知/);
    assert.match(msg, /iOS<\/b> 27\.2 \(24C1\)/);
    assert.match(msg, /Beta 版本/);
    assert.match(msg, /平均每 14 天更新一次/);
    assert.match(msg, /blob\/main\/UPDATE_STATUS\.md/);
    assert.ok(msg.length <= 4096);
  } finally {
    if (oldRepo === undefined) delete process.env.REPO_URL;
    else process.env.REPO_URL = oldRepo;
  }
});

test('update-status: renders main table, beta and history', () => {
  const data = {
    lastChecked: '2026-12-14T00:00:00.000Z',
    platforms: {
      ios: { name: 'iOS', updates: sampleUpdates.slice(0, 1), _history: [] },
      macos: { name: 'macOS', updates: sampleUpdates.slice(1), _history: [] },
      visionos: { name: 'visionOS', updates: [], _fetchError: true, _history: [] },
    },
    xprotect: { name: 'XProtect', version: '20261201', date: '2026-12-01' },
    betaUpdates: sampleBeta,
    _intervalStats: sampleStats,
  };
  const md = renderer.generateMarkdown(data);
  assert.match(md, /# Apple 系统更新状态/);
  assert.match(md, /iOS \| 27\.2 \| 24C1/);
  assert.match(md, /visionOS \| ⚠️ 抓取失败/);
  assert.match(md, /## 🧪 Beta 版本/);
  assert.match(md, /## 📊 更新间隔统计/);
});

test('xprotect: persists new version and returns update record', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auc-xp-'));
  try {
    fs.writeFileSync(path.join(dir, 'xprotect.json'), JSON.stringify({ version: '20260101' }));
    const result = await xprotect.checkXProtectUpdate(dir, { XProtect: '20261201' });
    assert.ok(result);
    assert.strictEqual(result.platform, 'XProtect');
    assert.strictEqual(result.version, '20261201');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'xprotect.json'), 'utf-8')).version, '20261201');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ─── Apprise 网关 ──────────────────────────────────────────────

function appriseResponse(status) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (status >= 300 ? `body-${status}` : ''),
  };
}

test('apprise: config defaults to tg key and strips trailing slashes', () => {
  assert.deepStrictEqual(apprise.readAppriseConfig({}), null);
  assert.deepStrictEqual(apprise.readAppriseConfig({ APPRISE_URL: '   ' }), null);
  assert.deepStrictEqual(
    apprise.readAppriseConfig({ APPRISE_URL: 'http://127.0.0.1:8000///' }),
    { url: 'http://127.0.0.1:8000', key: 'tg' },
  );
  assert.deepStrictEqual(
    apprise.readAppriseConfig({ APPRISE_URL: 'http://gw:8000', APPRISE_KEY: 'alert' }),
    { url: 'http://gw:8000', key: 'alert' },
  );
  assert.strictEqual(
    apprise.appriseNotifyUrl({ url: 'http://gw:8000', key: 'tg' }),
    'http://gw:8000/notify/tg',
  );
});

test('apprise: 424 and 5xx retry, 404 and other 4xx do not', () => {
  assert.strictEqual(apprise.isRetryableStatus(424), true, '424 = at least one target failed');
  assert.strictEqual(apprise.isRetryableStatus(500), true);
  assert.strictEqual(apprise.isRetryableStatus(503), true);
  assert.strictEqual(apprise.isRetryableStatus(404), false, '404 means the key is missing; retry is pointless');
  assert.strictEqual(apprise.isRetryableStatus(400), false);
  assert.deepStrictEqual(apprise.APPRISE_RETRY_DELAYS_MS, [5000, 15000]);
});

test('apprise: posts form fields and trims body to the gateway limit', async () => {
  const calls = [];
  const result = await apprise.sendViaApprise({
    body: `<b>${'长'.repeat(4000)}</b>`,
    level: 'success',
    env: { APPRISE_URL: 'http://gw:8000', APPRISE_KEY: 'tg' },
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return appriseResponse(200);
    },
    sleepImpl: async () => { throw new Error('must not sleep on success'); },
  });

  assert.deepStrictEqual(result, { status: 'sent', attempts: 1 });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, 'http://gw:8000/notify/tg');
  assert.strictEqual(calls[0].init.method, 'POST');
  assert.strictEqual(calls[0].init.headers['Content-Type'], 'application/x-www-form-urlencoded');
  const form = new URLSearchParams(calls[0].init.body);
  assert.strictEqual(form.get('format'), 'html');
  assert.strictEqual(form.get('type'), 'success');
  assert.ok(form.get('body').length <= apprise.APPRISE_MAX_BODY, 'body must be trimmed to 3500 chars');
});

test('apprise: 424 retries with 5s/15s backoff and reports recovery', async () => {
  const sleeps = [];
  let attempt = 0;
  const result = await apprise.sendViaApprise({
    body: 'hello',
    env: { APPRISE_URL: 'http://gw:8000' },
    fetchImpl: async () => {
      attempt++;
      return appriseResponse(attempt === 1 ? 424 : 200);
    },
    sleepImpl: async (ms) => { sleeps.push(ms); },
  });

  assert.deepStrictEqual(result, { status: 'sent', attempts: 2 });
  assert.deepStrictEqual(sleeps, [5000]);
});

test('apprise: 404 fails immediately without retrying', async () => {
  let calls = 0;
  const sleeps = [];
  const result = await apprise.sendViaApprise({
    body: 'hello',
    env: { APPRISE_URL: 'http://gw:8000' },
    fetchImpl: async () => { calls++; return appriseResponse(404); },
    sleepImpl: async (ms) => { sleeps.push(ms); },
  });

  assert.strictEqual(calls, 1);
  assert.deepStrictEqual(sleeps, []);
  assert.strictEqual(result.status, 'failed');
  assert.strictEqual(result.code, 404);
  assert.strictEqual(result.retryable, false);
});

test('apprise: exhausted 5xx retries surface as retryable failure', async () => {
  const sleeps = [];
  let calls = 0;
  const result = await apprise.sendViaApprise({
    body: 'hello',
    env: { APPRISE_URL: 'http://gw:8000' },
    fetchImpl: async () => { calls++; return appriseResponse(503); },
    sleepImpl: async (ms) => { sleeps.push(ms); },
  });

  assert.strictEqual(calls, 3, 'one initial attempt plus two backoff retries');
  assert.deepStrictEqual(sleeps, [5000, 15000]);
  assert.strictEqual(result.status, 'failed');
  assert.strictEqual(result.retryable, true);
});

test('notifier: Apprise success short-circuits the Telegram fallback', async () => {
  const telegram = [];
  await notifier.sendNotification('<b>hi</b>', {
    level: 'warning',
    env: { APPRISE_URL: 'http://gw:8000' },
    appriseFetch: async () => appriseResponse(200),
    appriseSleep: async () => {},
    sendTelegram: async (text) => { telegram.push(text); },
  });
  assert.deepStrictEqual(telegram, [], 'Telegram must stay untouched when Apprise succeeds');
});

test('notifier: falls back to Telegram when Apprise is unconfigured or fails', async () => {
  const unconfigured = [];
  await notifier.sendNotification('plain', {
    env: {},
    sendTelegram: async (text) => { unconfigured.push(text); },
  });
  assert.deepStrictEqual(unconfigured, ['plain'], 'no APPRISE_URL must keep direct Telegram');

  const failed = [];
  await notifier.sendNotification('plain', {
    env: { APPRISE_URL: 'http://gw:8000' },
    appriseFetch: async () => { throw new Error('connect ECONNREFUSED'); },
    appriseSleep: async () => {},
    sendTelegram: async (text) => { failed.push(text); },
  });
  assert.deepStrictEqual(failed, ['plain'], 'Apprise network failure must fall back to Telegram');
});
