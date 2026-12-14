/**
 * security-scanner TypeScript 迁移 parity。
 * 旧 scripts/security-scanner.js 作为 oracle；先验证纯函数和渲染一致，再切 CLI。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const oldSecurity = require('../scripts/security-scanner');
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

const sampleDetail = {
  cves: ['CVE-2026-0001', 'CVE-2026-0002'],
  cveCount: 2,
  descriptions: ['An app may read sensitive data | from disk'],
  summary: 'Available for: iPhone 11 & later',
  detailDate: 'November 9, 2026',
};

test('security parity: regex constants and version extraction', () => {
  assert.strictEqual(appleSecurity.LIST_DATE_RE.source, oldSecurity.LIST_DATE_RE.source);
  assert.strictEqual(appleSecurity.DETAIL_DATE_RE.source, oldSecurity.DETAIL_DATE_RE.source);
  assert.strictEqual(appleSecurity.PLATFORM_VERSION_RE.source, oldSecurity.PLATFORM_VERSION_RE.source);
  const cases = [
    'iOS 26.7.1 and iPadOS 26.7.1',
    'iOS 27 and iPadOS 27',
    'macOS Tahoe 26.7.1',
    'Keynote 15.1',
    'no version here',
  ];
  for (const title of cases) {
    assert.strictEqual(appleSecurity.extractVersion(title), oldSecurity.extractVersion(title));
  }
});

test('security parity: list page table and fallback parsing', () => {
  const pages = [
    '<tr><td><p>28 Sep 2026</p><a href="https://support.apple.com/en-us/149226">iOS 27.0.1</a></td></tr>',
    '<a href="https://support.apple.com/en-us/HT213938">macOS 13.5</a>',
    '<tr><td><a href="https://support.apple.com/en-us/149226">iOS 26.7.1</a></td></tr>',
    '<a href="https://support.apple.com/en-us/guide/foo">XProtect</a>',
  ];
  for (const html of pages) {
    assert.deepStrictEqual(appleSecurity.parseSecurityPage(html), oldSecurity.parseSecurityPage(html));
  }
});

test('security parity: detail parsing and version section', () => {
  const pages = [
    '<h2 class="gb-header">iOS 26.7.1 and iPadOS 26.7.1</h2><div class="note gb-note"><p>Released September 28, 2026</p></div><p class="gb-paragraph">Available for: iPhone 11 &amp; later</p>',
    '<p>Impact: An app may read sensitive data &lt;from&gt; a user&apos;s device</p>',
    '<h2 class="gb-header">About Apple security updates</h2><p>For our customers protection</p>',
  ];
  for (const html of pages) {
    assert.deepStrictEqual(appleSecurity.parseDetailPage(html), oldSecurity.parseDetailPage(html));
    assert.deepStrictEqual(appleSecurity.findVersionSection(html), oldSecurity.findVersionSection(html));
  }
});

test('security parity: local matching and degraded detection', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auc-sec-'));
  try {
    fs.writeFileSync(path.join(dir, 'updates.json'), JSON.stringify({
      platforms: {
        ios: { name: 'iOS', updates: [{ version: '27.0.1', build: '24A1' }] },
        macos: { name: 'macOS', updates: [{ version: '27.2', build: '26B1' }] },
      },
    }));
    assert.deepStrictEqual(
      securityScan.matchWithLocalData(sampleEntries, dir),
      oldSecurity.matchWithLocalData(sampleEntries, dir),
    );
    for (const entries of [sampleEntries, [], Array.from({ length: 100 }, (_, i) => ({ title: `t${i}`, date: null }))]) {
      assert.strictEqual(
        securityScan.detectDegraded(entries, path.join(dir, 'security.json')),
        oldSecurity.detectDegraded(entries, path.join(dir, 'security.json')),
      );
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('security parity: Markdown rendering', () => {
  const data = {
    lastScanned: '2026-12-14T00:00:00.000Z',
    totalEntries: sampleEntries.length,
    recentDetails: [{ ...sampleEntries[0], ...sampleDetail }],
    localMatches: [{
      platform: 'iOS', version: '27.2.1', build: '24V669',
      securityUrl: sampleEntries[0].url, securityTitle: sampleEntries[0].title, cveCount: 4,
    }],
    entries: sampleEntries,
  };
  assert.strictEqual(securityRenderer.generateSecurityMarkdown(data), oldSecurity.generateSecurityMarkdown(data));
});
