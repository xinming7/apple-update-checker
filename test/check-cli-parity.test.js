/**
 * check-updates 服务层与渲染 parity。
 * 旧 scripts/check-updates.js 作为 oracle；TS 版本必须先与它逐项一致，再切换 CLI。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const oldCheck = require('../scripts/check-updates');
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

test('check service parity: beta title parser', () => {
  const samples = [
    'iOS & iPadOS 27.2 Beta 2 Release Notes',
    'macOS 27.2 Golden Gate Beta 4 Release Notes',
    'watchOS 27.1 Beta Release Notes',
    'no beta here',
  ];
  for (const text of samples) {
    for (const name of ['iOS', 'macOS', 'watchOS', 'tvOS', 'visionOS']) {
      const expected = (() => {
        const pattern = new RegExp(
          `(?:iOS\\s*(?:&\\s*iPadOS)?|${name})\\s+(\\d+\\.\\d+(?:\\.\\d+)?)\\s+[A-Za-z\\s]*?Beta\\s*(\\d+)?`,
          'gi'
        );
        let best = null;
        let match;
        while ((match = pattern.exec(text)) !== null) {
          const version = match[1];
          const betaNum = match[2] ? parseInt(match[2], 10) : 0;
          if (!best || oldCheck.compareUpdatesDesc({ version }, { version: best.version }) < 0 ||
              (version === best.version && betaNum > best.betaNumber)) {
            best = { platform: name, version, betaNumber: betaNum };
          }
        }
        return best;
      })();
      assert.deepStrictEqual(beta.parseBetaVersion(text, name), expected);
    }
  }
});

test('check service parity: XProtect recursive lookup', () => {
  const fixtures = [
    null,
    { XProtect: '20261201' },
    { nested: [{ XProtectPlistConfigData: { version: '2026.12.01' } }] },
    { xprotect: { ProductVersion: '20261201' } },
    { unrelated: true },
  ];
  for (const fixture of fixtures) {
    assert.deepStrictEqual(xprotect.findXProtectEntry(fixture), oldCheck.findXProtectEntry(fixture));
  }
});

test('check service parity: Telegram message formatting', () => {
  const oldRepo = process.env.REPO_URL;
  process.env.REPO_URL = 'https://github.com/xinming7/apple-update-checker';
  try {
    const cases = [
      [sampleUpdates, sampleStats, sampleBeta],
      [[], sampleStats, sampleBeta],
      [sampleUpdates, null, null],
    ];
    for (const [updates, stats, betas] of cases) {
      assert.strictEqual(
        notifier.formatTelegramMessage(updates, stats, betas),
        oldCheck.formatTelegramMessage(updates, stats, betas),
      );
    }
  } finally {
    if (oldRepo === undefined) delete process.env.REPO_URL;
    else process.env.REPO_URL = oldRepo;
  }
});

test('check renderer parity: update status markdown', () => {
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
  assert.strictEqual(renderer.generateMarkdown(data), oldCheck.generateMarkdown(data));
});

test('check service parity: XProtect update persistence', async () => {
  const oldDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auc-xp-old-'));
  const tsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auc-xp-ts-'));
  try {
    fs.writeFileSync(path.join(oldDir, 'xprotect.json'), JSON.stringify({ version: '20260101' }));
    fs.writeFileSync(path.join(tsDir, 'xprotect.json'), JSON.stringify({ version: '20260101' }));
    const raw = { XProtect: '20261201' };
    const oldResult = await oldCheck.checkXProtectUpdate(oldDir, raw);
    const tsResult = await xprotect.checkXProtectUpdate(tsDir, raw);
    assert.ok(oldResult && tsResult);
    assert.deepStrictEqual({ ...tsResult, postingDate: undefined }, { ...oldResult, postingDate: undefined });
    for (const dir of [oldDir, tsDir]) {
      assert.strictEqual(
        JSON.parse(fs.readFileSync(path.join(dir, 'xprotect.json'), 'utf-8')).version,
        '20261201',
      );
    }
  } finally {
    fs.rmSync(oldDir, { recursive: true, force: true });
    fs.rmSync(tsDir, { recursive: true, force: true });
  }
});
