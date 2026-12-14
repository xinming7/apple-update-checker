/**
 * TypeScript utils 与旧 scripts/utils.js 的等价性测试。
 *
 * PR2 仍保留旧 JS 入口；本测试只验证编译后的 dist/utils 与旧实现输出一致，
 * 避免后续 CLI cutover 时才发现格式化/截断行为漂移。
 */
const test = require('node:test');
const assert = require('node:assert');

const oldUtils = require('../scripts/utils');
const tsUtils = require('../dist/utils');

test('utils parity: 常量一致', () => {
  for (const key of ['MAX_RETRIES', 'RETRY_DELAY_MS', 'FETCH_TIMEOUT_MS']) {
    assert.strictEqual(tsUtils[key], oldUtils[key], `${key} should match`);
  }
});

test('utils parity: 转义函数覆盖 null / 特殊字符 / 数字', () => {
  const values = [null, undefined, '', 0, 42, 'a&b<c>d"e\'f', '<a href="x">中文</a>'];
  for (const fn of ['escapeHtml', 'escapeXml', 'mdCell']) {
    for (const v of values) {
      assert.strictEqual(tsUtils[fn](v), oldUtils[fn](v), `${fn}(${JSON.stringify(v)}) should match`);
    }
  }
});

test('utils parity: formatSize / labels / fmtDate', () => {
  for (const bytes of [0, 1, 1023, 1024, 1048576, 1073741824, 1099511627776]) {
    assert.strictEqual(tsUtils.formatSize(bytes), oldUtils.formatSize(bytes));
  }
  for (const type of ['major', 'minor', 'security-response', 'security', 'xprotect', 'beta', 'unknown']) {
    assert.strictEqual(tsUtils.updateTypeLabelPlain(type), oldUtils.updateTypeLabelPlain(type));
    assert.strictEqual(tsUtils.updateTypeLabelTg(type), oldUtils.updateTypeLabelTg(type));
  }
  for (const date of [null, undefined, '', '2026-12-14T00:00:00Z', 'not-a-date']) {
    assert.strictEqual(tsUtils.fmtDate(date), oldUtils.fmtDate(date));
  }
});

test('utils parity: truncateHtmlMessage tricky cases', () => {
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
    assert.strictEqual(tsUtils.truncateHtmlMessage(msg), oldUtils.truncateHtmlMessage(msg));
    assert.strictEqual(tsUtils.truncateHtmlMessage(msg, 200), oldUtils.truncateHtmlMessage(msg, 200));
  }
});
