#!/usr/bin/env node
/**
 * Mutation proof for the context migration: every encoded rule must reject a
 * deliberate violation of that rule. Mutations run in temporary copies only.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const COPY_ITEMS = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'src',
  'test',
  'scripts',
  '.github',
  'AGENTS.md',
  'CLAUDE.md',
  'README.md',
];

function replaceOnce(file, from, to) {
  const text = fs.readFileSync(file, 'utf8');
  if (!text.includes(from)) throw new Error(`mutation source not found in ${file}: ${from}`);
  fs.writeFileSync(file, text.replace(from, to));
}

function createFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auc-context-proof-'));
  for (const item of COPY_ITEMS) {
    fs.cpSync(path.join(ROOT, item), path.join(dir, item), { recursive: true });
  }
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  return dir;
}

function run(dir, mode) {
  const env = { ...process.env, NO_COLOR: '1' };
  if (mode === 'lint') {
    const result = spawnSync(process.execPath, ['scripts/repo-lint.js'], {
      cwd: dir,
      encoding: 'utf8',
      env,
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  }

  const build = spawnSync('npm', ['run', 'build', '--silent'], {
    cwd: dir,
    encoding: 'utf8',
    env,
  });
  const buildOutput = `${build.stdout}${build.stderr}`;
  if (build.status !== 0) return { status: build.status, output: buildOutput };

  const testFile = mode === 'logic' ? 'test/logic.test.js' : 'test/invariants.test.js';
  const test = spawnSync(process.execPath, ['--test', testFile], {
    cwd: dir,
    encoding: 'utf8',
    env,
  });
  return { status: test.status, output: `${buildOutput}${test.stdout}${test.stderr}` };
}

const cases = [
  {
    id: 'runtime-dependency',
    mode: 'lint',
    expect: /runtime dependencies must stay empty/,
    mutate(dir) {
      const file = path.join(dir, 'package.json');
      const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
      pkg.dependencies = { 'left-pad': '1.3.0' };
      fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
    },
  },
  {
    id: 'external-source-import',
    mode: 'lint',
    expect: /runtime import must be node built-in or local/,
    mutate(dir) {
      const file = path.join(dir, 'src/domain/version.ts');
      fs.writeFileSync(file, `import 'left-pad';\n${fs.readFileSync(file, 'utf8')}`);
    },
  },
  {
    id: 'test-file-not-wired',
    mode: 'lint',
    expect: /test\/invariants\.test\.js is not wired into npm test/,
    mutate(dir) {
      const file = path.join(dir, 'package.json');
      const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
      pkg.scripts.test = pkg.scripts.test.replace(' test/invariants.test.js', '');
      fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
    },
  },
  {
    id: 'cloudflare-worker-config',
    mode: 'lint',
    expect: /Cloudflare worker config must not be added/,
    mutate(dir) {
      fs.writeFileSync(path.join(dir, 'wrangler.toml'), 'name = "apple-update-checker"\n');
    },
  },
  {
    id: 'workflow-cron',
    mode: 'lint',
    expect: /schedule must stay 0 18,0,6,12/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, '.github/workflows/check-update.yml'),
        '0 18,0,6,12 * * *',
        '0 18 * * *',
      );
    },
  },
  {
    id: 'security-degraded-wiring',
    mode: 'lint',
    expect: /detect SECURITY SCAN DEGRADED/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, '.github/workflows/check-update.yml'),
        'grep -q "SECURITY SCAN DEGRADED"',
        'grep -q "SECURITY SCAN BROKEN"',
      );
    },
  },
  {
    id: 'pr-template-readme-impact',
    mode: 'lint',
    expect: /PR template missing heading: ## README impact/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, '.github/pull_request_template.md'),
        '## README impact',
        '## Notes',
      );
    },
  },
  {
    id: 'pr-ci-trigger',
    mode: 'lint',
    expect: /pr-ci\.yml must run on pull_request/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, '.github/workflows/pr-ci.yml'),
        'on:\n  pull_request:',
        'on:\n  release:',
      );
    },
  },
  {
    id: 'agent-context-budget',
    mode: 'lint',
    expect: /exceeded 2500-byte budget/,
    mutate(dir) {
      const file = path.join(dir, 'AGENTS.md');
      fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8')}${'x'.repeat(2600)}\n`);
    },
  },
  {
    id: 'pmv-curl-fallback',
    mode: 'invariants',
    expect: /PMV must keep curlFallback: true/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, 'src/sources/pmv.ts'),
        'curlFallback: true',
        'curlFallback: false',
      );
    },
  },
  {
    id: 'mesu-platform-set',
    mode: 'invariants',
    expect: /MESU feeds must cover exactly ios\/watchos\/tvos/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, 'src/sources/mesu.ts'),
        "  tvos: 'https://mesu.apple.com/assets/tv/com_apple_MobileAsset_SoftwareUpdate/com_apple_MobileAsset_SoftwareUpdate.xml',\n",
        "  tvos: 'https://mesu.apple.com/assets/tv/com_apple_MobileAsset_SoftwareUpdate/com_apple_MobileAsset_SoftwareUpdate.xml',\n  macos: 'https://example.invalid/macos.xml',\n",
      );
    },
  },
  {
    id: 'mesu-failure-nonfatal',
    mode: 'invariants',
    expect: /ENOBUFS/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, 'src/sources/mesu.ts'),
        "    console.warn(`  mesu enrichment failed for ${platformKey}: ${message}`);\n    return null;",
        "    console.warn(`  mesu enrichment failed for ${platformKey}: ${message}`);\n    throw error;",
      );
    },
  },
  {
    id: 'xprotect-preserves-record',
    mode: 'invariants',
    expect: /XProtect unavailability must not overwrite/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, 'src/sources/xprotect.ts'),
        "  const xp = await fetchXProtectVersion(rawData);\n  if (!xp) return null;",
        "  const xp = await fetchXProtectVersion(rawData);\n  if (!xp) {\n    fs.writeFileSync(path.join(dataDir, 'xprotect.json'), '{}');\n    return null;\n  }",
      );
    },
  },
  {
    id: 'security-degraded-preserve',
    mode: 'invariants',
    expect: /degraded scan must preserve previous security\.json/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, 'src/cli/security-scanner.ts'),
        '  if (entries.length === 0) {',
        '  if (false) {',
      );
      replaceOnce(
        path.join(dir, 'src/services/security-scan.ts'),
        "  if (entries.length === 0) return 'no entries parsed';",
        "  if (false) return 'no entries parsed';",
      );
    },
  },
  {
    id: 'update-hub-404-retry',
    mode: 'invariants',
    expect: /404 must register project then retry update once/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, 'src/services/update-hub.ts'),
        '        if (!is404(err)) throw err;',
        '        if (is404(err)) throw err;',
      );
    },
  },
  {
    id: 'platform-filter-history',
    mode: 'invariants',
    expect: /unselected platform history must survive filtering/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, 'src/services/platform-state.ts'),
        '    if (!output.platforms[key]) {',
        '    if (false) {',
      );
    },
  },
  {
    id: 'beta-change-deduplication',
    mode: 'invariants',
    expect: /changed beta must notify/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, 'src/services/change-detector.ts'),
        "p.platform === b.platform && p.version === b.version && (p.betaNumber || 0) === (b.betaNumber || 0),",
        "p.platform === b.platform && p.version === b.version,",
      );
    },
  },
  {
    id: 'html-truncation-legacy',
    mode: 'logic',
    expect: /legacy truncation contract: tags are dropped after truncation/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, 'src/utils/html.ts'),
        'const at = stack.lastIndexOf(lower as unknown as OpenTag);',
        'const at = stack.map(tag => tag.name).lastIndexOf(lower);',
      );
    },
  },
  {
    id: 'remote-workflow-guard',
    mode: 'invariants',
    expect: /daily-digest\.yml/,
    mutate(dir) {
      replaceOnce(
        path.join(dir, 'scripts/verify-remote-state.js'),
        "'.github/workflows/daily-digest.yml': 'disabled_manually'",
        "'.github/workflows/daily-digest.yml': 'active'",
      );
    },
  },
];

let failed = 0;
for (const testCase of cases) {
  const fixture = createFixture();
  try {
    testCase.mutate(fixture);
    const result = run(fixture, testCase.mode);
    const caught = result.status !== 0 && testCase.expect.test(result.output);
    if (caught) {
      console.log(`PASS ${testCase.id.padEnd(28)} [${testCase.mode}] mutation rejected`);
    } else {
      failed++;
      console.error(`FAIL ${testCase.id.padEnd(28)} [${testCase.mode}] mutation not caught as expected`);
      if (result.status === 0) console.error('  checker still exited 0');
      else console.error(`  output did not match ${testCase.expect}`);
      console.error(result.output.split('\n').slice(-20).join('\n'));
    }
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
}

if (failed > 0) {
  console.error(`\nContext contract proof failed: ${failed}/${cases.length} mutations escaped.`);
  process.exit(1);
}

console.log(`\nContext contract proof passed: ${cases.length}/${cases.length} encoded rules caught their mutation.`);
