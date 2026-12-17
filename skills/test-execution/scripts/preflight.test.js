'use strict';
// Tests for preflight.js — the playwright-cli probe POSTURE (judge by output, not
// exit code alone) and the unchanged external contract (one JSON line, exit 0).
//
// Background (backlog/preflight-probe-false-negative): on Windows + Node v24 a
// working @playwright/cli prints its version and then crashes on its own exit
// path with an upstream libuv assertion (UV_HANDLE_CLOSING). Judging by exit
// code alone reported a healthy tool as broken — gate-closing in CI where no
// human can override. The probe now trusts the version evidence when the crash
// matches that known benign signature, and ONLY then.
//
// Run: node skills/test-execution/scripts/preflight.test.js
// Fixture-level: no live playwright-cli needed (probe command injected via the
// AGENTEX_PWCLI_PROBE_CMD test seam for the end-to-end contract cases).
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, 'preflight.js');
let passed = 0; const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok - ${name}`); }
  catch (e) { failures.push(name); console.error(`  FAIL - ${name}: ${e.message}`); }
}

const { judgePlaywrightCliProbe } = require('./preflight.js');

// The exact upstream signature observed in all three 0.20.0 live gate runs.
const BENIGN_CRASH = 'Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\\win\\async.c, line 76';

// ---- posture fixtures (pure judgment, no spawning) --------------------------

test('version output + the known benign exit-crash → usable, version kept, note present', () => {
  const r = judgePlaywrightCliProbe({ status: 134, stdout: '0.1.18\n', stderr: BENIGN_CRASH });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(r.version, '0.1.18');
  assert.match(r.note, /version confirmed; known benign exit-crash/);
});

test('no plausible version output → still broken with an actionable first-line error (unchanged)', () => {
  const r = judgePlaywrightCliProbe({ status: 1, stdout: '', stderr: 'npm ERR! could not determine executable to run' });
  assert.strictEqual(r.ok, false);
  assert.ok(r.error && r.error.length > 0, 'error message present');
  assert.strictEqual(r.note, undefined);
});

test('the benign crash WITHOUT version output → broken (the crash text is not version evidence)', () => {
  const r = judgePlaywrightCliProbe({ status: 134, stdout: '', stderr: BENIGN_CRASH });
  assert.strictEqual(r.ok, false);
});

test('version output but a DIFFERENT crash → broken (exception keyed to the known signature only)', () => {
  const r = judgePlaywrightCliProbe({ status: 139, stdout: '0.1.18\n', stderr: 'Segmentation fault (core dumped)' });
  assert.strictEqual(r.ok, false);
});

test('healthy zero exit → ok with version and NO note (existing behavior untouched)', () => {
  const r = judgePlaywrightCliProbe({ status: 0, stdout: 'Version 0.1.18\n', stderr: '' });
  assert.deepStrictEqual(r, { ok: true, version: 'Version 0.1.18' });
});

test('spawn-level error → broken (unchanged)', () => {
  const r = judgePlaywrightCliProbe({ error: new Error('spawn ENOENT'), status: null, stdout: '', stderr: '' });
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /ENOENT/);
});

test('the version line is never taken from the assertion text itself', () => {
  // A crash line that happens to contain digits-dot-digits must not be read as a version.
  const r = judgePlaywrightCliProbe({ status: 134, stdout: '', stderr: 'Assertion failed at 1.2.3 — UV_HANDLE_CLOSING' });
  assert.strictEqual(r.ok, false);
});

// ---- end-to-end contract (fixture probe command, no live tool) --------------

function fixture(name, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-preflight-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  return { dir, cmd: `"${process.execPath}" "${file}"` };
}

test('contract: ONE JSON line, exit 0, posture applied end to end (version + benign crash fixture)', () => {
  const fix = fixture('crashy.js', [
    "process.stdout.write('0.1.18\\n');",
    `process.stderr.write(${JSON.stringify(BENIGN_CRASH)});`,
    'process.exitCode = 134;',
  ].join('\n'));
  const r = spawnSync(process.execPath, [SCRIPT], {
    cwd: fix.dir, encoding: 'utf8', timeout: 120000,
    env: { ...process.env, AGENTEX_PWCLI_PROBE_CMD: fix.cmd },
  });
  assert.strictEqual(r.status, 0, `preflight is informational and always exits 0 (got ${r.status}): ${r.stderr}`);
  const lines = r.stdout.trim().split(/\r?\n/);
  assert.strictEqual(lines.length, 1, `stdout was:\n${r.stdout}`);
  const j = JSON.parse(lines[0]);
  assert.strictEqual(j['playwright-cli'].ok, true, JSON.stringify(j['playwright-cli']));
  assert.strictEqual(j['playwright-cli'].version, '0.1.18');
  assert.match(j['playwright-cli'].note, /benign exit-crash/);
  assert.strictEqual(j.node.ok, true);
});

test('contract: broken tool fixture (no version output) → ok:false end to end, exit still 0', () => {
  const fix = fixture('broken.js', [
    "process.stderr.write('npm ERR! could not determine executable to run\\n');",
    'process.exitCode = 1;',
  ].join('\n'));
  const r = spawnSync(process.execPath, [SCRIPT], {
    cwd: fix.dir, encoding: 'utf8', timeout: 120000,
    env: { ...process.env, AGENTEX_PWCLI_PROBE_CMD: fix.cmd },
  });
  assert.strictEqual(r.status, 0);
  const j = JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
  assert.strictEqual(j['playwright-cli'].ok, false);
  assert.ok(j['playwright-cli'].error);
});

// ---- structural pin (0.20.1 doctrine) ----------------------------------------

test('--needs without browser: the playwright probes never run (reported skipped); default still probes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-needs-'));
  const marker = path.join(dir, 'probed');
  const stub = path.join(dir, 'pwcli.js');
  fs.writeFileSync(stub, `require('fs').writeFileSync(${JSON.stringify(marker)}, 'x'); process.stdout.write('0.1.18\\n');`);
  const env = { ...process.env, AGENTEX_PWCLI_PROBE_CMD: `"${process.execPath}" "${stub}"` };
  // cwd pinned to the temp dir: the probe searches upward for a local bin, and
  // this seam fixture must never discover a real CLI in an ancestor directory.
  let r = spawnSync(process.execPath, [SCRIPT, '--needs', 'api,db'], { cwd: dir, encoding: 'utf8', env });
  let j = JSON.parse(r.stdout.trim());
  assert.strictEqual(r.status, 0);
  assert.strictEqual(j['playwright-cli'].ok, null);
  assert.strictEqual(j.playwright.ok, null);
  assert.ok(!fs.existsSync(marker), 'the playwright-cli probe must not run');
  r = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8', env });
  j = JSON.parse(r.stdout.trim());
  assert.strictEqual(j['playwright-cli'].ok, true);
  assert.ok(fs.existsSync(marker));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('playwright-missing error names the saved-login resume, not a /optimize-login command', () => {
  const { PLAYWRIGHT_MISSING_ERROR: msg } = require('./preflight.js');
  assert.strictEqual(typeof msg, 'string', 'preflight.js must export PLAYWRIGHT_MISSING_ERROR');
  assert.ok(!/\/optimize-login/.test(msg), `no such command exists: ${msg}`);
  assert.match(msg, /login\.mode/);
  assert.match(msg, /session/);
  assert.match(msg, /optimize-login skill/);
  assert.match(msg, /npm i -D playwright && npx playwright install chromium/);
});

test('structural pin: preflight.js contains no process.exit(', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  assert.ok(!src.includes('process.exit('), 'preflight.js must not force-exit');
});

// ---- shared browser check (moved from ci_preflight.js) -----------------------

test('checkBrowser: a chromium-* entry under PLAYWRIGHT_BROWSERS_PATH passes; dir and found reported', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-browsers-'));
  fs.mkdirSync(path.join(dir, 'chromium-1191'));
  const prev = process.env.PLAYWRIGHT_BROWSERS_PATH;
  process.env.PLAYWRIGHT_BROWSERS_PATH = dir;
  try {
    const { checkBrowser, checkChromium, defaultBrowsersDir } = require('./preflight.js');
    assert.strictEqual(defaultBrowsersDir(), dir, 'PLAYWRIGHT_BROWSERS_PATH wins');
    const b = checkBrowser();
    assert.strictEqual(b.ok, true, JSON.stringify(b));
    assert.strictEqual(b.dir, dir);
    assert.deepStrictEqual(b.found, ['chromium-1191']);
    const c = checkChromium(b);
    assert.strictEqual(c.ok, true, JSON.stringify(c));
    assert.deepStrictEqual(c.found, ['chromium-1191']);
  } finally {
    if (prev === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH; else process.env.PLAYWRIGHT_BROWSERS_PATH = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('checkBrowser: empty cache fails with dir + install hint (CI shape); chromium narrows out firefox-only', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-nobrowsers-'));
  const prev = process.env.PLAYWRIGHT_BROWSERS_PATH;
  process.env.PLAYWRIGHT_BROWSERS_PATH = dir;
  try {
    const { checkBrowser, checkChromium } = require('./preflight.js');
    const empty = checkBrowser();
    assert.strictEqual(empty.ok, false, JSON.stringify(empty));
    assert.strictEqual(empty.dir, dir);
    assert.deepStrictEqual(empty.found, []);
    assert.match(empty.error, /no Playwright browser found/);
    assert.match(empty.error, /install-browser chromium/);
    assert.strictEqual(checkChromium(empty).ok, false);
    // Firefox-only passes the shared browser gate (unchanged CI semantics) but is
    // NOT Chromium readiness.
    fs.mkdirSync(path.join(dir, 'firefox-1500'));
    const ff = checkBrowser();
    assert.strictEqual(ff.ok, true, JSON.stringify(ff));
    const c = checkChromium(ff);
    assert.strictEqual(c.ok, false, JSON.stringify(c));
    assert.deepStrictEqual(c.found, []);
    assert.match(c.error, /no Chromium browser found/);
  } finally {
    if (prev === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH; else process.env.PLAYWRIGHT_BROWSERS_PATH = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('inventory: browser + chromium keys present and gated by --needs browser', () => {
  const withChromium = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-inv-'));
  fs.mkdirSync(path.join(withChromium, 'chromium-1191'));
  const env = { ...process.env, AGENTEX_PWCLI_PROBE_CMD: 'echo 0.1.18', PLAYWRIGHT_BROWSERS_PATH: withChromium };
  // cwd pinned to disposable temp dirs: seam spawns must not inherit a local
  // node_modules/.bin from an ancestor of the repo checkout.
  let r = spawnSync(process.execPath, [SCRIPT], { cwd: withChromium, encoding: 'utf8', env });
  let j = JSON.parse(r.stdout.trim());
  assert.strictEqual(r.status, 0);
  assert.strictEqual(j.browser.ok, true, JSON.stringify(j.browser));
  assert.strictEqual(j.chromium.ok, true, JSON.stringify(j.chromium));
  assert.strictEqual(j.chromium.dir, withChromium);
  // --needs without browser: both reported skipped, never probed as present/missing.
  r = spawnSync(process.execPath, [SCRIPT, '--needs', 'api,db'], { cwd: withChromium, encoding: 'utf8', env });
  j = JSON.parse(r.stdout.trim());
  assert.strictEqual(j.browser.ok, null, JSON.stringify(j.browser));
  assert.strictEqual(j.chromium.ok, null, JSON.stringify(j.chromium));
  assert.ok(j.chromium.skipped);
  // Empty cache: chromium fails the inventory (the missing case /init-test acts on).
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-inv-empty-'));
  r = spawnSync(process.execPath, [SCRIPT], { cwd: empty, encoding: 'utf8', env: { ...env, PLAYWRIGHT_BROWSERS_PATH: empty } });
  j = JSON.parse(r.stdout.trim());
  assert.strictEqual(j.browser.ok, false);
  assert.strictEqual(j.chromium.ok, false);
  fs.rmSync(withChromium, { recursive: true, force: true });
  fs.rmSync(empty, { recursive: true, force: true });
});

test('node: the found and required versions are reported; below the minimum is the failure shape {ok:false, error, version, required}', () => {
  const { judgeNode, MIN_NODE_MAJOR } = require('./preflight.js');
  assert.strictEqual(MIN_NODE_MAJOR, 20);
  const bad = judgeNode('v18.19.0');
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.version, 'v18.19.0');
  assert.strictEqual(bad.required, '>=20');
  assert.match(bad.error, /v18\.19\.0/);
  assert.match(bad.error, /20/);
  const good = judgeNode('v20.0.0');
  assert.deepStrictEqual(good, { ok: true, version: 'v20.0.0', required: '>=20' });
  const r = spawnSync(process.execPath, [SCRIPT], { cwd: os.tmpdir(), encoding: 'utf8', env: { ...process.env, AGENTEX_PWCLI_PROBE_CMD: 'echo 0.1.18' } });
  assert.strictEqual(JSON.parse(r.stdout.trim()).node.required, '>=20');
});

// ---- manager-aware CLI probe (F2) + platform cache dirs (F9) ------------------

// A temp project whose node_modules/.bin holds a playwright-cli stub — the layout
// npm, pnpm, Yarn Classic, and Bun all produce locally.
function localCliProject({ crashy = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-localcli-'));
  const binDir = path.join(dir, 'node_modules', '.bin');
  fs.mkdirSync(binDir, { recursive: true });
  const body = crashy
    ? "process.stdout.write('0.1.18\\n'); process.stderr.write('Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)'); process.exitCode = 134;"
    : "if (process.argv[2] === '--version') { console.log('0.1.18'); } else { console.error('stub playwright-cli: unexpected args'); process.exit(1); }";
  fs.writeFileSync(path.join(binDir, 'playwright-cli-stub.js'), body);
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(binDir, 'playwright-cli.cmd'), `@echo off\r\n"${process.execPath}" "%~dp0playwright-cli-stub.js" %*\r\n`);
  } else {
    const shim = path.join(binDir, 'playwright-cli');
    fs.writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/playwright-cli-stub.js" "$@"\n`);
    fs.chmodSync(shim, 0o755);
  }
  return dir;
}

test('manager-aware probe: a locally installed CLI verifies for npm, pnpm, yarn, and bun alike (no npx involved)', () => {
  const { probePlaywrightCli } = require('./preflight.js');
  const proj = localCliProject();
  try {
    for (const manager of ['npm', 'pnpm', 'yarn', 'bun']) {
      const r = probePlaywrightCli(manager, proj);
      assert.strictEqual(r.ok, true, `${manager}: ${JSON.stringify(r)}`);
      assert.match(r.version, /0\.1\.18/, manager);
    }
    // No hint (CI/execute-test callers): local bin is probed first, seam untouched.
    assert.strictEqual(probePlaywrightCli(undefined, proj).ok, true);
    // Upward search: a subdirectory of the project finds the same local bin.
    const sub = path.join(proj, 'a', 'b');
    fs.mkdirSync(sub, { recursive: true });
    assert.strictEqual(probePlaywrightCli('pnpm', sub).ok, true, 'upward search from a subdirectory');
  } finally { fs.rmSync(proj, { recursive: true, force: true }); }
});

test('manager-aware probe: the benign exit-crash posture applies to the local bin too', () => {
  const { probePlaywrightCli } = require('./preflight.js');
  const proj = localCliProject({ crashy: true });
  try {
    const r = probePlaywrightCli('bun', proj);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.match(r.note, /benign exit-crash/);
  } finally { fs.rmSync(proj, { recursive: true, force: true }); }
});

test('manager-aware probe: no local CLI -> missing for npm/pnpm/bun without any fetch; unsupported manager named', () => {
  const { probePlaywrightCli } = require('./preflight.js');
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-nolocal-'));
  try {
    for (const manager of ['npm', 'pnpm', 'bun']) {
      const r = probePlaywrightCli(manager, proj);
      assert.strictEqual(r.ok, false, `${manager}: ${JSON.stringify(r)}`);
      assert.match(r.error, /not installed in this project/, manager);
      assert.match(r.error, /node_modules\/\.bin|node_modules[/\\]\.bin/, manager);
    }
    const unsupported = probePlaywrightCli('deno', proj);
    assert.strictEqual(unsupported.ok, false);
    assert.match(unsupported.error, /unsupported package manager "deno"/);
    assert.match(unsupported.error, /npm, pnpm, yarn, bun/);
  } finally { fs.rmSync(proj, { recursive: true, force: true }); }
});

// A stub `yarn` executable (first on PATH) with scripted --version/exec behavior
// and a call log — the yarn-probe tests must never depend on the host yarn.
function stubYarn({ versionOut = '1.22.22', versionExit = 0, execOut = '0.1.26', execExit = 0, execStderr = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-stubyarn-'));
  const record = path.join(dir, 'calls.log');
  fs.writeFileSync(record, '');
  fs.writeFileSync(path.join(dir, 'yarn-stub.js'), [
    "const fs = require('fs');",
    'const a = process.argv.slice(2);',
    `fs.appendFileSync(${JSON.stringify(record)}, a.join(' ') + '\\n');`,
    `if (a[0] === '--version') { (${versionExit} ? console.error : console.log)(${JSON.stringify(versionOut)}); process.exit(${versionExit}); }`,
    `if (a[0] === 'exec') { (${execStderr ? 'console.error' : 'console.log'})(${JSON.stringify(execOut)}); process.exit(${execExit}); }`,
    "console.error('stub yarn: unexpected args ' + a.join(' ')); process.exit(1);",
    '',
  ].join('\n'));
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(dir, 'yarn.cmd'), `@echo off\r\n"${process.execPath}" "%~dp0yarn-stub.js" %*\r\n`);
  } else {
    const shim = path.join(dir, 'yarn');
    fs.writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/yarn-stub.js" "$@"\n`);
    fs.chmodSync(shim, 0o755);
  }
  return { dir, record, calls: () => fs.readFileSync(record, 'utf8') };
}
function withStubYarn(stub, fn) {
  const prev = process.env.PATH;
  process.env.PATH = stub.dir + path.delimiter + (prev || '');
  try { return fn(); } finally { if (prev === undefined) delete process.env.PATH; else process.env.PATH = prev; }
}

test('manager-aware probe: Yarn Classic 1.x with no local CLI reports missing and never runs yarn exec (its own version is not a CLI version)', () => {
  const { probePlaywrightCli } = require('./preflight.js');
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-yarnclassic-'));
  const stub = stubYarn({ versionOut: '1.22.22', execOut: '1.22.22', execExit: 0 });
  try {
    const r = withStubYarn(stub, () => probePlaywrightCli('yarn', proj));
    assert.strictEqual(r.ok, false, JSON.stringify(r));
    assert.notStrictEqual(r.version, '1.22.22', 'Yarn Classic\'s own version must never be accepted as the CLI version');
    assert.match(r.error, /Yarn Classic 1\.x/);
    assert.match(r.error, /not installed in this project/);
    assert.ok(!/^exec /m.test(stub.calls()), `Classic must not reach yarn exec; calls were:\n${stub.calls()}`);
  } finally {
    fs.rmSync(proj, { recursive: true, force: true });
    fs.rmSync(stub.dir, { recursive: true, force: true });
  }
});

test('manager-aware probe: Yarn Berry verifies a PnP CLI via yarn exec; missing and version-echoing execs report missing', () => {
  const { probePlaywrightCli } = require('./preflight.js');
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-yarnberry-'));
  try {
    const okStub = stubYarn({ versionOut: '4.1.1', execOut: '0.1.26', execExit: 0 });
    try {
      const r = withStubYarn(okStub, () => probePlaywrightCli('yarn', proj));
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(r.version, '0.1.26');
      assert.ok(/^exec playwright-cli --version$/m.test(okStub.calls()), 'Berry reaches yarn exec');
    } finally { fs.rmSync(okStub.dir, { recursive: true, force: true }); }

    const missingStub = stubYarn({ versionOut: '4.1.1', execOut: 'playwright-cli: command not found', execExit: 1, execStderr: true });
    try {
      const r = withStubYarn(missingStub, () => probePlaywrightCli('yarn', proj));
      assert.strictEqual(r.ok, false, JSON.stringify(r));
    } finally { fs.rmSync(missingStub.dir, { recursive: true, force: true }); }

    // An exec that merely echoes Yarn's own version is not a CLI version.
    const echoStub = stubYarn({ versionOut: '4.1.1', execOut: '4.1.1', execExit: 0 });
    try {
      const r = withStubYarn(echoStub, () => probePlaywrightCli('yarn', proj));
      assert.strictEqual(r.ok, false, JSON.stringify(r));
      assert.match(r.error, /did not return a Playwright CLI version/);
    } finally { fs.rmSync(echoStub.dir, { recursive: true, force: true }); }
  } finally { fs.rmSync(proj, { recursive: true, force: true }); }
});

test('manager-aware probe: undeterminable Yarn version fails safely with a diagnostic and never reaches yarn exec', () => {
  const { probePlaywrightCli } = require('./preflight.js');
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-yarnunknown-'));
  const stub = stubYarn({ versionOut: 'yarn: command failed', versionExit: 1, execOut: '0.1.26', execExit: 0 });
  try {
    const r = withStubYarn(stub, () => probePlaywrightCli('yarn', proj));
    assert.strictEqual(r.ok, false, JSON.stringify(r));
    assert.match(r.error, /could not determine Yarn version/);
    assert.ok(!/^exec /m.test(stub.calls()), `no exec attempt on an undeterminable version; calls were:\n${stub.calls()}`);
  } finally {
    fs.rmSync(proj, { recursive: true, force: true });
    fs.rmSync(stub.dir, { recursive: true, force: true });
  }
});

test('end to end (--manager): inventory verifies the local CLI for pnpm/bun, reports unsupported managers by name; no hint keeps the seam', () => {
  const proj = localCliProject();
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-pf-mgr-cache-'));
  const baseEnv = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: cache };
  delete baseEnv.AGENTEX_PWCLI_PROBE_CMD;
  try {
    let r = spawnSync(process.execPath, [SCRIPT, '--needs', 'browser', '--manager', 'pnpm'], { cwd: proj, encoding: 'utf8', timeout: 120000, env: baseEnv });
    let j = JSON.parse(r.stdout.trim());
    assert.strictEqual(r.status, 0);
    assert.strictEqual(j['playwright-cli'].ok, true, JSON.stringify(j['playwright-cli']));
    assert.strictEqual(j.chromium.ok, false, 'empty cache still reports Chromium missing');
    r = spawnSync(process.execPath, [SCRIPT, '--needs', 'browser', '--manager', 'bun'], { cwd: proj, encoding: 'utf8', timeout: 120000, env: baseEnv });
    assert.strictEqual(JSON.parse(r.stdout.trim())['playwright-cli'].ok, true);
    r = spawnSync(process.execPath, [SCRIPT, '--needs', 'browser', '--manager', 'deno'], { cwd: proj, encoding: 'utf8', timeout: 120000, env: baseEnv });
    j = JSON.parse(r.stdout.trim());
    assert.strictEqual(j['playwright-cli'].ok, false);
    assert.match(j['playwright-cli'].error, /unsupported package manager "deno"/);
  } finally {
    fs.rmSync(proj, { recursive: true, force: true });
    fs.rmSync(cache, { recursive: true, force: true });
  }
});

test('defaultBrowsersDir: PLAYWRIGHT_BROWSERS_PATH wins on every platform; win32/darwin/linux defaults resolve as before', () => {
  const { defaultBrowsersDir } = require('./preflight.js');
  for (const platform of ['win32', 'darwin', 'linux']) {
    assert.strictEqual(
      defaultBrowsersDir({ env: { PLAYWRIGHT_BROWSERS_PATH: '/elsewhere/ms-playwright' }, platform, home: '/home/x' }),
      '/elsewhere/ms-playwright', platform);
  }
  const winHome = path.join('C:', 'Users', 'x');
  assert.strictEqual(
    defaultBrowsersDir({ env: {}, platform: 'win32', home: winHome }),
    path.join(winHome, 'AppData', 'Local', 'ms-playwright'));
  assert.strictEqual(
    defaultBrowsersDir({ env: { LOCALAPPDATA: path.join('D:', 'Local') }, platform: 'win32', home: winHome }),
    path.join('D:', 'Local', 'ms-playwright'));
  assert.strictEqual(
    defaultBrowsersDir({ env: {}, platform: 'darwin', home: '/Users/x' }),
    path.join('/Users/x', 'Library', 'Caches', 'ms-playwright'));
  assert.strictEqual(
    defaultBrowsersDir({ env: {}, platform: 'linux', home: '/home/x' }),
    path.join('/home/x', '.cache', 'ms-playwright'));
});

console.log(failures.length ? `\n${failures.length} FAILED, ${passed} passed` : `\n${passed} passed`);
process.exitCode = failures.length ? 1 : 0;
