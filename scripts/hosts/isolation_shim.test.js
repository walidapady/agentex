'use strict';
// Focused regression tests for isolation_shim.js spawn policy (F3/F8 repairs):
//  - shell-command form `"node.exe" "allowed.js" …` authorized narrowly (F3)
//  - same form with shell metacharacters outside quotes BLOCKED
//  - unauthorized binaries / `node -e` BLOCKED
//  - `git -C <dir> -c <k=v> <read-cmd>` authorized, git write commands BLOCKED (F8)
// Probes are sacrificial harness-owned children in temp; the shim guards only the
// probe processes. Nothing here loads generated code.
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { cleanupTempDir } = require('./child_lifecycle.js');

const SHIM = path.join(__dirname, 'isolation_shim.js');
let passed = 0; const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ok - ${name}`); }
  catch (e) { failures.push(`${name}: ${e.message}`); console.error(`  FAIL - ${name}: ${e.message}`); }
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-shim-test-'));
  const script = path.join(tmp, 'allowed.js');
  fs.writeFileSync(script, "console.log('SCRIPT_RAN');");
  const repo = path.join(tmp, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't');
  fs.writeFileSync(path.join(repo, 'f.txt'), 'x\n');
  git('add', '-A'); git('commit', '-qm', 'init');

  let n = 0;
  function probe(code, rules) {
    n++;
    const env = {
      PATH: process.env.PATH, HOME: tmp, USERPROFILE: tmp, TMPDIR: tmp, TEMP: tmp,
      ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}),
      NODE_OPTIONS: `--require ${SHIM}`,
      AGENTEX_SHIM_LOG: path.join(tmp, `log${n}.jsonl`),
      AGENTEX_SHIM_ROOTS: JSON.stringify([tmp]),
      AGENTEX_SHIM_LOOPBACK_PORT: '0',
      AGENTEX_SHIM_SPAWN: JSON.stringify(rules),
    };
    return spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', env, timeout: 15000 });
  }
  const wrap = (attempt) => `try { const { spawnSync } = require('node:child_process'); const r = ${attempt}; console.log('STATUS:' + r.status); console.log('OUT:' + (r.stdout || '')); } catch (e) { console.log('BLOCKED:' + e.message); }`;

  try {
    await test('direct node-install spawn of an in-roots script is allowed', () => {
      const r = probe(wrap(`spawnSync(process.execPath, [${JSON.stringify(script)}], { encoding: 'utf8' })`), ['node-install']);
      assert.strictEqual(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('SCRIPT_RAN'), r.stdout);
    });

    await test('shell-command form (quoted node.exe + quoted script) is allowed — F3 regression', () => {
      const r = probe(wrap(`spawnSync(${JSON.stringify(`"${process.execPath}" "${script}" --flag "x"`)}, { encoding: 'utf8', shell: true })`), ['node-install']);
      assert.strictEqual(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('SCRIPT_RAN'), r.stdout);
    });

    await test('shell-command form with metacharacters outside quotes is BLOCKED', () => {
      const r = probe(wrap(`spawnSync(${JSON.stringify(`"${process.execPath}" "${script}" ; echo PWNED`)}, { encoding: 'utf8', shell: true })`), ['node-install']);
      assert.ok(r.stdout.includes('BLOCKED:'), r.stdout);
      assert.ok(!/OUT:[^\n]*PWNED/.test(r.stdout), r.stdout); // echo never ran (the BLOCKED line merely quotes the command)
    });

    await test('unauthorized binary and node -e remain BLOCKED', () => {
      const a = probe(wrap(`spawnSync('echo', ['hi'], { encoding: 'utf8' })`), ['node-install']);
      assert.ok(a.stdout.includes('BLOCKED:'), a.stdout);
      const b = probe(wrap(`spawnSync(process.execPath, ['-e', 'console.log(1)'], { encoding: 'utf8' })`), ['node-install']);
      assert.ok(b.stdout.includes('BLOCKED:'), b.stdout);
    });

    await test('git -C <repo> read commands are allowed — F8 regression', () => {
      const r = probe(wrap(`spawnSync('git', ['-C', ${JSON.stringify(repo)}, '-c', 'core.quotepath=off', 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' })`), ['git-read']);
      assert.strictEqual(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('true'), r.stdout);
    });

    await test('git write commands remain BLOCKED even with -C prefix', () => {
      const r = probe(wrap(`spawnSync('git', ['-C', ${JSON.stringify(repo)}, 'commit', '-m', 'x'], { encoding: 'utf8' })`), ['git-read']);
      assert.ok(r.stdout.includes('BLOCKED:'), r.stdout);
    });

    await test('no spawn is allowed with an empty rule set', () => {
      const r = probe(wrap(`spawnSync(process.execPath, [${JSON.stringify(script)}], { encoding: 'utf8' })`), []);
      assert.ok(r.stdout.includes('BLOCKED:'), r.stdout);
    });
  } finally {
    await cleanupTempDir(tmp, { tmpBase: os.tmpdir() });
  }
  console.log(`\n${passed} passed, ${failures.length} FAILED`);
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
