/**
 * RSS/Atom TypeScript 迁移 parity。
 * 用固定 REPO_URL 与固定数据，逐字比较旧 scripts/generate-rss.js 和 TS 渲染器输出。
 */
const test = require('node:test');
const assert = require('node:assert');

const oldRss = require('../scripts/generate-rss');
const atom = require('../dist/renderers/atom');

const repoUrl = 'https://github.com/xinming7/apple-update-checker';
const data = {
  lastChecked: '2026-12-15T00:00:00.000Z',
  platforms: {
    ios: {
      name: 'iOS',
      updates: [{
        platform: 'iOS', version: '27.3', build: '24V669', postingDate: '2026-12-10',
        downloadSize: 1234567890, _updateType: 'minor',
        _firmwareUrls: { apple: 'https://example.com/fw?a=1&b=2' },
      }],
    },
    macos: {
      name: 'macOS',
      updates: [{ platform: 'macOS', version: '27.2.1', build: '26B8132', firstSeen: '2026-12-09T00:00:00Z', _updateType: 'major' }],
    },
  },
  xprotect: { name: 'XProtect', version: '20261201', date: '2026-12-01', lastChecked: '2026-12-14T00:00:00Z' },
  betaUpdates: [{ platform: 'iOS', version: '27.4', betaNumber: 2 }],
};

test('rss parity: formatDate', () => {
  const oldRepo = process.env.REPO_URL;
  process.env.REPO_URL = repoUrl;
  try {
    for (const value of [null, undefined, '', '2026-12-10', 'bad-date']) {
      const oldValue = oldRss.formatDate(value);
      const tsValue = atom.formatFeedDate(value);
      if (value === null || value === undefined || value === '' || value === 'bad-date') {
        assert.ok(!Number.isNaN(new Date(oldValue).getTime()));
        assert.ok(!Number.isNaN(new Date(tsValue).getTime()));
      } else {
        assert.strictEqual(tsValue, oldValue);
      }
    }
  } finally {
    if (oldRepo === undefined) delete process.env.REPO_URL;
    else process.env.REPO_URL = oldRepo;
  }
});

test('rss parity: full Atom output', () => {
  const oldRepo = process.env.REPO_URL;
  process.env.REPO_URL = repoUrl;
  try {
    assert.strictEqual(atom.generateAtomFeed(data, oldRss.REPO_URL), oldRss.generateAtomFeed(data));
    assert.strictEqual(atom.generateAtomFeed(data, repoUrl), oldRss.generateAtomFeed(data).replaceAll(oldRss.REPO_URL, repoUrl));
  } finally {
    if (oldRepo === undefined) delete process.env.REPO_URL;
    else process.env.REPO_URL = oldRepo;
  }
});

test('rss parity: empty and XProtect-only data', () => {
  const oldRepo = process.env.REPO_URL;
  process.env.REPO_URL = repoUrl;
  try {
    const cases = [
      { lastChecked: '2026-12-15T00:00:00.000Z', platforms: {} },
      { lastChecked: '2026-12-15T00:00:00.000Z', platforms: {}, xprotect: data.xprotect },
    ];
    for (const item of cases) {
      assert.strictEqual(atom.generateAtomFeed(item, repoUrl), oldRss.generateAtomFeed(item).replaceAll(oldRss.REPO_URL, repoUrl));
    }
  } finally {
    if (oldRepo === undefined) delete process.env.REPO_URL;
    else process.env.REPO_URL = oldRepo;
  }
});
