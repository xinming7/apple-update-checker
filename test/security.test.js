/**
 * TypeScript security scanner behavior tests.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const appleSecurity = require('../dist/sources/apple-security');
const securityScan = require('../dist/services/security-scan');
const securityRenderer = require('../dist/renderers/security-status');

const sampleEntries = [
  {
    title: 'iOS 27.2.1 and iPadOS 27.2.1', platform: 'iOS', version: '27.2.1',
    date: '09 Nov 2026', url: 'https://support.apple.com/en-us/149715', cveCount: 4,
  },
  {
    title: 'macOS Tahoe 27.2', platform: 'macOS', version: '27.2',
    date: '08 Nov 2026', url: 'https://support.apple.com/en-us/149700', cveCount: 2,
  },
];

test('security: extracts platform versions', () => {
  assert.strictEqual(appleSecurity.extractVersion('iOS 26.7.1 and iPadOS 26.7.1'), '26.7.1');
  assert.strictEqual(appleSecurity.extractVersion('iOS 27 and iPadOS 27'), '27');
  assert.strictEqual(appleSecurity.extractVersion('macOS Tahoe 26.7.1'), '26.7.1');
  assert.strictEqual(appleSecurity.extractVersion('Keynote 15.1'), '15.1');
  assert.strictEqual(appleSecurity.extractVersion('no version here'), null);
});

test('security: parses list table and fallback links', () => {
  const table = appleSecurity.parseSecurityPage('<tr><td><p>28 Sep 2026</p><a href="https://support.apple.com/en-us/149226">iOS 27.0.1</a></td></tr>');
  assert.deepStrictEqual(table, [{
    title: 'iOS 27.0.1', platform: 'iOS', version: '27.0.1', date: '28 Sep 2026',
    url: 'https://support.apple.com/en-us/149226', cveCount: 0,
  }]);
  const fallback = appleSecurity.parseSecurityPage('<a href="https://support.apple.com/en-us/HT213938">macOS 13.5</a>');
  assert.strictEqual(fallback.length, 1);
  assert.strictEqual(fallback[0].url, 'https://support.apple.com/en-us/HT213938');
  assert.strictEqual(fallback[0].date, null);
});

test('security: parses detail page entities, summary and CVEs', () => {
  const html = [
    '<h2 class="gb-header">iOS 26.7.1 and iPadOS 26.7.1</h2>',
    '<div class="note gb-note"><p>Released September 28, 2026</p></div>',
    '<p class="gb-paragraph">Available for: iPhone 11 &amp; later, iPad Pro 11-inch</p>',
    '<p>Impact: An app may read sensitive data &lt;from&gt; a user&apos;s device</p>',
    '<span>CVE-2026-0001</span><span>CVE-2026-0001</span><span>CVE-2026-0002</span>',
  ].join('\n');
  const detail = appleSecurity.parseDetailPage(html);
  assert.strictEqual(detail.cveCount, 2);
  assert.deepStrictEqual(detail.cves, ['CVE-2026-0001', 'CVE-2026-0002']);
  assert.strictEqual(detail.summary, 'Available for: iPhone 11 & later, iPad Pro 11-inch');
  assert.match(detail.descriptions[0], /^An app may read sensitive data <from> a user's device/);
  assert.strictEqual(detail.detailDate, 'September 28, 2026');
});

test('security: local matching bridges major-only announcements', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auc-sec-'));
  try {
    fs.writeFileSync(path.join(dir, 'updates.json'), JSON.stringify({
      platforms: {
        ios: { name: 'iOS', updates: [{ version: '27.0.1', build: '24A1' }] },
        macos: { name: 'macOS', updates: [{ version: '27.2', build: '26B1' }] },
      },
    }));
    const entries = [{ platform: 'iOS', version: '27', title: 'iOS 27', url: 'u1', cveCount: 126 }];
    const matches = securityScan.matchWithLocalData(entries, dir);
    assert.strictEqual(matches.length, 1);
    assert.strictEqual(matches[0].version, '27.0.1');
    assert.strictEqual(matches[0].cveCount, 126);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('security: degraded guard catches missing dates and empty input', () => {
  assert.match(securityScan.detectDegraded([], '/nonexistent'), /no entries/);
  const entries = Array.from({ length: 100 }, (_, i) => ({ title: `t${i}`, date: null, version: '1.0' }));
  assert.match(securityScan.detectDegraded(entries, '/nonexistent'), /no date/);
});

test('security: Markdown rendering escapes table separators', () => {
  const data = {
    lastScanned: '2026-12-14T00:00:00.000Z',
    totalEntries: 1,
    recentDetails: [{
      ...sampleEntries[0], cveCount: 1, cves: ['CVE-2026-0001'],
      summary: 'a | b', descriptions: ['x | y\nz'],
    }],
    localMatches: [],
    entries: sampleEntries,
  };
  const md = securityRenderer.generateSecurityMarkdown(data);
  assert.match(md, /a \\\| b/);
  assert.match(md, /x \\\| y/);
  assert.ok(!md.includes('\nz'));
});
