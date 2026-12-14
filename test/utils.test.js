/**
 * Shared TypeScript utils behavior tests.
 */
const test = require('node:test');
const assert = require('node:assert');
const utils = require('../dist/utils');

test('utils: constants', () => {
  assert.strictEqual(utils.MAX_RETRIES, 3);
  assert.strictEqual(utils.RETRY_DELAY_MS, 2000);
  assert.strictEqual(utils.FETCH_TIMEOUT_MS, 30000);
});

test('utils: escaping covers null, special characters and numbers', () => {
  assert.strictEqual(utils.escapeHtml(null), '');
  assert.strictEqual(utils.escapeHtml(42), '42');
  assert.strictEqual(utils.escapeHtml('a&b<c>d"e\'f'), 'a&amp;b&lt;c&gt;d&quot;e&#39;f');
  assert.strictEqual(utils.escapeXml('a&b<c>d"e\'f'), 'a&amp;b&lt;c&gt;d&quot;e&apos;f');
  assert.strictEqual(utils.mdCell('a|b\nc'), 'a\\|b c');
  assert.strictEqual(utils.mdCell(null), '-');
});

test('utils: size, labels and dates', () => {
  assert.strictEqual(utils.formatSize(1024), '1 KB');
  assert.strictEqual(utils.formatSize(1048576), '1024 KB');
  assert.strictEqual(utils.formatSize(1073741824), '1024 MB');
  assert.strictEqual(utils.updateTypeLabelPlain('major'), '大版本更新');
  assert.strictEqual(utils.updateTypeLabelPlain('unknown'), '更新');
  assert.strictEqual(utils.updateTypeLabelTg('security'), '🟡 安全补丁');
  assert.strictEqual(utils.updateTypeLabelTg('unknown'), '📦 更新');
  assert.strictEqual(utils.fmtDate(null), '-');
  assert.strictEqual(utils.fmtDate('not-a-date'), '-');
  assert.strictEqual(utils.fmtDate('2026-12-14T00:00:00Z'), '2026/12/14');
});

test('utils: truncateHtmlMessage preserves balanced HTML and limit', () => {
  const cases = [
    '<b>hello</b>',
    'x'.repeat(4096),
    `${'x'.repeat(4070)}<a href="http://very-long-u`,
    `${'x'.repeat(4070)}&am`,
    `<b><a href="http://x">${'y'.repeat(4200)}`,
    `${'a'.repeat(4000)}</b></i>${'z'.repeat(200)}`,
    `${'<b><i><u>'.repeat(900)}x`,
    `${'x'.repeat(1000)}${'<b>'.repeat(2000)}`,
    'x'.repeat(4100),
    `${'x'.repeat(4100)}<br/><b>z</b>`,
    '<b><a href="http://x">link</a></b> '.repeat(300),
  ];
  for (const msg of cases) {
    for (const maxLen of [200, 4096]) {
      const out = utils.truncateHtmlMessage(msg, maxLen);
      assert.ok(out.length <= maxLen);
      const stack = [];
      for (const m of out.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)[^>]*>/g)) {
        const [, slash, name] = m;
        const lower = name.toLowerCase();
        if (slash) assert.strictEqual(stack.pop(), lower);
        else if (!/^(br|hr|img|input)$/.test(lower)) stack.push(lower);
      }
      assert.deepStrictEqual(stack, []);
    }
  }
});
