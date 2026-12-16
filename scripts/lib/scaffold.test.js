'use strict';
// Unit tests for the shared scaffold library. Run: node scripts/lib/scaffold.test.js
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const scaffold = require('./scaffold.js');

const PLUGIN_ROOT = path.resolve(__dirname, '..', '..');

let passed = 0; const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok - ${name}`); }
  catch (e) { failures.push(name); console.error(`  FAIL - ${name}: ${e.message}`); }
}

// Fresh throwaway project dir per test, with optional files.
function proj(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-sc-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  return dir;
}

const readJson = (dir, rel) => JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8'));
const TEMPLATE_ENV = JSON.parse(
  fs.readFileSync(path.join(PLUGIN_ROOT, 'templates', 'environments', 'qc.json'), 'utf8'));

// ---- hasEnvFiles ----
test('hasEnvFiles: false without environments/, false for non-json content, true for any env json', () => {
  assert.strictEqual(scaffold.hasEnvFiles(proj()), false);
  assert.strictEqual(scaffold.hasEnvFiles(proj({ 'environments/notes.txt': 'x' })), false);
  assert.strictEqual(scaffold.hasEnvFiles(proj({ 'environments/uat.json': {} })), true);
  assert.strictEqual(scaffold.hasEnvFiles(proj({ 'environments/qc.json': {} })), true);
});

// ---- conditional sample copy ----
test('fresh scaffold creates the sample environment under the default name qc', () => {
  const dir = proj();
  scaffold.scaffoldProject(dir, PLUGIN_ROOT);
  assert.deepStrictEqual(readJson(dir, 'environments/qc.json'), TEMPLATE_ENV);
});

test('sample environment is NOT copied when any environment file already exists', () => {
  const dir = proj({ 'environments/uat.json': { portalUrl: 'https://uat.example' } });
  const actions = scaffold.scaffoldProject(dir, PLUGIN_ROOT);
  assert.ok(!fs.existsSync(path.join(dir, 'environments', 'qc.json')),
    'sample must not be injected next to an existing environment');
  const skip = actions.find(a => a.path === 'environments' && a.kind === 'skipped');
  assert.ok(skip, 'the decision is reported as a skipped action');
});

test('re-run after a wizard save under another name does not re-inject the sample', () => {
  const dir = proj();
  scaffold.scaffoldProject(dir, PLUGIN_ROOT);
  // wizard saved "uat" and the pristine sample was reconciled away
  fs.writeFileSync(path.join(dir, 'environments', 'uat.json'), '{"portalUrl":"https://uat.example"}');
  fs.unlinkSync(path.join(dir, 'environments', 'qc.json'));
  scaffold.scaffoldProject(dir, PLUGIN_ROOT);
  assert.ok(!fs.existsSync(path.join(dir, 'environments', 'qc.json')),
    're-scaffold must not resurrect the sample');
});

test('dryRun reports the sample copy without writing anything', () => {
  const dir = proj();
  const actions = scaffold.scaffoldProject(dir, PLUGIN_ROOT, { dryRun: true });
  assert.ok(actions.some(a => a.kind === 'created' && a.path === 'environments/qc.json'));
  assert.ok(!fs.existsSync(path.join(dir, 'environments')), 'dryRun must not write');
});

// ---- .gitignore: the agent scratch location, and nothing broader ----
const PRIOR_ENTRIES = ['.env', 'test/.auth/', '.playwright-cli/', 'test/.ui-baselines/', '.agentex/cache/'];
function checkIgnored(dir, rel) {
  const { spawnSync } = require('node:child_process');
  return spawnSync('git', ['-C', dir, 'check-ignore', '-q', '--no-index', rel]).status === 0;
}
function scaffoldedRepo() {
  const { execFileSync } = require('node:child_process');
  const dir = proj();
  scaffold.scaffoldProject(dir, PLUGIN_ROOT);
  execFileSync('git', ['-C', dir, 'init', '-q']);
  return dir;
}

test('a fresh scaffold ignores the agent scratch location .agentex/scratch/', () => {
  const dir = scaffoldedRepo();
  assert.match(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), /^\.agentex\/scratch\/$/m);
  assert.strictEqual(checkIgnored(dir, '.agentex/scratch/x.json'), true);
  assert.strictEqual(checkIgnored(dir, '.agentex/scratch/cases.json'), true);
});

test('the prior entries are unchanged and in order; the scratch entry follows them, then node_modules/', () => {
  assert.deepStrictEqual(scaffold.GITIGNORE_ENTRIES.map(e => e.entry), [...PRIOR_ENTRIES, '.agentex/scratch/', 'node_modules/']);
  const lines = fs.readFileSync(path.join(scaffoldedRepo(), '.gitignore'), 'utf8').split('\n')
    .filter(l => l && !l.startsWith('#'));
  assert.deepStrictEqual(lines, [...PRIOR_ENTRIES, '.agentex/scratch/', 'node_modules/']);
});

test('a fresh scaffold ignores node_modules/ (locally installed dependencies)', () => {
  const dir = scaffoldedRepo();
  assert.match(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), /^node_modules\/$/m);
  assert.strictEqual(checkIgnored(dir, 'node_modules/@playwright/cli/package.json'), true);
  assert.strictEqual(checkIgnored(dir, 'node_modules/.bin/playwright-cli'), true);
});

test('node_modules/: an equivalent spelling or a deliberate un-ignore counts as covered (byte-identical)', () => {
  for (const line of ['node_modules', '/node_modules/', '/node_modules', '!node_modules/', '!node_modules', '!**/node_modules/', '!**/node_modules', '**/node_modules/**', '!**/node_modules/**']) {
    const dir = proj({ '.gitignore': `${[...PRIOR_ENTRIES, '.agentex/scratch/'].join('\n')}\n${line}\n` });
    assert.deepStrictEqual(scaffold.gitignoreMissing(dir), [], line);
    const before = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
    scaffold.ensureGitignore(dir);
    assert.strictEqual(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), before, `${line}: byte-identical`);
  }
});

test('node_modules/: **/ spelling covers at any depth in real git, and a !**/ negation is never overridden (F7)', () => {
  const { execFileSync } = require('node:child_process');
  const initRepo = (dir) => execFileSync('git', ['-C', dir, 'init', '-q']);

  const positive = proj({ '.gitignore': `${[...PRIOR_ENTRIES, '.agentex/scratch/'].join('\n')}\n**/node_modules/\n` });
  assert.deepStrictEqual(scaffold.gitignoreMissing(positive), []);
  const positiveBefore = fs.readFileSync(path.join(positive, '.gitignore'), 'utf8');
  scaffold.ensureGitignore(positive);
  assert.strictEqual(fs.readFileSync(path.join(positive, '.gitignore'), 'utf8'), positiveBefore, 'byte-identical');
  initRepo(positive);
  assert.strictEqual(checkIgnored(positive, 'node_modules/x.js'), true);
  assert.strictEqual(checkIgnored(positive, 'sub/project/node_modules/x.js'), true, '**/ covers nested trees in real git');

  const negated = proj({ '.gitignore': `${[...PRIOR_ENTRIES, '.agentex/scratch/'].join('\n')}\n!**/node_modules/\n` });
  assert.deepStrictEqual(scaffold.gitignoreMissing(negated), [], 'a deliberate !**/ un-ignore counts as covered');
  const negatedBefore = fs.readFileSync(path.join(negated, '.gitignore'), 'utf8');
  scaffold.ensureGitignore(negated);
  assert.strictEqual(fs.readFileSync(path.join(negated, '.gitignore'), 'utf8'), negatedBefore,
    'scaffold must not append node_modules/ over the user negation');
  initRepo(negated);
  assert.strictEqual(checkIgnored(negated, 'node_modules/x.js'), false, 'the negation still wins in real git');
});

test('node_modules/: the **/node_modules/** contents spelling covers in real git, and its negation is never overridden (N6)', () => {
  const { execFileSync } = require('node:child_process');

  const positive = proj({ '.gitignore': `${[...PRIOR_ENTRIES, '.agentex/scratch/'].join('\n')}\n**/node_modules/**\n` });
  assert.deepStrictEqual(scaffold.gitignoreMissing(positive), []);
  const positiveBefore = fs.readFileSync(path.join(positive, '.gitignore'), 'utf8');
  scaffold.ensureGitignore(positive);
  assert.strictEqual(fs.readFileSync(path.join(positive, '.gitignore'), 'utf8'), positiveBefore, 'byte-identical');
  execFileSync('git', ['-C', positive, 'init', '-q']);
  assert.strictEqual(checkIgnored(positive, 'node_modules/@playwright/cli/package.json'), true);
  assert.strictEqual(checkIgnored(positive, 'sub/project/node_modules/x.js'), true, 'contents spelling covers nested trees in real git');

  const negated = proj({ '.gitignore': `${[...PRIOR_ENTRIES, '.agentex/scratch/'].join('\n')}\n!**/node_modules/**\n` });
  assert.deepStrictEqual(scaffold.gitignoreMissing(negated), [], 'a deliberate !**/node_modules/** un-ignore counts as covered');
  const negatedBefore = fs.readFileSync(path.join(negated, '.gitignore'), 'utf8');
  scaffold.ensureGitignore(negated);
  assert.strictEqual(fs.readFileSync(path.join(negated, '.gitignore'), 'utf8'), negatedBefore,
    'scaffold must not append node_modules/ over the user negation; repeated run stays byte-identical');
  scaffold.ensureGitignore(negated);
  assert.strictEqual(fs.readFileSync(path.join(negated, '.gitignore'), 'utf8'), negatedBefore, 'second run also byte-identical');
  execFileSync('git', ['-C', negated, 'init', '-q']);
  assert.strictEqual(checkIgnored(negated, 'node_modules/x.js'), false, 'the negation still wins in real git');
});

test('node_modules/: user-owned .gitignore content is preserved; only the missing entry is appended, idempotently', () => {
  const mine = '# my own ignores\nmy-notes/\n*.log\n';
  const dir = proj({ '.gitignore': mine });
  const a = scaffold.ensureGitignore(dir);
  assert.strictEqual(a.kind, 'created');
  const gi = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
  assert.ok(gi.startsWith(mine), 'user content untouched at the top');
  assert.match(gi, /^node_modules\/$/m);
  assert.deepStrictEqual(scaffold.gitignoreMissing(dir), []);
  const before = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
  scaffold.ensureGitignore(dir);
  assert.strictEqual(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), before, 'second run adds nothing');
});

test('the entries stay narrow: committed plugin files, qa-watchlist, .claude and executions are never ignored', () => {
  const dir = scaffoldedRepo();
  for (const rel of ['.agentex/version.json', '.agentex/test-template.md', '.agentex/task-estimation.json',
    '.agentex/estimation-history.jsonl', 'qa-watchlist/a.md', '.claude/settings.json', 'executions/', 'executions/x/report.md']) {
    assert.strictEqual(checkIgnored(dir, rel), false, `${rel} must not be ignored`);
  }
  const entries = scaffold.GITIGNORE_ENTRIES.map(e => e.entry);
  for (const whole of ['.agentex/', '.agentex', '.claude/', '.claude', '/.agentex/', '/.claude/']) {
    assert.ok(!entries.includes(whole), `no entry ignores ${whole} as a whole`);
  }
  for (const harness of ['.claude/worktrees/', '.claude/settings.local.json']) {
    assert.ok(!entries.includes(harness), `${harness} is a docs recommendation, not a scaffold entry`);
  }
});

test('the scratch entry: an equivalent spelling or a deliberate un-ignore counts as covered', () => {
  for (const line of ['.agentex/scratch', '/.agentex/scratch/', '.agentex/', '!.agentex/scratch/', '!/.agentex/scratch']) {
    const dir = proj({ '.gitignore': `${[...PRIOR_ENTRIES, 'node_modules/'].join('\n')}\n${line}\n` });
    assert.deepStrictEqual(scaffold.gitignoreMissing(dir), [], line);
    const before = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
    scaffold.ensureGitignore(dir);
    assert.strictEqual(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), before, `${line}: byte-identical`);
  }
});

// ---- pristine sample-environment detection ----
// The shape the qa-era scaffold shipped (plugin <= 0.16.x, templates/environments/qa.json).
const QA_ERA_SAMPLE = {
  portalUrl: 'https://example.com',
  defaults: { otp: '0000', password: 'Test@1234' },
  users: {
    valid_user: { phone: '0550000001', role: 'customer' },
    expired_user: { phone: '0550000002', notes: 'for negative login scenarios' },
  },
  db: {
    server: 'localhost', port: 1433, name: 'my-database', user: 'qa_user',
    password: { envSecret: 'SQLCMDPASSWORD' },
  },
  api: { baseUrl: 'https://jsonplaceholder.typicode.com', token: { envSecret: 'API_TOKEN' } },
};

test('isPristineSampleEnv: current template and the historical qa-era shape are pristine', () => {
  assert.strictEqual(scaffold.isPristineSampleEnv(TEMPLATE_ENV, PLUGIN_ROOT), true);
  assert.strictEqual(scaffold.isPristineSampleEnv(QA_ERA_SAMPLE, PLUGIN_ROOT), true);
});

// The shape main shipped briefly after PR #24 (mobile testing): the sample qc.json carried a
// placeholder `mobile` block. Projects scaffolded then still have it, untouched.
const WITH_MOBILE_PLACEHOLDER_SAMPLE = {
  ...QA_ERA_SAMPLE,
  mobile: {
    platformName: 'Android', automationName: 'UiAutomator2',
    app: '/absolute/path/to/app.apk', deviceName: 'emulator-5554',
  },
};

test('the sample environment has no mobile block: mobile is opt-in', () => {
  assert.ok(!('mobile' in TEMPLATE_ENV), 'templates/environments/qc.json must not scaffold a mobile block');
});

test('isPristineSampleEnv: the with-mobile-placeholder sample shipped after PR #24 is still pristine', () => {
  assert.strictEqual(scaffold.isPristineSampleEnv(WITH_MOBILE_PLACEHOLDER_SAMPLE, PLUGIN_ROOT), true);
  const touched = JSON.parse(JSON.stringify(WITH_MOBILE_PLACEHOLDER_SAMPLE));
  touched.mobile.app = '/Users/me/real.apk';
  assert.strictEqual(scaffold.isPristineSampleEnv(touched, PLUGIN_ROOT), false);
});

test('isPristineSampleEnv: structural comparison — key order and whitespace do not matter', () => {
  const reordered = JSON.parse(JSON.stringify({
    api: TEMPLATE_ENV.api, db: TEMPLATE_ENV.db, users: TEMPLATE_ENV.users,
    defaults: TEMPLATE_ENV.defaults, portalUrl: TEMPLATE_ENV.portalUrl,
  }));
  assert.strictEqual(scaffold.isPristineSampleEnv(reordered, PLUGIN_ROOT), true);
});

test('isPristineSampleEnv: any user-touched value means NOT pristine', () => {
  const touched = JSON.parse(JSON.stringify(TEMPLATE_ENV));
  touched.portalUrl = 'https://my-real-app.example';
  assert.strictEqual(scaffold.isPristineSampleEnv(touched, PLUGIN_ROOT), false);
  const extraKey = JSON.parse(JSON.stringify(TEMPLATE_ENV));
  extraKey.users.new_user = { phone: '0550000003' };
  assert.strictEqual(scaffold.isPristineSampleEnv(extraKey, PLUGIN_ROOT), false);
  const removedKey = JSON.parse(JSON.stringify(TEMPLATE_ENV));
  delete removedKey.db;
  assert.strictEqual(scaffold.isPristineSampleEnv(removedKey, PLUGIN_ROOT), false);
});

test('isPristineSampleEnv: null / non-object input is never pristine', () => {
  assert.strictEqual(scaffold.isPristineSampleEnv(null, PLUGIN_ROOT), false);
  assert.strictEqual(scaffold.isPristineSampleEnv('a string', PLUGIN_ROOT), false);
  assert.strictEqual(scaffold.isPristineSampleEnv(42, PLUGIN_ROOT), false);
});

test('sampleEnvShapes covers the current template plus every shipped revision', () => {
  const shapes = scaffold.sampleEnvShapes(PLUGIN_ROOT);
  assert.ok(shapes.length >= 1);
  assert.ok(shapes.some(s => { try { assert.deepStrictEqual(s, TEMPLATE_ENV); return true; } catch { return false; } }),
    'current template included');
});

// ---- Decision A-2: the shared test password is a secret in every shipped template ----
const TEMPLATE_PROJECT = JSON.parse(
  fs.readFileSync(path.join(PLUGIN_ROOT, 'templates', 'config', 'project.json'), 'utf8'));
// The project template shipped before A-2 (plain password descriptor with a default).
const PRE_A2_PROJECT_TEMPLATE = {
  ...JSON.parse(JSON.stringify(TEMPLATE_PROJECT)),
  defaultsFields: [
    { key: 'password', label: 'كلمة المرور الافتراضية', labelEn: 'Default Password', default: 'Test@1234',
      hint: 'كلمة مرور حسابات الاختبار المشتركة — تُكتب كما هي في ملف البيئة (ليست سرًّا حقيقيًا)',
      hintEn: 'The shared test-account password — written as-is into the environment file (not a real secret)' },
    { key: 'otp', label: 'OTP الافتراضي', labelEn: 'Default OTP', default: '0000' },
  ],
};

test('A-2: the sample environment references DEFAULT_PASSWORD — no plugin template ships a password value', () => {
  assert.deepStrictEqual(TEMPLATE_ENV.defaults, { otp: '0000', password: { envSecret: 'DEFAULT_PASSWORD' } });
  assert.ok(!JSON.stringify(TEMPLATE_PROJECT).includes('Test@1234'), 'the project template carries no password value');
  assert.ok(!JSON.stringify(TEMPLATE_ENV).includes('Test@1234'));
});

test('A-2: the pre-A-2 sample environment still counts as pristine (historical shape 1)', () => {
  assert.strictEqual(scaffold.isPristineSampleEnv(QA_ERA_SAMPLE, PLUGIN_ROOT), true);
  assert.strictEqual(scaffold.isPristineSampleEnv(TEMPLATE_ENV, PLUGIN_ROOT), true);
});

test('A-2: isPristineProjectConfig accepts the current and the pre-A-2 template, nothing user-touched', () => {
  assert.strictEqual(scaffold.isPristineProjectConfig(TEMPLATE_PROJECT, PLUGIN_ROOT), true);
  assert.strictEqual(scaffold.isPristineProjectConfig(PRE_A2_PROJECT_TEMPLATE, PLUGIN_ROOT), true);
  const touched = JSON.parse(JSON.stringify(PRE_A2_PROJECT_TEMPLATE));
  touched.name = 'my-real-project';
  assert.strictEqual(scaffold.isPristineProjectConfig(touched, PLUGIN_ROOT), false);
  assert.strictEqual(scaffold.isPristineProjectConfig(null, PLUGIN_ROOT), false);
});

test('A-2: the scaffolded keys-only .env lists DEFAULT_PASSWORD with an empty value', () => {
  const dir = proj();
  scaffold.scaffoldProject(dir, PLUGIN_ROOT);
  assert.match(fs.readFileSync(path.join(dir, '.env'), 'utf8'), /^DEFAULT_PASSWORD=$/m);
});

test('A-2: a freshly scaffolded, git add-ed project scans with no plain-string warning and no leak', () => {
  const { execFileSync, spawnSync } = require('node:child_process');
  const dir = scaffoldedRepo();
  execFileSync('git', ['-C', dir, 'add', '-A']);
  const r = spawnSync(process.execPath, [path.join(PLUGIN_ROOT, 'scripts', 'secret_scan.js'), '--staged'],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } });
  const out = JSON.parse(r.stdout);
  assert.strictEqual(r.status, 0, r.stdout);
  assert.deepStrictEqual(out.findings, [], 'zero findings from the plugin\'s own files');
  assert.strictEqual(out.result, 'CLEAN');
});

// ---- config/estimation.json: the user's file, committed, never scaffolded ----
const ESTIMATION = 'config/estimation.json';
const ESTIMATION_BYTES = '{\n  "schemaVersion": 1,\n  "tasks": [ { "name": "Exploratory Pass", "enabled": true, "minHours": 1, "maxHours": 3 } ],\n  "factors": { "Scope": 1 }\n}\n';

test('a fresh scaffold creates no config/estimation.json (only an approved estimation run does)', () => {
  const dir = proj();
  scaffold.scaffoldProject(dir, PLUGIN_ROOT);
  assert.ok(fs.existsSync(path.join(dir, 'config', 'project.json')), 'the scaffold ran');
  assert.ok(!fs.existsSync(path.join(dir, ESTIMATION)));
});

test('a scaffold re-run leaves an existing config/estimation.json byte-identical', () => {
  const dir = proj({ [ESTIMATION]: ESTIMATION_BYTES });
  scaffold.scaffoldProject(dir, PLUGIN_ROOT);
  scaffold.ensureGitignore(dir);
  scaffold.ensureClaudeMdBullet(dir);
  scaffold.scaffoldProject(dir, PLUGIN_ROOT);
  assert.strictEqual(fs.readFileSync(path.join(dir, ESTIMATION), 'utf8'), ESTIMATION_BYTES);
});

test('the scaffold\'s .gitignore does not ignore config/estimation.json or config/ (the file is committed)', () => {
  const { execFileSync } = require('node:child_process');
  const dir = proj({ [ESTIMATION]: ESTIMATION_BYTES });
  scaffold.scaffoldProject(dir, PLUGIN_ROOT);
  scaffold.ensureGitignore(dir);
  const lines = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8').split(/\r?\n/).map((l) => l.trim());
  for (const pattern of ['config/', 'config', '/config/', '/config', 'config/estimation.json', '*.json', 'config/*']) {
    assert.ok(!lines.includes(pattern), `.gitignore must not carry ${pattern}`);
  }
  execFileSync('git', ['-C', dir, 'init', '-q']);
  for (const rel of [ESTIMATION, 'config/project.json']) {
    let ignored = true;
    try { execFileSync('git', ['-C', dir, 'check-ignore', '-q', rel]); } catch (e) { ignored = e.status !== 1; }
    assert.strictEqual(ignored, false, `${rel} must not be ignored by git`);
  }
});

// ---- guidance bullet: filename parameter (AGENTS.md for OpenCode, CLAUDE.md default) ----
test('guidance bullet: AGENTS.md parameter creates, appends without duplicating, preserves user content', () => {
  const dir = proj({ 'AGENTS.md': '# Mine\n\nUser guidance.\n' });
  const a1 = scaffold.ensureClaudeMdBullet(dir, { fileName: 'AGENTS.md' });
  assert.strictEqual(a1.kind, 'created');
  assert.strictEqual(a1.path, 'AGENTS.md');
  const once = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.ok(once.startsWith('# Mine\n\nUser guidance.\n'), 'user content preserved verbatim above the bullet');
  assert.ok(once.includes('executions/') && once.includes('test-run artifacts'));
  assert.ok(scaffold.claudeMdHasBullet(dir, 'AGENTS.md'));
  const a2 = scaffold.ensureClaudeMdBullet(dir, { fileName: 'AGENTS.md' });
  assert.strictEqual(a2.kind, 'skipped', 'second run detects the existing bullet');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'), once, 'no duplicate bullet appended');
  assert.ok(!fs.existsSync(path.join(dir, 'CLAUDE.md')), 'CLAUDE.md is not created');
});

test('guidance bullet: default remains CLAUDE.md', () => {
  const dir = proj();
  const a = scaffold.ensureClaudeMdBullet(dir);
  assert.strictEqual(a.path, 'CLAUDE.md');
  assert.ok(fs.existsSync(path.join(dir, 'CLAUDE.md')));
  assert.ok(!fs.existsSync(path.join(dir, 'AGENTS.md')));
});

test('scaffoldProject from an .opencode plugin root writes AGENTS.md, never CLAUDE.md', () => {
  const fakeBase = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-fake-'));
  const pluginRoot = path.join(fakeBase, '.opencode');
  const put = (rel, content) => {
    const full = path.join(pluginRoot, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  };
  put('test/suite1/a.md', '# A\n');
  put('test/README.md', 'samples\n');
  put('.env.example', 'KEY=\n');
  put('skills/api-integration/templates/sample_api.json', '{}\n');
  put('skills/db-integration/templates/sample_db.json', '{}\n');
  put('templates/config/project.json', '{}\n');
  put('templates/environments/qc.json', '{}\n');
  const dir = proj();
  const actions = scaffold.scaffoldProject(dir, pluginRoot);
  assert.ok(actions.some(a => a.path === 'AGENTS.md'), 'the guidance action targets AGENTS.md');
  const agents = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.ok(agents.includes('executions/') && agents.includes('test-run artifacts'));
  assert.ok(!fs.existsSync(path.join(dir, 'CLAUDE.md')), 'no CLAUDE.md for an OpenCode-root scaffold');
  scaffold.scaffoldProject(dir, pluginRoot);
  const again = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.strictEqual(again.split('test-run artifacts').length - 1, 1, 're-run does not duplicate the bullet');
});

console.log(failures.length ? `\n${failures.length} FAILED, ${passed} passed` : `\n${passed} passed`);
process.exitCode = failures.length ? 1 : 0;
