/**
 * TypeScript Atom renderer behavior tests.
 */
const test = require('node:test');
const assert = require('node:assert');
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

test('rss: valid date formatting fallback', () => {
  assert.strictEqual(atom.formatFeedDate('2026-12-10'), '2026-12-10T00:00:00.000Z');
  assert.ok(!Number.isNaN(new Date(atom.formatFeedDate('bad-date')).getTime()));
  assert.ok(!Number.isNaN(new Date(atom.formatFeedDate(undefined)).getTime()));
});

test('rss: renders official, XProtect and beta entries', () => {
  const xml = atom.generateAtomFeed(data, repoUrl);
  assert.match(xml, /<title>Apple System Updates<\/title>/);
  assert.match(xml, /<title>iOS 27\.3 \(24V669\)<\/title>/);
  assert.match(xml, /<title>XProtect 20261201<\/title>/);
  assert.match(xml, /<title>iOS 27\.4 Beta 2<\/title>/);
  assert.match(xml, /https:\/\/github\.com\/xinming7\/apple-update-checker\/blob\/main\/feed\.xml/);
  assert.match(xml, /https:\/\/example\.com\/fw\?a=1&amp;b=2/);
  assert.strictEqual((xml.match(/<entry>/g) || []).length, 4);
});

test('rss: empty feed still renders and avoids now-only instability when lastChecked exists', () => {
  const xml = atom.generateAtomFeed({ lastChecked: '2026-12-15T00:00:00.000Z', platforms: {} }, repoUrl);
  assert.match(xml, /<updated>2026-12-15T00:00:00\.000Z<\/updated>/);
  assert.strictEqual((xml.match(/<entry>/g) || []).length, 0);
});
