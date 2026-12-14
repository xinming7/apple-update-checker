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
