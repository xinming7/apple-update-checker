/**
 * Machine-enforced contracts migrated from AGENTS.md / workflow notes.
 * These tests exercise observable behavior rather than only checking source text.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { fetchPmvUpdates, PMV_URL } = require('../dist/sources/pmv');
const { fetchMesuUpdates, MESU_FEEDS } = require('../dist/sources/mesu');
const { checkXProtectUpdate } = require('../dist/sources/xprotect');
const {
  reportToUpdateHub,
  UPDATE_HUB_API,
  UPDATE_HUB_BATCH_SIZE,
  UPDATE_HUB_PROJECT,
} = require('../dist/services/update-hub');
const { preserveUnselectedPlatforms } = require('../dist/services/platform-state');
const { detectChanges } = require('../dist/services/change-detector');
const { runSecurityScanner } = require('../dist/cli/security-scanner');
const { OUTPUT_MARKERS } = require('../dist/contracts/output-markers');
const {
  parsePlatformFilter,
  platformKeysFor,
  ALL_PLATFORMS,
} = require('../dist/domain/platforms');
const {
  assertRemoteWorkflowStates,
  parseGitHubRepoFromUrl,
} = require('../scripts/verify-remote-state');

function response(body = {}) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

async function withTempDirAsync(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auc-invariant-'));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function captureConsole(fn) {
  const logs = [];
  const warnings = [];
  const oldLog = console.log;
  const oldWarn = console.warn;
  console.log = (...args) => logs.push(args.join(' '));
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const result = await fn();
    return { result, logs, warnings };
  } finally {
    console.log = oldLog;
    console.warn = oldWarn;
  }
}

test('contract: PMV requests always keep curlFallback enabled', async () => {
  let captured;
  const fakeFetch = async (url, options) => {
    captured = { url, options };
    return response({});
  };

  await captureConsole(() => fetchPmvUpdates(['ios'], fakeFetch));

  assert.strictEqual(captured.url, PMV_URL);
  assert.strictEqual(
    captured.options?.curlFallback,
    true,
    'PMV must keep curlFallback: true; Node fetch cannot trust the Apple CDN chain',
  );
});

test('contract: mesu covers only iOS/watchOS/tvOS and failures remain nonfatal', async () => {
  assert.deepStrictEqual(
    Object.keys(MESU_FEEDS).sort(),
    ['ios', 'tvos', 'watchos'],
    'MESU feeds must cover exactly ios/watchos/tvos; macOS and visionOS have no public feed',
  );

  let unsupportedCalls = 0;
  const unsupported = await fetchMesuUpdates('macos', async () => {
    unsupportedCalls++;
    return response({});
  });
  assert.strictEqual(unsupported, null);
  assert.strictEqual(unsupportedCalls, 0, 'unsupported platforms must not issue a mesu request');

  const { result, warnings } = await captureConsole(() => fetchMesuUpdates('ios', async () => {
    throw new Error('spawnSync curl ENOBUFS');
  }));
  assert.strictEqual(result, null, 'mesu failures (including ENOBUFS) must return null, not reject');
  assert.ok(warnings.some(line => /ENOBUFS/.test(line)));
});

test('contract: missing XProtect data is a no-op and preserves the last record', async () => {
  await withTempDirAsync(async (dir) => {
    const file = path.join(dir, 'xprotect.json');
    const previous = JSON.stringify({ version: '20260101', date: '2026-01-01' }, null, 2);
    fs.writeFileSync(file, previous);

    const { result } = await captureConsole(() => checkXProtectUpdate(dir, { unrelated: true }));
    assert.strictEqual(result, null);
    assert.strictEqual(
      fs.readFileSync(file, 'utf-8'),
      previous,
      'XProtect unavailability must not overwrite the previous record',
    );
    assert.strictEqual(OUTPUT_MARKERS.securityDegraded, 'SECURITY SCAN DEGRADED');
  });
});

test('contract: security scanner preserves both files and emits marker when degraded', async () => {
  await withTempDirAsync(async (root) => {
    const dataDir = path.join(root, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const jsonFile = path.join(dataDir, 'security.json');
    const mdFile = path.join(root, 'SECURITY_STATUS.md');
    fs.writeFileSync(jsonFile, '{"sentinel":true}');
    fs.writeFileSync(mdFile, 'sentinel markdown');

    const alerts = [];
    const { result, logs } = await captureConsole(() => runSecurityScanner({
      rootDir: root,
      fetchEntries: async () => [],
      fetchDetail: async () => null,
      sendAlert: async (reason) => alerts.push(reason),
      now: () => '2026-12-17T00:00:00.000Z',
    }));

    assert.strictEqual(
      fs.readFileSync(jsonFile, 'utf-8'),
      '{"sentinel":true}',
      'degraded scan must preserve previous security.json',
    );
    assert.strictEqual(
      fs.readFileSync(mdFile, 'utf-8'),
      'sentinel markdown',
      'degraded scan must preserve previous SECURITY_STATUS.md',
    );
    assert.strictEqual(result.degraded, true, 'degraded scan must report degraded state');
    assert.strictEqual(alerts.length, 1);
    assert.ok(logs.some(line => line.includes(`=== ${OUTPUT_MARKERS.securityDegraded} ===`)));
  });
});

test('contract: security degradation also protects files when every date disappears', async () => {
  await withTempDirAsync(async (root) => {
    const dataDir = path.join(root, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const jsonFile = path.join(dataDir, 'security.json');
    const mdFile = path.join(root, 'SECURITY_STATUS.md');
    fs.writeFileSync(jsonFile, '{"sentinel":true}');
    fs.writeFileSync(mdFile, 'sentinel markdown');

    const entries = Array.from({ length: 5 }, (_, i) => ({
      title: `iOS 27.${i}`,
      platform: 'iOS',
      version: `27.${i}`,
      date: null,
      url: `https://support.apple.com/en-us/${1000 + i}`,
      cveCount: 0,
    }));

    const alerts = [];
    const { result, logs } = await captureConsole(() => runSecurityScanner({
      rootDir: root,
      fetchEntries: async () => entries,
      fetchDetail: async () => null,
      sendAlert: async (reason) => alerts.push(reason),
      now: () => '2026-12-17T00:00:00.000Z',
    }));

    assert.strictEqual(result.degraded, true);
    assert.match(alerts[0], /no date/);
    assert.ok(logs.some(line => line.includes(OUTPUT_MARKERS.securityDegraded)));
    assert.strictEqual(fs.readFileSync(jsonFile, 'utf-8'), '{"sentinel":true}');
    assert.strictEqual(fs.readFileSync(mdFile, 'utf-8'), 'sentinel markdown');
  });
});

test('contract: healthy security scan still writes both outputs', async () => {
  await withTempDirAsync(async (root) => {
    const entries = [{
      title: 'iOS 27.2.1',
      platform: 'iOS',
      version: '27.2.1',
      date: '28 Sep 2026',
      url: 'https://support.apple.com/en-us/149226',
      cveCount: 0,
    }];
    const { result } = await captureConsole(() => runSecurityScanner({
      rootDir: root,
      fetchEntries: async () => entries,
      fetchDetail: async () => ({
        cves: ['CVE-2026-0001'],
        cveCount: 1,
        descriptions: ['A real impact description'],
        summary: 'Available for: iPhone',
        detailDate: '28 Sep 2026',
      }),
      sendAlert: async () => { throw new Error('healthy scan must not alert'); },
      now: () => '2026-12-17T00:00:00.000Z',
    }));

    assert.strictEqual(result.degraded, false);
    const saved = JSON.parse(fs.readFileSync(path.join(root, 'data', 'security.json'), 'utf-8'));
    assert.strictEqual(saved.totalEntries, 1);
    assert.match(fs.readFileSync(path.join(root, 'SECURITY_STATUS.md'), 'utf-8'), /iOS 27\.2\.1/);
  });
});

test('contract: Update Hub 404 registers the project once and retries once', async () => {
  assert.strictEqual(UPDATE_HUB_PROJECT, 'ios-update-check');
  assert.strictEqual(UPDATE_HUB_BATCH_SIZE, 3);
  assert.strictEqual(UPDATE_HUB_API.updates, '/api/projects/ios-update-check/updates');

  const calls = [];
  let updateAttempts = 0;
  const fakeFetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith(UPDATE_HUB_API.updates)) {
      updateAttempts++;
      if (updateAttempts === 1) throw new Error('HTTP 404');
      return response({ recorded: true });
    }
    if (url.endsWith(UPDATE_HUB_API.registerProject)) {
      return response({ name: UPDATE_HUB_PROJECT });
    }
    throw new Error(`unexpected URL ${url}`);
  };

  const { warnings } = await captureConsole(() => reportToUpdateHub(
    [{ platform: 'iOS', version: '27.2', build: '24C1' }],
    { hubUrl: 'https://hub.test/', hubToken: 'secret', fetchRetry: fakeFetch, env: {} },
  ));

  assert.deepStrictEqual(calls.map(call => new URL(call.url).pathname), [
    UPDATE_HUB_API.updates,
    UPDATE_HUB_API.registerProject,
    UPDATE_HUB_API.updates,
  ], '404 must register project then retry update once');
  assert.strictEqual(warnings.length, 0);
  assert.strictEqual(calls[1].options.headers.Authorization, 'Bearer secret');
  assert.strictEqual(JSON.parse(calls[1].options.body).name, UPDATE_HUB_PROJECT);
});

test('contract: Update Hub does not register on non-404 and never loops on repeated 404', async () => {
  const non404Calls = [];
  const { warnings: non404Warnings } = await captureConsole(async () => {
    await reportToUpdateHub(
      [{ platform: 'iOS', version: '27.2', build: '24C1' }],
      {
        hubUrl: 'https://hub.test',
        hubToken: 'secret',
        env: {},
        fetchRetry: async (url) => {
          non404Calls.push(url);
          throw new Error('HTTP 500');
        },
      },
    );
  });
  assert.strictEqual(non404Calls.length, 1);
  assert.ok(non404Warnings.some(line => /HTTP 500/.test(line)));
  assert.strictEqual(non404Calls[0], `https://hub.test${UPDATE_HUB_API.updates}`);

  const repeated404Calls = [];
  const { warnings } = await captureConsole(() => reportToUpdateHub(
    [{ platform: 'iOS', version: '27.2', build: '24C1' }],
    {
      hubUrl: 'https://hub.test',
      hubToken: 'secret',
      env: {},
      fetchRetry: async (url) => {
        repeated404Calls.push(new URL(url).pathname);
        if (url.endsWith(UPDATE_HUB_API.registerProject)) return response({ name: UPDATE_HUB_PROJECT });
        throw new Error('HTTP 404');
      },
    },
  ));
  assert.deepStrictEqual(repeated404Calls, [
    UPDATE_HUB_API.updates,
    UPDATE_HUB_API.registerProject,
    UPDATE_HUB_API.updates,
  ]);
  assert.ok(warnings.some(line => /reports failed/.test(line)));
});

test('contract: PLATFORMS filtering and preserved history stay deterministic', () => {
  assert.strictEqual(parsePlatformFilter(undefined), null);
  assert.deepStrictEqual(parsePlatformFilter(' iOS, macOS ,unknown '), ['ios', 'macos', 'unknown']);
  assert.deepStrictEqual(platformKeysFor(['ios', 'macos']), ['ios', 'macos']);
  assert.deepStrictEqual(platformKeysFor(null), Object.keys(ALL_PLATFORMS));

  const output = {
    platforms: {
      ios: { name: 'iOS', updates: [{ platform: 'iOS', version: '27.2', build: '24C1' }] },
    },
  };
  preserveUnselectedPlatforms(output, {
    platforms: {
      ios: { name: 'iOS', updates: [] },
      macos: { name: 'macOS', updates: [{ platform: 'macOS', version: '27.1', build: '26B1' }], _fetchError: true },
    },
  });
  assert.strictEqual(output.platforms.ios.updates.length, 1);
  assert.strictEqual(
    output.platforms.macos?.updates[0]?.version,
    '27.1',
    'unselected platform history must survive filtering',
  );
  assert.ok(!('_fetchError' in output.platforms.macos));
});

test('contract: beta notifications only fire for changed beta versions', async () => {
  await withTempDirAsync(async (dir) => {
    const platforms = {
      ios: { name: 'iOS', updates: [{ platform: 'iOS', version: '27.2', build: '24C1' }] },
    };
    fs.writeFileSync(path.join(dir, 'updates.json'), JSON.stringify({
      platforms,
      betaUpdates: [{ platform: 'iOS', version: '27.3', betaNumber: 2 }],
    }));

    const same = await captureConsole(() => detectChanges({
      platforms,
      betaUpdates: [{ platform: 'iOS', version: '27.3', betaNumber: 2 }],
    }, dir));
    assert.strictEqual(same.result.betaChanges.length, 0, 'unchanged beta must not notify');

    const next = await captureConsole(() => detectChanges({
      platforms,
      betaUpdates: [{ platform: 'iOS', version: '27.3', betaNumber: 3 }],
    }, dir));
    assert.strictEqual(next.result.betaChanges.length, 1, 'changed beta must notify');
  });
});

test('contract: GitHub repository URL parsing supports HTTPS and SSH remotes', () => {
  assert.strictEqual(
    parseGitHubRepoFromUrl('https://github.com/xinming7/apple-update-checker.git'),
    'xinming7/apple-update-checker',
  );
  assert.strictEqual(
    parseGitHubRepoFromUrl('git@github.com:xinming7/apple-update-checker.git'),
    'xinming7/apple-update-checker',
  );
});

test('contract: remote workflow state guard catches active digest or inactive checker', () => {
  const good = [
    { path: '.github/workflows/check-update.yml', state: 'active' },
    { path: '.github/workflows/daily-digest.yml', state: 'disabled_manually' },
  ];
  assert.doesNotThrow(() => assertRemoteWorkflowStates(good));

  assert.throws(
    () => assertRemoteWorkflowStates([
      { path: '.github/workflows/check-update.yml', state: 'active' },
      { path: '.github/workflows/daily-digest.yml', state: 'active' },
    ]),
    /daily-digest\.yml.*disabled_manually/,
  );
  assert.throws(
    () => assertRemoteWorkflowStates([
      { path: '.github/workflows/check-update.yml', state: 'disabled_manually' },
      { path: '.github/workflows/daily-digest.yml', state: 'disabled_manually' },
    ]),
    /check-update\.yml.*active/,
  );
});
