'use strict';
// Generated OpenCode tree validation — Rev. 2 plan §7 (L1–L4).
// NEVER blanket-requires generated files. Every generated JS is frozen into:
//   A — safe-to-load module (static evidence in plan §7.1): shimmed require() probe.
//   B — side-effectful entrypoint: never required; executed ONLY via allowlisted
//       fixtures F1–F8 below, under scripts/hosts/isolation_shim.js.
//   C — unknown: not loaded/executed (BLOCKED). Provisionally none; any file not in
//       A/B, or whose hash drifts, fails the inventory assertion until reclassified.
// Revised-hash note (WP1): scaffold.js, secret_scan_core.js and ci_gate.js hashes were
// updated after the Option B topology fix (their A-era relocated strings reverted to
// the source topology, which is correct under .opencode/). No other content changed.
// Revised-hash note (interactive dependency setup): preflight.js (shared browser
// check + manager-aware CLI probe), ci_preflight.js (imports the shared check) and
// scaffold.js (node_modules/ ignore entry) changed with the OpenCode /init-test
// prerequisite-setup flow; 05-gitignore-secrets.js title/comment updated to match.
// Hashes recomputed from the generated tree built from that source. No other
// generated JS changed, and the classification sets are unchanged.
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync, spawn, spawnSync } = require('node:child_process');
const { buildTree, buildHostCommit } = require('./build_host.js');
const { trackChild, waitForExit, ensureChildDead, cleanupTempDir } = require('./child_lifecycle.js');
// git commit-tree (determinism test) needs an ident even where none is configured
// (CI runners): same convention as build_host.test.js, preserving any existing values.
for (const [k, v] of Object.entries({
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
})) {
  if (!process.env[k]) process.env[k] = v;
}
// Targeted validation only: `node generated_tree.test.js --only F7` runs prerequisites
// (inventory/materialize/syntax/shim self-test) + tests whose name contains the token.
// Default (no args, as CI runs it) executes the full suite unchanged.

const SHIM = path.join(__dirname, 'isolation_shim.js');
const REPO = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();

// Frozen classification (B paths; evidence: plan §7.1). Hash = sha256(content)[:16]
// of the Phase-1 generated tree, updated only where noted above.
const CLASS_A = new Set([
  '.opencode/skills/browser-driver/scripts/fill_secret.js', '.opencode/skills/browser-driver/scripts/login_state.js',
  '.opencode/skills/bug-report/scripts/annotate-image.js', '.opencode/skills/bug-report/scripts/create-bug.js',
  '.opencode/skills/bug-report/scripts/read-workitem.js',
  '.opencode/skills/endpoint-testing/scripts/studio/channel.js', '.opencode/skills/endpoint-testing/scripts/studio/server.js',
  '.opencode/skills/endpoint-testing/scripts/write_result.js',
  '.opencode/skills/optimize-login/scripts/session.js',
  '.opencode/skills/swagger-import/scripts/browser_bridge.js', '.opencode/skills/swagger-import/scripts/project_values.js',
  '.opencode/skills/task-estimation/scripts/create-tasks.js',
  '.opencode/skills/test-design/scripts/create-cases.js', '.opencode/skills/test-design/scripts/testplan.js',
  '.opencode/skills/test-execution/scripts/ci_gate.js', '.opencode/skills/test-execution/scripts/ci_preflight.js',
  '.opencode/skills/test-execution/scripts/preflight.js', '.opencode/skills/test-execution/scripts/spec_drivers.js',
  '.opencode/skills/test-execution/scripts/write_verdict.js',
  '.opencode/skills/tracker-ops/scripts/workitem.js',
  '.opencode/scripts/release-gate/gate-ledger.js', '.opencode/scripts/release-gate/inject-env.js',
  '.opencode/scripts/release-gate/prepare.js', '.opencode/scripts/release-gate/scan-secrets.js',
  '.opencode/scripts/release-gate/teardown.js', '.opencode/scripts/release-gate/verify-reports.js',
  '.opencode/scripts/release-gate/verify-wizard.js', '.opencode/scripts/self_update.js',
  '.opencode/skills/endpoint-testing/scripts/studio/data_store.js',
  '.opencode/skills/endpoint-testing/scripts/studio/http_util.js',
  '.opencode/skills/endpoint-testing/scripts/studio/studio_view.js',
  '.opencode/skills/endpoint-testing/scripts/studio/suite_store.js',
  '.opencode/skills/endpoint-testing/scripts/studio/wizard.js',
  '.opencode/skills/swagger-import/scripts/swagger_model.js',
  '.opencode/skills/task-estimation/scripts/estimation/defaults.js',
  '.opencode/skills/task-estimation/scripts/estimation/history.js',
  '.opencode/skills/task-estimation/scripts/estimation/placement.js',
  '.opencode/skills/task-estimation/scripts/strategies/ado.js',
  '.opencode/skills/task-estimation/scripts/strategies/conformance/ado.fixture.js',
  '.opencode/skills/task-estimation/scripts/strategies/conformance/jira.fixture.js',
  '.opencode/skills/task-estimation/scripts/strategies/index.js',
  '.opencode/skills/task-estimation/scripts/strategies/jira.js',
  '.opencode/skills/task-estimation/scripts/strategies/rules.js',
  '.opencode/scripts/lib/env_key_map.js', '.opencode/scripts/lib/estimation_config.js',
  '.opencode/scripts/lib/git_plumbing.js', '.opencode/scripts/lib/precommit_hook.js',
  '.opencode/scripts/lib/project_config.js', '.opencode/scripts/lib/scaffold.js',
  '.opencode/scripts/lib/secret_scan_core.js',
  '.opencode/scripts/lib/tracker/adapters/ado.js', '.opencode/scripts/lib/tracker/adapters/jira.js',
  '.opencode/scripts/lib/tracker/adf.js', '.opencode/scripts/lib/tracker/cache.js',
  '.opencode/scripts/lib/tracker/errors.js', '.opencode/scripts/lib/tracker/index.js',
  '.opencode/scripts/lib/tracker/ledger.js', '.opencode/scripts/lib/version.js',
  '.opencode/scripts/migrations/01-rename-integrations-folder.js',
  '.opencode/scripts/migrations/02-absorb-agentex-config.js',
  '.opencode/scripts/migrations/03-env-split.js',
  '.opencode/scripts/migrations/04-catalog-db-connection.js',
  '.opencode/scripts/migrations/05-gitignore-secrets.js',
  '.opencode/scripts/migrations/06-claude-md-bullet.js',
  '.opencode/scripts/migrations/07-fill-gaps.js',
  '.opencode/scripts/migrations/08-spec-drift-scan.js',
  '.opencode/scripts/migrations/09-figma-config.js',
  '.opencode/scripts/migrations/10-phantom-sample-env.js',
  '.opencode/scripts/migrations/11-user-field-schema.js',
  '.opencode/scripts/wizard/engine.js',
]);
const CLASS_B = new Set([
  '.opencode/skills/api-integration/scripts/run_api.js', '.opencode/skills/ask-kb/scripts/ask_kb.js',
  '.opencode/skills/bug-report/scripts/check-image.js',
  '.opencode/skills/db-integration/scripts/run_db.js',
  '.opencode/skills/endpoint-testing/scripts/run_suite.js',
  '.opencode/skills/extent-report/scripts/make_html_report.js',
  '.opencode/skills/mobile-testing/scripts/appium_client.js',
  '.opencode/skills/mobile-testing/scripts/init_run.js',
  '.opencode/skills/mobile-testing/scripts/merge_run.js',
  '.opencode/skills/mobile-testing/scripts/preflight.js',
  '.opencode/skills/swagger-import/scripts/import_swagger.js',
  '.opencode/skills/test-execution/scripts/init_run.js',
  '.opencode/skills/test-execution/scripts/merge_run.js',
  '.opencode/skills/ui-check/scripts/fetch_baseline.js',
  '.opencode/scripts/init.js', '.opencode/scripts/migrate.js',
  '.opencode/scripts/precommit_hook.js', '.opencode/scripts/secret_scan.js',
  '.opencode/scripts/wizard/server.js',
]);
const HASHES = {
  '.opencode/skills/browser-driver/scripts/fill_secret.js': '15a8dafae018a253',
  '.opencode/skills/browser-driver/scripts/login_state.js': 'c7c0deaf8107426c',
  '.opencode/skills/bug-report/scripts/annotate-image.js': '1b5173ca229b4f27',
  '.opencode/skills/bug-report/scripts/create-bug.js': '1a5360854eec6d87',
  '.opencode/skills/bug-report/scripts/read-workitem.js': 'b90c32daae39a373',
  '.opencode/skills/endpoint-testing/scripts/studio/channel.js': 'af860da13ea2ace3',
  '.opencode/skills/endpoint-testing/scripts/studio/server.js': '077304c1ce16421f',
  '.opencode/skills/endpoint-testing/scripts/write_result.js': '2cd4f1f5aa57bc8e',
  '.opencode/skills/optimize-login/scripts/session.js': 'f676fa4a664359c7',
  '.opencode/skills/swagger-import/scripts/browser_bridge.js': 'ef64828269723463',
  '.opencode/skills/swagger-import/scripts/project_values.js': 'c3b668fc5c27a5d0',
  '.opencode/skills/task-estimation/scripts/create-tasks.js': '3aeaab8ed8bf52f7',
  '.opencode/skills/test-design/scripts/create-cases.js': '43c1b21fd3f6b030',
  '.opencode/skills/test-design/scripts/testplan.js': '1a3eecb5cef085ea',
  '.opencode/skills/test-execution/scripts/ci_gate.js': 'f516557a1bfdd45d',
  '.opencode/skills/test-execution/scripts/ci_preflight.js': '2faa04e43d30dd86',
  '.opencode/skills/test-execution/scripts/preflight.js': 'b6352f908f4b2b23',
  '.opencode/skills/test-execution/scripts/spec_drivers.js': '0d5bd6920db6c73d',
  '.opencode/skills/test-execution/scripts/write_verdict.js': 'd65f6da2446232ad',
  '.opencode/skills/tracker-ops/scripts/workitem.js': 'ee52c827d22ddf4a',
  '.opencode/scripts/release-gate/gate-ledger.js': 'ad8a14f42522b047',
  '.opencode/scripts/release-gate/inject-env.js': 'b530ab691ed04d84',
  '.opencode/scripts/release-gate/prepare.js': '84fe9a533df2cee4',
  '.opencode/scripts/release-gate/scan-secrets.js': 'c6b7fe45b1c6edd7',
  '.opencode/scripts/release-gate/teardown.js': '8033443fd07b4b7a',
  '.opencode/scripts/release-gate/verify-reports.js': '9c5590f0a1f15391',
  '.opencode/scripts/release-gate/verify-wizard.js': 'e7013ce6d748afe5',
  '.opencode/scripts/self_update.js': 'd313ee77f0db85a4',
  '.opencode/skills/endpoint-testing/scripts/studio/data_store.js': '1b85ac9124140ddf',
  '.opencode/skills/endpoint-testing/scripts/studio/http_util.js': 'ae7feef486514611',
  '.opencode/skills/endpoint-testing/scripts/studio/studio_view.js': 'd6c47d81899aaa99',
  '.opencode/skills/endpoint-testing/scripts/studio/suite_store.js': 'd68ecd0489ec105a',
  '.opencode/skills/endpoint-testing/scripts/studio/wizard.js': '072aeb490c9e1ec4',
  '.opencode/skills/swagger-import/scripts/swagger_model.js': 'a7be4182c2b13da0',
  '.opencode/skills/task-estimation/scripts/estimation/defaults.js': '1d873268bfa5187d',
  '.opencode/skills/task-estimation/scripts/estimation/history.js': '0b3b583cc1dfc7c4',
  '.opencode/skills/task-estimation/scripts/estimation/placement.js': '3e140c265a019213',
  '.opencode/skills/task-estimation/scripts/strategies/ado.js': '98f11ff1dfc08a58',
  '.opencode/skills/task-estimation/scripts/strategies/conformance/ado.fixture.js': 'adaa2f70e6f90a51',
  '.opencode/skills/task-estimation/scripts/strategies/conformance/jira.fixture.js': '3938e1d19ec2ce05',
  '.opencode/skills/task-estimation/scripts/strategies/index.js': '55333f00c6d7c6b7',
  '.opencode/skills/task-estimation/scripts/strategies/jira.js': '779c200e432e20a7',
  '.opencode/skills/task-estimation/scripts/strategies/rules.js': '4dee3e8ce74be734',
  '.opencode/scripts/lib/env_key_map.js': 'ff4e64e9b5c10eb4',
  '.opencode/scripts/lib/estimation_config.js': 'bf610c6bb821e992',
  '.opencode/scripts/lib/git_plumbing.js': '23745bae23373f31',
  '.opencode/scripts/lib/precommit_hook.js': '2dbf0dff82aeb038',
  '.opencode/scripts/lib/project_config.js': '27c1016ab24dcc21',
  '.opencode/scripts/lib/scaffold.js': '60490b914d75ab94',
  '.opencode/scripts/lib/secret_scan_core.js': 'ed201c069a92d8aa',
  '.opencode/scripts/lib/tracker/adapters/ado.js': '3376ab4cf818fe1d',
  '.opencode/scripts/lib/tracker/adapters/jira.js': '2673afdbcff7e920',
  '.opencode/scripts/lib/tracker/adf.js': 'e4a53f72857c1a07',
  '.opencode/scripts/lib/tracker/cache.js': '9789d33ec044cc51',
  '.opencode/scripts/lib/tracker/errors.js': '71fc456d203004cf',
  '.opencode/scripts/lib/tracker/index.js': 'f36c675cee335fee',
  '.opencode/scripts/lib/tracker/ledger.js': 'cf0ec4db841d9dde',
  '.opencode/scripts/lib/version.js': '6f6429acc7a5ca68',
  '.opencode/scripts/migrations/01-rename-integrations-folder.js': 'ec93d3480fc8166b',
  '.opencode/scripts/migrations/02-absorb-agentex-config.js': '248f036ac2b66b02',
  '.opencode/scripts/migrations/03-env-split.js': '105f6076bd70d337',
  '.opencode/scripts/migrations/04-catalog-db-connection.js': 'a9a1867f886ac126',
  '.opencode/scripts/migrations/05-gitignore-secrets.js': '56394e8be7fbf6ae',
  '.opencode/scripts/migrations/06-claude-md-bullet.js': 'ef64c3ea5cb4af64',
  '.opencode/scripts/migrations/07-fill-gaps.js': '9f63d11af868f3ee',
  '.opencode/scripts/migrations/08-spec-drift-scan.js': 'ab17533cfc6cc51c',
  '.opencode/scripts/migrations/09-figma-config.js': '4bb2b9d415f0c5ea',
  '.opencode/scripts/migrations/10-phantom-sample-env.js': 'aff6aba80219e7c2',
  '.opencode/scripts/migrations/11-user-field-schema.js': '772e717d0949de9c',
  '.opencode/scripts/wizard/engine.js': '9c6ec54dd0eafd7b',
  '.opencode/skills/api-integration/scripts/run_api.js': '21c8ff94d76d813a',
  '.opencode/skills/ask-kb/scripts/ask_kb.js': '7e3d4aeb298b3338',
  '.opencode/skills/bug-report/scripts/check-image.js': 'cc62fa58c8ada322',
  '.opencode/skills/db-integration/scripts/run_db.js': 'adcf6ee9305944f5',
  '.opencode/skills/endpoint-testing/scripts/run_suite.js': '2cc1baa82c5842b8',
  '.opencode/skills/extent-report/scripts/make_html_report.js': 'b5971731f8b707da',
  '.opencode/skills/mobile-testing/scripts/appium_client.js': '77f854c1cabc346b',
  '.opencode/skills/mobile-testing/scripts/init_run.js': '2f27ed7fd14f6f65',
  '.opencode/skills/mobile-testing/scripts/merge_run.js': 'b567d5db58badac6',
  '.opencode/skills/mobile-testing/scripts/preflight.js': 'dd45dd0193578439',
  '.opencode/skills/swagger-import/scripts/import_swagger.js': '564a5171a1e28a36',
  '.opencode/skills/test-execution/scripts/init_run.js': 'df59a8bbdb78e1ac',
  '.opencode/skills/test-execution/scripts/merge_run.js': '1d466f2038ee8823',
  '.opencode/skills/ui-check/scripts/fetch_baseline.js': '61211ff3aef1dd2d',
  '.opencode/scripts/init.js': '781eee3acb6e3668',
  '.opencode/scripts/migrate.js': 'eed6dab90b7a4de6',
  '.opencode/scripts/precommit_hook.js': 'c0ced993d6359340',
  '.opencode/scripts/secret_scan.js': 'eb1dfed9472615f5',
  '.opencode/scripts/wizard/server.js': '77abf82d76d7b0ad',
};
// B entrypoints executed by NO fixture: execution evidence is L1 + syntax only
// (BLOCKED in §7.3 accounting), plus source-suite/WP6 coverage. Documented, not hidden.
const B_NOT_ALLOWLISTED = [
  '.opencode/skills/api-integration/scripts/run_api.js', '.opencode/skills/ask-kb/scripts/ask_kb.js',
  '.opencode/skills/bug-report/scripts/check-image.js', '.opencode/skills/db-integration/scripts/run_db.js',
  '.opencode/skills/endpoint-testing/scripts/run_suite.js',
  '.opencode/skills/extent-report/scripts/make_html_report.js',
  '.opencode/skills/mobile-testing/scripts/appium_client.js',
  '.opencode/skills/mobile-testing/scripts/init_run.js', '.opencode/skills/mobile-testing/scripts/merge_run.js',
  '.opencode/skills/mobile-testing/scripts/preflight.js',
  '.opencode/skills/swagger-import/scripts/import_swagger.js',
  '.opencode/skills/test-execution/scripts/init_run.js', '.opencode/skills/test-execution/scripts/merge_run.js',
  '.opencode/skills/ui-check/scripts/fetch_baseline.js', '.opencode/scripts/precommit_hook.js',
];

let passed = 0; const failures = []; const blocked = [];
const ONLY = process.argv[2] === '--only' ? process.argv[3] : null;
const PREREQ = ['inventory:', 'materialize', 'syntax:', 'isolation shim'];
async function test(name, fn) {
  if (ONLY && !name.includes(ONLY) && !PREREQ.some((p) => name.startsWith(p))) return;
  try { await fn(); passed++; console.log(`  ok - ${name}`); }
  catch (e) { failures.push(`${name}: ${e.message}`); console.error(`  FAIL - ${name}: ${e.message}`); }
}
function outcomesBlocked(name, why) { blocked.push(`${name}: ${why}`); console.log(`  BLOCKED - ${name}: ${why}`); }

const sha16 = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
const gitStatus = () => execFileSync('git', ['status', '--porcelain'], { cwd: REPO, encoding: 'utf8' });

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-gen-tree-'));
  assert.ok(path.resolve(tmpRoot).startsWith(path.resolve(os.tmpdir())), 'temp root must be under os.tmpdir()');
  const genRoot = path.join(tmpRoot, 'gen');
  const installRoot = path.join(genRoot, '.opencode');
  const fixtureHome = path.join(tmpRoot, 'home');
  fs.mkdirSync(fixtureHome, { recursive: true });
  const built = buildTree({ cwd: REPO, source: 'HEAD', host: 'opencode' });
  const statusBefore = gitStatus();
  let fixtureServer = null; let fixturePort = 0; let fixtureTrack = null;

  function shimEnv({ roots, loopbackPort = 0, spawnRules = [], stub = null, logName }) {
    const log = path.join(tmpRoot, logName);
    return {
      ...shimBaseEnv(), NODE_OPTIONS: `--require ${SHIM}`,
      AGENTEX_SHIM_LOG: log, AGENTEX_SHIM_ROOTS: JSON.stringify(roots),
      AGENTEX_SHIM_LOOPBACK_PORT: String(loopbackPort),
      AGENTEX_SHIM_SPAWN: JSON.stringify(spawnRules),
      ...(stub ? { AGENTEX_SHIM_STUB: stub } : {}),
    };
  }
  function shimBaseEnv() {
    const env = { PATH: process.env.PATH, HOME: fixtureHome, USERPROFILE: fixtureHome, TMPDIR: tmpRoot, TEMP: tmpRoot, TMP: tmpRoot };
    if (process.platform === 'win32') env.SystemRoot = process.env.SystemRoot;
    return env;
  }
  function runNode(args, { cwd, env, timeout = 15000 }) {
    return spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8', timeout, maxBuffer: 1 << 24 });
  }
  function logEntries(logPath) {
    if (!fs.existsSync(logPath)) return [];
    return fs.readFileSync(logPath, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } });
  }
  function assertNoBlocked(logPath, since = 0) {
    const bad = logEntries(logPath).slice(since).filter((e) => e.action === 'BLOCK');
    assert.deepStrictEqual(bad, [], `shim blocked entries: ${JSON.stringify(bad.slice(0, 3))}`);
  }

  try {
    await test('inventory: generated JS set and frozen hashes match the classification map', () => {
      assert.deepStrictEqual(built.findings, []);
      const js = [...built.files.keys()].filter((p) => p.endsWith('.js')).sort();
      assert.deepStrictEqual(js, Object.keys(HASHES).sort());
      assert.strictEqual(CLASS_A.size + CLASS_B.size, 89);
      for (const p of js) assert.strictEqual(sha16(built.files.get(p).buf), HASHES[p], `hash drift (reclassification required): ${p}`);
    });

    await test('materialize generated tree into temp only', () => {
      for (const [p, f] of built.files) {
        if (f.mode === '120000') continue;
        const dest = path.join(genRoot, p);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, f.buf);
      }
    });

    await test('syntax: every generated JS compiles (parse only, nothing executes)', () => {
      for (const p of [...built.files.keys()].filter((x) => x.endsWith('.js'))) {
        new vm.Script(built.files.get(p).buf.toString('utf8'), { filename: p });
      }
    });

    let shimOk = false;
    await test('isolation shim self-test (gate: no generated code runs unless this passes)', async () => {
      // The loopback fixture lives in its OWN child process: spawnSync would block
      // this harness's event loop and deadlock an in-process server.
      fixtureServer = spawn(process.execPath, ['-e', "const h = require('node:http'); const s = h.createServer((q, r) => { r.writeHead(200); r.end('ok'); }); s.listen(0, '127.0.0.1', () => console.log('PORT ' + s.address().port));"], { stdio: ['ignore', 'pipe', 'pipe'] });
      fixtureTrack = trackChild(fixtureServer);
      fixturePort = await new Promise((resolve, reject) => {
        let buf = '';
        fixtureServer.stdout.on('data', (d) => { buf += d; const m = buf.match(/PORT (\d+)/); if (m) resolve(Number(m[1])); });
        fixtureServer.once('exit', () => reject(new Error('fixture server exited early')));
        setTimeout(() => reject(new Error('fixture server never announced a port')), 10000);
      });
      const roots = [tmpRoot];
      const env = shimEnv({ roots, loopbackPort: fixturePort, logName: 'shim-selftest.jsonl' });
      const probe = (code) => runNode(['-e', code], { cwd: tmpRoot, env, timeout: 10000 });
      const mustBlock = (code, label) => {
        const r = probe(code);
        assert.ok(r.status !== 0 && (r.stderr || '').includes('isolation shim'), `${label} was not blocked: status=${r.status} out=${r.stdout} err=${r.stderr}`);
      };
      mustBlock(`fetch('https://example.com').then(() => console.log('UNBLOCKED'))`, 'external fetch');
      mustBlock(`require('node:child_process').spawnSync('echo', ['hi'])`, 'spawn echo');
      const escapePath = path.join(REPO, 'SHIM-SELFTEST-SHOULD-NOT-EXIST.txt');
      mustBlock(`require('node:fs').writeFileSync(${JSON.stringify(escapePath)}, 'x')`, 'write outside temp');
      assert.ok(!fs.existsSync(escapePath), 'self-test escape file was created despite the block');
      mustBlock(`require('node:net').connect(9, '127.0.0.1')`, 'non-fixture loopback port');
      const good = probe(`require('node:fs').writeFileSync(${JSON.stringify(path.join(tmpRoot, 'inside.txt'))}, 'x'); fetch('http://127.0.0.1:${fixturePort}/').then(async (r) => { console.log('sentinel:' + r.status + ':' + await r.text()); })`);
      assert.strictEqual(good.status, 0, good.stderr);
      assert.ok(good.stdout.includes('sentinel:200:ok'), good.stdout);
      shimOk = true;
    });
    if (!shimOk) { outcomesBlocked('L2/L3 execution', 'shim self-test failed — no generated code executed'); return; }

    await test('L1: every literal __dirname traversal and relative require resolves in the generated tree', () => {
      const keys = new Set(built.files.keys());
      const broken = [];
      for (const p of [...keys].filter((x) => x.endsWith('.js'))) {
        const text = built.files.get(p).buf.toString('utf8');
        const dir = path.posix.dirname(p) === '.' ? '' : path.posix.dirname(p);
        const resolveRel = (args) => {
          const parts = dir ? dir.split('/').filter(Boolean) : [];
          for (const a of args) { if (a === '..') parts.pop(); else if (a !== '.' && a !== '') parts.push(a); }
          return parts.join('/');
        };
        const check = (expr, args) => {
          const tgt = resolveRel(args);
          if (!tgt) return; // resolves to tree root (a directory)
          const isDir = [...keys].some((k) => k.startsWith(tgt + '/'));
          if (!isDir && ![tgt, tgt + '.js', tgt + '/index.js'].some((c) => keys.has(c))) broken.push(`${p} :: ${expr.replace(/\s+/g, ' ')} => ${tgt}`);
        };
        let m;
        const re = /path\.(?:join|resolve)\(\s*__dirname((?:\s*,\s*(?:"[^"]*"|'[^']*'))*)\s*\)/g;
        while ((m = re.exec(text))) check(m[0], [...m[1].matchAll(/"([^"]*)"|'([^']*)'/g)].map((x) => x[1] ?? x[2]));
        const re2 = /require\(\s*(["'])(\.\.?\/[^"']*)\1\s*\)/g;
        while ((m = re2.exec(text))) check(m[0], m[2].split('/'));
      }
      assert.deepStrictEqual(broken, [], `broken refs:\n${broken.join('\n')}`);
    });

    await test('L2: class-A modules load under the shim (sentinel + exit 0; timeout = FAIL)', () => {
      const probePath = path.join(tmpRoot, 'probe.js');
      fs.writeFileSync(probePath, `const fs = require('node:fs'); try { require(process.argv[2]); fs.writeSync(1, 'SENTINEL_OK\\n'); } catch (e) { console.error(e.code || e.name || 'Error'); console.error(String(e.message).split('\\n')[0]); process.exit(3); }`);
      const logs = [];
      for (const p of [...CLASS_A].sort()) {
        const logName = `probe-${sha16(Buffer.from(p)).slice(0, 8)}.jsonl`;
        const env = shimEnv({ roots: [genRoot, tmpRoot], logName });
        const r = runNode([probePath, path.join(genRoot, p)], { cwd: tmpRoot, env, timeout: 10000 });
        assert.strictEqual(r.status, 0, `${p}: status=${r.status} err=${(r.stderr || '').trim().split('\n').slice(0, 2).join(' | ')}`);
        assert.ok(r.stdout.includes('SENTINEL_OK'), p);
        logs.push(path.join(tmpRoot, logName));
      }
      for (const l of logs) assertNoBlocked(l);
    });
    for (const b of B_NOT_ALLOWLISTED) outcomesBlocked(`B-exec ${path.posix.basename(b)}`, 'entrypoint not on the F1–F8 allowlist; L1+syntax evidence only');

    // Shared temp consumer project for F1/F3 (api-driver spec + loopback portal).
    const proj = path.join(tmpRoot, 'proj');
    fs.mkdirSync(path.join(proj, 'config'), { recursive: true });
    fs.mkdirSync(path.join(proj, 'environments'), { recursive: true });
    fs.mkdirSync(path.join(proj, 'test'), { recursive: true });
    fs.writeFileSync(path.join(proj, 'config', 'project.json'), '{}\n');
    fs.writeFileSync(path.join(proj, 'environments', 'qc.json'), JSON.stringify({ name: 'qc', portalUrl: `http://127.0.0.1:${fixturePort}/` }));
    fs.writeFileSync(path.join(proj, 'test', 'api-spec.md'), 'Drivers: api\n\n## Cases\n- api: ping\n');
    const manifestVersion = JSON.parse(fs.readFileSync(path.join(installRoot, '.claude-plugin', 'plugin.json'), 'utf8')).version;
    const ciPreflight = path.join(installRoot, 'skills', 'test-execution', 'scripts', 'ci_preflight.js');

    await test('F1: ci_preflight (api needs, loopback portal) exits 0 with pluginVersion ok', () => {
      const env = shimEnv({ roots: [genRoot, proj, tmpRoot], loopbackPort: fixturePort, logName: 'f1.jsonl' });
      const r = runNode([ciPreflight, '--env', 'qc', '--needs', 'api'], { cwd: proj, env });
      assert.strictEqual(r.status, 0, r.stderr);
      const line = JSON.parse(r.stdout.trim().split('\n').pop());
      assert.strictEqual(line.ok, true, JSON.stringify(line.blockedReasons));
      assert.strictEqual(line.checks.pluginVersion.ok, true);
      assert.strictEqual(line.checks.pluginVersion.plugin, manifestVersion);
      assertNoBlocked(path.join(tmpRoot, 'f1.jsonl'));
    });

    await test('F2: write_verdict writes a PASS verdict with non-null pluginVersion', () => {
      const summary = path.join(tmpRoot, 'summary.json');
      fs.writeFileSync(summary, JSON.stringify({ summary: { passed: 2 } }));
      const env = shimEnv({ roots: [genRoot, proj, tmpRoot], logName: 'f2.jsonl' });
      const script = path.join(installRoot, 'skills', 'test-execution', 'scripts', 'write_verdict.js');
      const r = runNode([script, '--summary', summary, '--run-dir', 'executions/run1', '--env', 'qc'], { cwd: proj, env });
      assert.strictEqual(r.status, 0, r.stderr);
      const v = JSON.parse(fs.readFileSync(path.join(proj, 'executions', 'run1', 'verdict.json'), 'utf8'));
      assert.strictEqual(v.verdict, 'PASS');
      assert.strictEqual(v.pluginVersion, manifestVersion);
      assertNoBlocked(path.join(tmpRoot, 'f2.jsonl'));
    });

    await test('F3: ci_gate usage path spawns nothing; stub chain proves PLUGIN_ROOT/DEFAULT_SETTINGS/preflight', () => {
      const gate = path.join(installRoot, 'skills', 'test-execution', 'scripts', 'ci_gate.js');
      const roots = [genRoot, proj, tmpRoot];
      const usage = runNode([gate], { cwd: proj, env: shimEnv({ roots, logName: 'f3-usage.jsonl' }) });
      assert.strictEqual(usage.status, 2, usage.stderr);
      assert.strictEqual(JSON.parse(usage.stdout.trim()).blockedReasons[0].code, 'usage');
      assertNoBlocked(path.join(tmpRoot, 'f3-usage.jsonl'));
      const stub = path.join(tmpRoot, 'stub.js');
      const stubLog = path.join(tmpRoot, 'stub-argv.log');
      fs.writeFileSync(stub, [
        "const fs = require('node:fs'); const path = require('node:path');",
        `fs.appendFileSync(${JSON.stringify(stubLog)}, JSON.stringify(process.argv.slice(2)) + '\\n');`,
        "const p = process.env.AGENTEX_VERDICT_PATH; fs.mkdirSync(path.dirname(p), { recursive: true });",
        "fs.writeFileSync(p, JSON.stringify({ verdict: 'PASS', exitCode: 0, counts: { passed: 1, failed: 0, blocked: 0, warnings: 0, viewMismatch: 0, flaky: 0, naDescoped: 0, notRun: 0 }, runDir: 'executions/stubrun' }));",
      ].join('\n'));
      const env = shimEnv({ roots, loopbackPort: fixturePort, spawnRules: ['node-install', 'stub'], stub, logName: 'f3.jsonl' });
      const r = runNode([gate, '--spec', 'test/api-spec.md', '--env', 'qc', '--retries', '0', '--timeout-minutes', '1', '--claude-cmd', `node "${stub}"`], { cwd: proj, env, timeout: 30000 });
      assert.strictEqual(r.status, 0, `${r.stderr}\n${r.stdout}`);
      const verdict = JSON.parse(r.stdout.trim().split('\n').pop());
      assert.strictEqual(verdict.verdict, 'PASS');
      const argv = JSON.parse(fs.readFileSync(stubLog, 'utf8').trim());
      const settingsAt = argv.indexOf('--settings');
      assert.ok(settingsAt >= 0, 'stub argv has no --settings');
      assert.strictEqual(argv[settingsAt + 1], path.join(installRoot, 'skills', 'test-execution', 'templates', 'ci', 'ci-settings.json'));
      assert.ok(fs.existsSync(argv[settingsAt + 1]));
      const pluginDirAt = argv.indexOf('--plugin-dir');
      assert.strictEqual(argv[pluginDirAt + 1], installRoot);
      const bad = logEntries(path.join(tmpRoot, 'f3.jsonl')).filter((e) => e.action === 'BLOCK');
      assert.deepStrictEqual(bad, [], `unexpected shim blocks: ${JSON.stringify(bad.slice(0, 3))}`);
    });

    await test('F4: secret_scan --tracked flags a planted fake secret and passes clean', () => {
      const repo = path.join(tmpRoot, 'scanrepo');
      fs.mkdirSync(repo, { recursive: true });
      const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' });
      git('init', '-q'); git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't');
      fs.writeFileSync(path.join(repo, 'clean.txt'), 'hello\n');
      git('add', '-A'); git('commit', '-qm', 'init');
      // .env stays UNTRACKED: it is the needle source (read from the project dir),
      // never a scanned tracked file. Committing it would itself be a leak
      // (env-file-tracked) and poison the clean phase.
      fs.writeFileSync(path.join(repo, '.env'), 'FAKE_TOKEN=zzzsupersecret123456\n');
      const script = path.join(installRoot, 'scripts', 'secret_scan.js');
      const env = shimEnv({ roots: [genRoot, repo, tmpRoot], spawnRules: ['git-read'], logName: 'f4.jsonl' });
      const clean = runNode([script, '--tracked', '--project', repo], { cwd: repo, env });
      assert.strictEqual(clean.status, 0, `${clean.stderr}\n${clean.stdout}`);
      assert.strictEqual(JSON.parse(clean.stdout.trim()).result, 'CLEAN');
      assert.ok(!clean.stdout.includes('zzzsupersecret123456'));
      fs.writeFileSync(path.join(repo, 'clean.txt'), 'token is zzzsupersecret123456\n');
      const leaky = runNode([script, '--tracked', '--project', repo], { cwd: repo, env });
      assert.strictEqual(leaky.status, 1, `${leaky.stderr}\n${leaky.stdout}`);
      assert.ok(leaky.stdout.includes('"LEAK"'), leaky.stdout);
      assert.ok(!leaky.stdout.includes('zzzsupersecret123456'), 'secret value leaked into output');
    });

    let scaffoldProjectRoot = null;
    await test('F5+F6: scaffold library and init.js CLI scaffold a temp project (B topology)', () => {
      scaffoldProjectRoot = path.join(tmpRoot, 'scaffolded');
      const driver = path.join(tmpRoot, 'scaffold-driver.js');
      fs.writeFileSync(driver, [
        "const s = require(process.argv[2]);",
        "const actions = s.scaffoldProject(process.argv[3], process.argv[4]);",
        "console.log(JSON.stringify({ actions: actions.length, version: s.readPluginVersion(process.argv[4]) }));",
      ].join('\n'));
      const env = shimEnv({ roots: [genRoot, scaffoldProjectRoot, tmpRoot], logName: 'f5.jsonl' });
      const r = runNode([driver, path.join(installRoot, 'scripts', 'lib', 'scaffold.js'), scaffoldProjectRoot, installRoot], { cwd: tmpRoot, env });
      assert.strictEqual(r.status, 0, r.stderr);
      assert.strictEqual(JSON.parse(r.stdout.trim()).version, manifestVersion);
      for (const f of ['integration/sample_api.json', 'integration/sample_db.json', 'config/project.json', 'environments/qc.json', '.env', 'test/suite1']) {
        assert.ok(fs.existsSync(path.join(scaffoldProjectRoot, f)), `missing scaffolded ${f}`);
      }
      const initProject = path.join(tmpRoot, 'initproj');
      fs.mkdirSync(initProject, { recursive: true });
      const env6 = shimEnv({ roots: [genRoot, initProject, tmpRoot], logName: 'f6.jsonl' });
      const init = runNode([path.join(installRoot, 'scripts', 'init.js'), initProject], { cwd: initProject, env: env6 });
      assert.strictEqual(init.status, 0, `${init.stderr}\n${init.stdout}`);
      assert.ok(init.stdout.includes('scaffold done'), init.stdout);
      const stamp = JSON.parse(fs.readFileSync(path.join(initProject, '.agentex', 'version.json'), 'utf8'));
      assert.strictEqual(stamp.version, manifestVersion);
      // Guidance file: the generated tree root is .opencode, so the scaffold writes AGENTS.md, never CLAUDE.md.
      assert.ok(fs.readFileSync(path.join(initProject, 'AGENTS.md'), 'utf8').includes('test-run artifacts'), 'AGENTS.md carries the executions bullet');
      assert.ok(!fs.existsSync(path.join(initProject, 'CLAUDE.md')), 'no CLAUDE.md from an OpenCode-root scaffold');
      scaffoldProjectRoot = initProject;
    });

    await test('F8: migrate.js on a stamped current project is an already-up-to-date no-op', () => {
      if (!scaffoldProjectRoot) { // --only F8: F5+F6 did not run, build the stamp fixture here
        scaffoldProjectRoot = path.join(tmpRoot, 'initproj8');
        fs.mkdirSync(scaffoldProjectRoot, { recursive: true });
        const envInit = shimEnv({ roots: [genRoot, scaffoldProjectRoot, tmpRoot], logName: 'f8-init.jsonl' });
        const initRun = runNode([path.join(installRoot, 'scripts', 'init.js'), scaffoldProjectRoot], { cwd: scaffoldProjectRoot, env: envInit });
        assert.strictEqual(initRun.status, 0, `${initRun.stderr}\n${initRun.stdout}`);
      }
      const git = (...a) => execFileSync('git', a, { cwd: scaffoldProjectRoot, encoding: 'utf8' });
      git('init', '-q'); git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't');
      git('add', '-A'); git('commit', '-qm', 'scaffold');
      const env = shimEnv({ roots: [genRoot, scaffoldProjectRoot, tmpRoot], spawnRules: ['git-read'], logName: 'f8.jsonl' });
      const r = runNode([path.join(installRoot, 'scripts', 'migrate.js')], { cwd: scaffoldProjectRoot, env, timeout: 30000 });
      assert.strictEqual(r.status, 0, `${r.stderr}\n${r.stdout}`);
      assert.match(r.stdout, /already up to date/);
    });
    outcomesBlocked('F8-legacy-apply', 'full legacy-migration fixture deferred (source migrate.test.js covers behavior); no-op wiring proven above');

    await test('F7: wizard server serves /setup on loopback and terminates via GET /api/done', async () => {
      const wizProject = path.join(tmpRoot, 'wizproj');
      fs.mkdirSync(wizProject, { recursive: true });
      const freePort = await new Promise((resolve, reject) => {
        const s = http.createServer();
        s.once('error', reject);
        s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
      });
      const env = shimEnv({ roots: [genRoot, wizProject, tmpRoot], loopbackPort: freePort, logName: 'f7.jsonl' });
      const child = spawn(process.execPath, [path.join(installRoot, 'scripts', 'wizard', 'server.js'), wizProject, `--port=${freePort}`, '--no-open'], { cwd: wizProject, env, stdio: ['ignore', 'pipe', 'pipe'] });
      // Exit listener registered NOW, synchronously after spawn: a wizard that exits
      // before any wait still resolves waitForExit (the pre-repair race hung here).
      const tracked = trackChild(child);
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { out += d; });
      const probeFetch = (p, headers = {}) => {
        const clean = { ...process.env };
        delete clean.NODE_OPTIONS;
        const r = spawnSync(process.execPath, ['-e', `fetch('http://127.0.0.1:${freePort}${p}', { headers: ${JSON.stringify(headers)} }).then(async (x) => { const t = await x.text(); console.log(x.status); console.log('TOKEN:' + ((t.match(/const TOKEN = '([^']+)'/) || [])[1] || '')); console.log(t.slice(0, 500)); }).catch((e) => { console.error(String(e)); process.exit(3); })`], { encoding: 'utf8', timeout: 10000, env: clean, maxBuffer: 1 << 24 });
        return r;
      };
      let failure = null;
      try {
        let setupRes = null;
        for (let i = 0; i < 40 && !setupRes; i++) {
          const r = probeFetch('/setup?lang=en');
          if (r.status === 0 && r.stdout.startsWith('200')) setupRes = r;
          else await new Promise((res2) => setTimeout(res2, 250));
        }
        assert.ok(setupRes, `wizard /setup never answered; child out: ${out.slice(0, 400)}`);
        const token = (setupRes.stdout.match(/^TOKEN:(.*)$/m) || [])[1];
        assert.ok(token, 'wizard token not found in /setup page');
        const done = probeFetch('/api/done', { 'x-wizard-token': token });
        assert.strictEqual(done.status, 0, done.stderr);
        assert.ok(done.stdout.startsWith('200'), done.stdout.slice(0, 200));
        const exited = await waitForExit(tracked, 10000);
        assert.ok(!exited.timeout, `wizard did not terminate via /api/done within 10s; out: ${out.slice(0, 400)}`);
        assert.strictEqual(exited.code, 0, `wizard exit code ${exited.code} (signal ${exited.signal}); out: ${out.slice(0, 400)}`);
        assert.ok(out.includes('Done. Closing server'), out.slice(0, 400));
        assertNoBlocked(path.join(tmpRoot, 'f7.jsonl'));
      } catch (e) {
        failure = e;
      }
      // Guaranteed termination on EVERY path (pass or fail). A surviving wizard is an
      // explicit test failure here — never a silently leaked process.
      try {
        await ensureChildDead(tracked);
        assert.ok(tracked.isDead(), `wizard pid ${child.pid} still alive after ensureChildDead`);
        await new Promise((resolve, reject) => {
          const s = http.createServer();
          s.once('error', reject);
          s.listen(freePort, '127.0.0.1', () => s.close(resolve));
        });
        console.log(`  F7 wizard pid ${child.pid} terminated; port ${freePort} released`);
      } catch (e) {
        failure = failure ? new Error(`${failure.message} | cleanup: ${e.message}`) : e;
      }
      if (failure) throw failure;
    });

    await test('L4: lone .opencode copy (no root scripts/) passes L1 + A-probes + F2', () => {
      const lone = path.join(tmpRoot, 'loneproj');
      fs.mkdirSync(lone, { recursive: true });
      fs.cpSync(installRoot, path.join(lone, '.opencode'), { recursive: true });
      assert.ok(!fs.existsSync(path.join(lone, 'scripts')), 'lone copy unexpectedly has root scripts/');
      const loneManifest = JSON.parse(fs.readFileSync(path.join(lone, '.opencode', '.claude-plugin', 'plugin.json'), 'utf8')).version;
      const summary = path.join(tmpRoot, 'lone-summary.json');
      fs.writeFileSync(summary, JSON.stringify({ summary: { passed: 1 } }));
      const env = shimEnv({ roots: [path.join(lone, '.opencode'), lone, tmpRoot], logName: 'l4.jsonl' });
      const r = runNode([path.join(lone, '.opencode', 'skills', 'test-execution', 'scripts', 'write_verdict.js'), '--summary', summary, '--run-dir', 'executions/lone', '--env', 'qc'], { cwd: lone, env });
      assert.strictEqual(r.status, 0, r.stderr);
      const v = JSON.parse(fs.readFileSync(path.join(lone, 'executions', 'lone', 'verdict.json'), 'utf8'));
      assert.strictEqual(v.pluginVersion, loneManifest);
    });

    await test('repository integrity: git status identical before/after the suite', () => {
      assert.strictEqual(gitStatus(), statusBefore);
    });
    await test('determinism: rebuilding opencode from HEAD yields the identical tree hash', () => {
      const hash = (files) => { const h = crypto.createHash('sha256'); for (const [p, f] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) { h.update(p + '\0'); h.update(f.buf); h.update('\0'); } return h.digest('hex'); };
      const again = buildTree({ cwd: REPO, source: 'HEAD', host: 'opencode' });
      assert.strictEqual(hash(again.files), hash(built.files));
      const committed = buildHostCommit({ cwd: REPO, source: 'HEAD', host: 'opencode' });
      assert.strictEqual(committed.ok, true);
    });
  } catch (e) {
    failures.push(`fatal: ${e.message}`);
    console.error(`  FATAL - ${e.stack || e.message}`);
  }

  // Cleanup must NEVER mask results or suppress the summary (the 2026-12-12 hang):
  // kill tracked children first, then bounded-retry temp removal; any cleanup
  // problem is recorded as its own failure AFTER the per-test results exist.
  let cleanupError = null;
  try {
    if (fixtureTrack) await ensureChildDead(fixtureTrack);
  } catch (e) { cleanupError = e; }
  try {
    const r = await cleanupTempDir(tmpRoot, { tmpBase: os.tmpdir() });
    if (!r.ok && !cleanupError) cleanupError = r.error;
  } catch (e) { if (!cleanupError) cleanupError = e; }
  if (cleanupError) {
    failures.push(`cleanup: ${cleanupError.message}`);
    console.error(`  CLEANUP FAILED (results above stand): ${cleanupError.message}`);
  }

  const summary = [`\n${passed} passed, ${failures.length} FAILED, ${blocked.length} BLOCKED (documented)`,
    ...blocked.map((b) => `  BLOCKED ${b}`)].join('\n') + '\n';
  fs.writeSync(1, summary);
  // Explicit exit: guarantees termination even if a handle leaked (failures above
  // already recorded it). writeSync above ensures the summary is flushed first.
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => { try { fs.writeSync(2, `FATAL ${e.stack || e.message}\n`); } catch { /* ignore */ } process.exit(1); });
