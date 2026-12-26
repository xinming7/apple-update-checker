#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { builtinModules } = require('node:module');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');
const failures = [];
let passed = 0;

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function check(name, fn) {
  try {
    fn();
    passed++;
  } catch (err) {
    failures.push({ name, message: err instanceof Error ? err.message : String(err) });
  }
}

function listFiles(dir, predicate = () => true) {
  if (!fs.existsSync(dir)) return [];
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(full, predicate));
    else if (predicate(full)) files.push(full);
  }
  return files;
}

function assertInOrder(text, needles, label) {
  let cursor = 0;
  for (const needle of needles) {
    const index = text.indexOf(needle, cursor);
    assert(index !== -1, `${label}: missing or out-of-order ${JSON.stringify(needle)}`);
    cursor = index + needle.length;
  }
}

const pkg = JSON.parse(read('package.json'));
const builtinSet = new Set([
  ...builtinModules,
  ...builtinModules.map(name => name.replace(/^node:/, '')),
]);

check('package-runtime-dependencies', () => {
  const runtimeDeps = Object.keys(pkg.dependencies || {});
  assert(
    runtimeDeps.length === 0,
    `runtime dependencies must stay empty; found: ${runtimeDeps.join(', ') || '(none)'}`,
  );
});

check('package-node-version', () => {
  assert(
    pkg.engines && pkg.engines.node === '>=22',
    'package.json engines.node must be ">=22"',
  );
});

check('package-dev-dependencies', () => {
  const actual = Object.keys(pkg.devDependencies || {}).sort();
  assert(
    JSON.stringify(actual) === JSON.stringify(['@types/node', 'typescript']),
    `devDependencies must be exactly @types/node + typescript; found: ${actual.join(', ')}`,
  );
});

check('package-commonjs', () => {
  assert(!pkg.type || pkg.type === 'commonjs', 'package.json must remain CommonJS (no "type": "module")');
});

check('package-scripts', () => {
  const required = ['build', 'check', 'security', 'rss', 'digest', 'typecheck', 'lint', 'test', 'verify:remote', 'prove:context'];
  for (const script of required) {
    assert(typeof pkg.scripts?.[script] === 'string' && pkg.scripts[script].trim(), `package.json missing script: ${script}`);
  }
});

check('package-script-coverage', () => {
  const testFiles = fs.readdirSync(path.join(ROOT, 'test'))
    .filter(name => name.endsWith('.test.js'))
    .sort();
  assert(testFiles.length > 0, 'test/ must contain at least one *.test.js file');
  const testScript = pkg.scripts.test;
  assert(testScript.includes('node --test'), 'npm test must use node --test');
  for (const testFile of testFiles) {
    assert(
      testScript.includes(`test/${testFile}`),
      `test/${testFile} is not wired into npm test`,
    );
  }
  assert(pkg.scripts.lint.includes('npm run typecheck'), 'npm run lint must run npm run typecheck');
  assert(pkg.scripts.lint.includes('scripts/repo-lint.js'), 'npm run lint must run scripts/repo-lint.js');
});

check('no-cloudflare-worker', () => {
  const wranglerFiles = fs.readdirSync(ROOT).filter(name => /^wrangler\.(?:toml|jsonc?|json5?)$/i.test(name));
  assert(wranglerFiles.length === 0, `Cloudflare worker config must not be added: ${wranglerFiles.join(', ')}`);
  const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const cloudflareDeps = Object.keys(allDeps).filter(name => /^(?:wrangler|@cloudflare\/)/.test(name));
  assert(cloudflareDeps.length === 0, `Cloudflare/wrangler dependencies must not be added: ${cloudflareDeps.join(', ')}`);
  const scripts = Object.values(pkg.scripts || {}).join('\n');
  assert(!/\bwrangler\s+(?:deploy|publish)\b/i.test(scripts), 'package scripts must not contain wrangler deploy/publish');
  for (const workflow of listFiles(path.join(ROOT, '.github', 'workflows'))) {
    const text = fs.readFileSync(workflow, 'utf8');
    assert(
      !/\bwrangler\s+(?:deploy|publish)\b/i.test(text),
      `${path.relative(ROOT, workflow)} must not contain wrangler deploy/publish`,
    );
  }
});

check('typescript-compiler-settings', () => {
  const config = JSON.parse(read('tsconfig.json'));
  const options = config.compilerOptions || {};
  assert(options.target === 'ES2022', `tsconfig target must be ES2022; found ${options.target}`);
  assert(options.module === 'Node16', `tsconfig module must be Node16; found ${options.module}`);
  assert(options.moduleResolution === 'Node16', `tsconfig moduleResolution must be Node16; found ${options.moduleResolution}`);
  assert(options.strict === true, 'tsconfig strict must be true');
  assert(options.noEmitOnError === true, 'tsconfig noEmitOnError must be true');
  assert(Array.isArray(options.types) && options.types.includes('node'), 'tsconfig types must include node');
  assert(options.outDir === 'dist' && options.rootDir === 'src', 'tsconfig rootDir/outDir must stay src/dist');
});

check('source-import-boundaries', () => {
  const files = listFiles(SRC_DIR, file => file.endsWith('.ts'));
  assert(files.length > 0, 'src must contain TypeScript files');
  const srcRoot = path.resolve(SRC_DIR) + path.sep;

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const relativeFile = path.relative(ROOT, file);

    const inspectSpecifier = (node, specifier) => {
      if (specifier.startsWith('.')) {
        const resolved = path.resolve(path.dirname(file), specifier);
        const candidates = [
          resolved,
          `${resolved}.ts`,
          path.join(resolved, 'index.ts'),
        ];
        assert(resolved.startsWith(srcRoot), `${relativeFile}: import escapes src/: ${specifier}`);
        assert(
          candidates.some(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile()),
          `${relativeFile}: unresolved local import ${specifier}`,
        );
        return;
      }
      const normalized = specifier.replace(/^node:/, '');
      assert(
        builtinSet.has(normalized),
        `${relativeFile}: runtime import must be node built-in or local (found ${specifier})`,
      );
    };

    const visit = (node) => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
        inspectSpecifier(node, node.moduleSpecifier.text);
      }
      if (ts.isCallExpression(node)
        && (node.expression.kind === ts.SyntaxKind.ImportKeyword
          || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
        && node.arguments.length > 0
        && ts.isStringLiteralLike(node.arguments[0])) {
        inspectSpecifier(node, node.arguments[0].text);
      }
      ts.forEachChild(node, visit);
    };

    visit(source);
  }
});

check('workflow-check-update-contract', () => {
  const text = read('.github/workflows/check-update.yml');
  assert(/on:\s*\n\s+schedule:/.test(text), 'check-update.yml must keep schedule trigger');
  assert(/-\s+cron:\s*['"]0 18,0,6,12 \* \* \*['"]/.test(text), 'check-update.yml schedule must stay 0 18,0,6,12 * * *');
  assert(/workflow_dispatch:/.test(text), 'check-update.yml must keep workflow_dispatch');
  assert(/concurrency:\s*\n\s+group:\s*check-apple-updates\s*\n\s+cancel-in-progress:\s*false/.test(text),
    'check-update.yml concurrency contract changed');
  assert(/permissions:\s*\n\s+contents:\s*write\s*\n\s+issues:\s*write/.test(text),
    'check-update.yml permissions must stay contents: write + issues: write');
  assert(/node-version:\s*['"]22['"]/.test(text), 'check-update.yml must use Node 22');
  assertInOrder(text, ['npm run check', 'npm run security', 'npm run rss'], 'check-update.yml steps');
  for (const envName of ['APPRISE_URL', 'APPRISE_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'UPDATE_HUB_URL', 'UPDATE_HUB_TOKEN', 'PLATFORMS', 'REPO_URL']) {
    assert(text.includes(envName), `check-update.yml missing env wiring: ${envName}`);
  }
  assert(/if echo "\$OUTPUT" \| grep -q "NEW UPDATES DETECTED"; then/.test(text),
    'check-update.yml must detect NEW UPDATES DETECTED');
  assert(/grep\s+-q\s+"\^NEW:"/.test(text) || text.includes('grep "^NEW:"'), 'check-update.yml must extract NEW: detail lines');
  assert(/if echo "\$OUTPUT" \| grep -q "SECURITY SCAN DEGRADED"; then/.test(text),
    'check-update.yml must detect SECURITY SCAN DEGRADED');
  assert(/echo "SECURITY_SCAN_DEGRADED" >> \$GITHUB_STEP_SUMMARY/.test(text),
    'check-update.yml must write SECURITY_SCAN_DEGRADED to step summary');
  assert(text.includes('actions/github-script@v7'), 'check-update.yml must keep Issue creation script');
  assert(text.includes("labels: 'apple-update'") || text.includes("labels: ['apple-update']"),
    'check-update.yml must keep apple-update label handling');
  assert(text.includes('git add data/ UPDATE_STATUS.md SECURITY_STATUS.md feed.xml'),
    'check-update.yml commit target list changed');
  assert(text.includes('git push'), 'check-update.yml must keep git push');
});

check('workflow-daily-digest-contract', () => {
  const text = read('.github/workflows/daily-digest.yml');
  assert(/-\s+cron:\s*['"]0 12 \* \* \*['"]/.test(text), 'daily-digest.yml schedule must stay 0 12 * * *');
  assert(text.includes('workflow_dispatch:'), 'daily-digest.yml must keep workflow_dispatch');
  assert(text.includes('npm run digest'), 'daily-digest.yml must run npm run digest');
  for (const envName of ['APPRISE_URL', 'APPRISE_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'UPDATE_HUB_URL', 'UPDATE_HUB_TOKEN']) {
    assert(text.includes(envName), `daily-digest.yml missing env wiring: ${envName}`);
  }
});

check('workflow-pr-ci-contract', () => {
  const text = read('.github/workflows/pr-ci.yml');
  assert(/on:\s*\n\s+pull_request:/.test(text), 'pr-ci.yml must run on pull_request');
  assert(/permissions:\s*\n\s+contents:\s*read/.test(text), 'pr-ci.yml must keep contents: read');
  assert(/node-version:\s*['"]22['"]/.test(text), 'pr-ci.yml must use Node 22');
  assertInOrder(text, ['npm ci', 'npm run lint', 'npm test'], 'pr-ci.yml checks');
});

check('github-templates-contract', () => {
  const issue = read('.github/ISSUE_TEMPLATE/task.yml');
  for (const id of ['background', 'goal', 'scope', 'out_of_scope', 'acceptance', 'risks']) {
    assert(issue.includes(`id: ${id}`), `Issue template missing field: ${id}`);
  }
  assert((issue.match(/required:\s*true/g) || []).length >= 6, 'Issue template fields must remain required');

  const pr = read('.github/pull_request_template.md');
  for (const heading of [
    '## Linked Issue',
    '## Changes',
    '## README impact',
    '## Verification',
    '## Risk and rollback',
    '## Agent self-check',
  ]) {
    assert(pr.includes(heading), `PR template missing heading: ${heading}`);
  }
  assert(pr.includes('Closes #'), 'PR template must keep Closes #');
});

check('shared-output-markers', () => {
  const markers = read('src/contracts/output-markers.ts');
  const workflow = read('.github/workflows/check-update.yml');
  const expected = {
    newUpdates: 'NEW UPDATES DETECTED',
    securityDegraded: 'SECURITY SCAN DEGRADED',
    securityDegradedSummary: 'SECURITY_SCAN_DEGRADED',
  };
  for (const [key, value] of Object.entries(expected)) {
    assert(markers.includes(`${key}: '${value}'`), `output marker constant changed: ${key}`);
    assert(workflow.includes(value), `workflow no longer consumes shared marker: ${value}`);
  }
  assert(read('src/cli/check-updates.ts').includes('OUTPUT_MARKERS.newUpdates'),
    'check-updates.ts must use OUTPUT_MARKERS.newUpdates');
  assert(read('src/cli/security-scanner.ts').includes('OUTPUT_MARKERS.securityDegraded'),
    'security-scanner.ts must use OUTPUT_MARKERS.securityDegraded');
});

check('agent-context-hygiene', () => {
  assert(fs.existsSync(path.join(ROOT, 'AGENTS.md')), 'AGENTS.md missing');
  const claude = read('CLAUDE.md');
  assert(claude.includes('AGENTS.md'), 'CLAUDE.md must delegate to AGENTS.md');
  assert(Buffer.byteLength(claude.trim(), 'utf8') <= 300, 'CLAUDE.md exceeded 300-byte context budget');

  const agents = read('AGENTS.md');
  assert((agents.match(/<!-- github-delivery-workflow:start -->/g) || []).length === 1,
    'AGENTS.md must contain exactly one managed workflow start marker');
  assert((agents.match(/<!-- github-delivery-workflow:end -->/g) || []).length === 1,
    'AGENTS.md must contain exactly one managed workflow end marker');

  const managedPattern = /<!-- github-delivery-workflow:start -->[\s\S]*?<!-- github-delivery-workflow:end -->/;
  assert(managedPattern.test(agents), 'AGENTS.md managed workflow block is malformed');
  const projectSpecific = agents.replace(managedPattern, '').replace(/\s+/g, ' ').trim();
  const bytes = Buffer.byteLength(projectSpecific, 'utf8');
  assert(bytes <= 2500, `AGENTS.md project-specific context exceeded 2500-byte budget (${bytes} bytes)`);
});

if (failures.length > 0) {
  console.error(`Repository lint failed (${failures.length} checks):`);
  for (const failure of failures) {
    console.error(`- [${failure.name}] ${failure.message}`);
  }
  process.exit(1);
}

console.log(`Repository lint passed (${passed} checks).`);
