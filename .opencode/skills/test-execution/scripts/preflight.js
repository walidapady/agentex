// AgenTeX preflight — checks every tool a run might need, in one call.
//
// Usage: node preflight.js [--needs browser,api,db] [--manager npm|pnpm|yarn|bun]
// (--manager is the interactive /init-test setup flow's detected-manager hint: the
// playwright-cli probe then verifies the locally installed CLI only — see below.)
// Prints ONE JSON line: {"playwright-cli": {...}, "playwright": {...}, "browser": {...},
// "chromium": {...}, "curl": {...}, "sqlcmd": {...}, "az": {...}, "node": {...}} —
// informational, always exits 0. `browser` is the filesystem presence check shared
// with ci_preflight.js (any Playwright browser); `chromium` narrows it to Chromium
// specifically, which the interactive /init-test setup flow gates on.
// The agent decides what's required for the run at hand (sqlcmd only matters for db: steps, etc.)
//
// Probe posture (backlog/preflight-probe-false-negative): the playwright-cli probe
// judges by OUTPUT, not exit code alone. On Windows + Node v24 a working
// @playwright/cli prints its version and then dies on its own exit path with an
// upstream libuv assertion (UV_HANDLE_CLOSING) — a benign exit-crash, not a broken
// tool. When the version output is present AND the crash matches that known
// signature, the tool is reported usable with a note; any other failure keeps
// reporting broken exactly as before. The exception is scoped to the
// playwright-cli probe only, keyed to the known signature.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function probe(cmd, args) {
  try {
    // single command string: avoids DEP0190 (shell:true with an args array) on Windows
    const r = spawnSync([cmd, ...args].join(' '), { encoding: 'utf8', timeout: 60000, shell: true });
    if (r.error || r.status !== 0) return { ok: false, error: (r.error && r.error.message) || (r.stderr || '').trim().split('\n')[0] || `exit ${r.status}` };
    const first = ((r.stdout || '') + (r.stderr || '')).trim().split('\n').find(l => l.trim()) || '';
    return { ok: true, version: first.trim().slice(0, 120) };
  } catch (e) { return { ok: false, error: e.message }; }
}

// The known benign exit-crash signature: upstream libuv assertion on the CLI's own
// exit path (observed on Windows + Node v24; the tool has already done its work).
const BENIGN_EXIT_CRASH = /UV_HANDLE_CLOSING/;
// A plausible version line: semver-ish digits, taken from a line that is NOT part
// of the crash/assertion text itself.
const VERSION_LINE = /\d+\.\d+\.\d+/;
const CRASH_TEXT = /Assertion failed|UV_HANDLE_CLOSING/;

// Pure judgment over a spawnSync-shaped result ({error, status, stdout, stderr}).
// Exported for fixture-level tests — no live tool needed.
function judgePlaywrightCliProbe(r) {
  if (r.error) return { ok: false, error: r.error.message };
  const stdout = r.stdout || '';
  const stderr = r.stderr || '';
  if (r.status === 0) {
    const first = (stdout + stderr).trim().split('\n').find(l => l.trim()) || '';
    return { ok: true, version: first.trim().slice(0, 120) };
  }
  // Non-zero exit: trust the evidence the probe already has. A plausible version
  // line (outside the crash text) + the known benign signature = a usable tool.
  const versionLine = (stdout + '\n' + stderr).split('\n')
    .find(l => VERSION_LINE.test(l) && !CRASH_TEXT.test(l));
  if (versionLine && BENIGN_EXIT_CRASH.test(stdout + stderr)) {
    return {
      ok: true,
      version: versionLine.trim().slice(0, 120),
      note: 'version confirmed; known benign exit-crash on this stack',
    };
  }
  return { ok: false, error: stderr.trim().split('\n')[0] || `exit ${r.status}` };
}

// The playwright-cli probe. AGENTEX_PWCLI_PROBE_CMD is a fixture-only test seam
// (replaces the probed command so tests never need a live install).
//
// Resolution order:
//   1. A locally installed CLI (`node_modules/.bin/playwright-cli`, searched upward
//      from cwd like probePlaywrightPackage) — every package manager links it there,
//      so verification needs no npm/npx and can never download anything. This is
//      also how a caller that passes NO manager (CI preflight, execute-test) keeps
//      working: `npx playwright-cli` resolves that same local bin first.
//   2. With an explicit supported manager hint (the interactive /init-test setup
//      flow passes the detected one): a Yarn Berry Plug'n'Play install has no
//      node_modules/.bin, so fall back to `yarn exec` — Berry only, gated on a
//      `yarn --version` major check. Yarn Classic (1.x) has no `yarn exec` and can
//      only print its own version there, which must never be mistaken for a CLI
//      version, so Classic with no local bin is simply reported missing. Anything
//      else that is not installed locally is reported missing — never fetched,
//      never probed through a different manager, never guessed.
//   3. With no hint and no local bin: the legacy `npx playwright-cli --version`
//      probe, unchanged. The AGENTEX_PWCLI_PROBE_CMD seam is consulted only in this
//      branch — after the local search — so seam-driven fixture spawns must run
//      from a cwd with no local bin at or above it (preflight.test.js pins its
//      seam spawns to disposable temp dirs for exactly this reason).
const SUPPORTED_PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'];

// Upward search is intentional workspace/monorepo support (do not bound it at
// cwd): the search begins at the supplied project cwd, walks parent directories
// looking for hoisted dependencies, and the first matching local binary wins.
// A workspace-root install therefore verifies from any subpackage, mirroring
// probePlaywrightPackage's resolution below.
function findLocalPlaywrightCli(cwd = process.cwd()) {
  const names = process.platform === 'win32'
    ? ['playwright-cli.cmd', 'playwright-cli.ps1', 'playwright-cli']
    : ['playwright-cli', 'playwright-cli.cmd'];
  for (let d = path.resolve(cwd); ; d = path.dirname(d)) {
    const binDir = path.join(d, 'node_modules', '.bin');
    for (const name of names) {
      const candidate = path.join(binDir, name);
      if (fs.existsSync(candidate)) return candidate;
    }
    if (path.dirname(d) === d) break;
  }
  return null;
}

function probePlaywrightCliBin(binPath) {
  try {
    const r = spawnSync(`"${binPath}" --version`, { encoding: 'utf8', timeout: 60000, shell: true });
    return judgePlaywrightCliProbe(r);
  } catch (e) { return { ok: false, error: e.message }; }
}

// The installed Yarn's own version, from `yarn --version`: {version, major} for
// the first semver-looking token in its output, or null when the command fails
// or nothing recognizable comes back (callers must then fail safe, not guess).
function probeYarnVersion() {
  try {
    const r = spawnSync('yarn --version', { encoding: 'utf8', timeout: 60000, shell: true });
    if (r.error || r.status !== 0) return null;
    const m = String((r.stdout || '') + '\n' + (r.stderr || '')).match(/\d+\.\d+\.\d+/);
    if (!m) return null;
    return { version: m[0], major: parseInt(m[0], 10) };
  } catch { return null; }
}

function probePlaywrightCli(manager, cwd = process.cwd()) {
  const hint = manager === undefined || manager === null || String(manager) === '' ? null : String(manager).toLowerCase();
  if (hint !== null && !SUPPORTED_PACKAGE_MANAGERS.includes(hint)) {
    return { ok: false, error: `unsupported package manager "${manager}" — supported: ${SUPPORTED_PACKAGE_MANAGERS.join(', ')}` };
  }
  const local = findLocalPlaywrightCli(cwd);
  if (local) return probePlaywrightCliBin(local);
  if (hint === 'yarn') {
    // Yarn Berry Plug'n'Play: no node_modules/.bin to probe directly. The exec
    // fallback is Berry-only and gated on the reported major version:
    // `yarn exec` on Yarn Classic does not run the CLI at all (it can answer with
    // Yarn's own version), so Classic must never reach it.
    const yarnVersion = probeYarnVersion();
    if (!yarnVersion) {
      return { ok: false, error: 'could not determine Yarn version — yarn --version failed or was unparsable; cannot verify @playwright/cli without guessing between Yarn Classic and Berry' };
    }
    if (yarnVersion.major === 1) {
      return { ok: false, error: 'not installed in this project — no local node_modules/.bin/playwright-cli (Yarn Classic 1.x has no Plug\'n\'Play exec fallback; install @playwright/cli with the detected package manager)' };
    }
    try {
      const r = spawnSync('yarn exec playwright-cli --version', { encoding: 'utf8', timeout: 60000, shell: true });
      const judged = judgePlaywrightCliProbe(r);
      // Defensive: an exec that answers with Yarn's own version is not a CLI version.
      if (judged.ok && judged.version === yarnVersion.version) {
        return { ok: false, error: 'yarn exec did not return a Playwright CLI version (it reported the Yarn version instead)' };
      }
      return judged;
    } catch (e) { return { ok: false, error: e.message }; }
  }
  if (hint !== null) {
    return { ok: false, error: 'not installed in this project — no local node_modules/.bin/playwright-cli (install @playwright/cli with the detected package manager)' };
  }
  const cmd = process.env.AGENTEX_PWCLI_PROBE_CMD || 'npx playwright-cli --version';
  try {
    const r = spawnSync(cmd, { encoding: 'utf8', timeout: 60000, shell: true });
    return judgePlaywrightCliProbe(r);
  } catch (e) { return { ok: false, error: e.message }; }
}

// The playwright PACKAGE, resolved the way session.js resolves it — from the project, not
// from the plugin. Separate from playwright-cli above: a run's saved login (login.mode "session")
// goes through playwright-cli (login_state.js), so it does not need this one; only the
// optimize-login skill's standalone session.js check does, and finding out at preflight beats
// finding out when that check fails.
const PLAYWRIGHT_MISSING_ERROR = 'not installed in this project — npm i -D playwright && npx playwright install chromium (needed only for the standalone session check of the optimize-login skill, login.mode "session"; a test run and its saved login do not need it, and a normal run is not blocked)';

function probePlaywrightPackage(cwd = process.cwd()) {
  const paths = [];
  for (let d = path.resolve(cwd); ; d = path.dirname(d)) { paths.push(d); if (path.dirname(d) === d) break; }
  for (const name of ['playwright', 'playwright-core']) {
    for (const resolve of [() => require.resolve(name + '/package.json'),
                           () => require.resolve(name + '/package.json', { paths })]) {
      try {
        const pkg = JSON.parse(fs.readFileSync(resolve(), 'utf8'));
        return { ok: true, version: `${pkg.name}@${pkg.version}` };
      } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') return { ok: false, error: e.message }; }
    }
  }
  return { ok: false, error: PLAYWRIGHT_MISSING_ERROR };
}

// The Playwright browsers cache dir: PLAYWRIGHT_BROWSERS_PATH when set, else the
// platform default. Shared with ci_preflight.js, which gates on checkBrowser().
function defaultBrowsersDir(opts = {}) {
  const env = opts.env ?? process.env;
  if (env.PLAYWRIGHT_BROWSERS_PATH) return env.PLAYWRIGHT_BROWSERS_PATH;
  const platform = opts.platform ?? process.platform;
  const home = opts.home ?? os.homedir();
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'ms-playwright');
  if (platform === 'darwin') return path.join(home, 'Library', 'Caches', 'ms-playwright');
  return path.join(home, '.cache', 'ms-playwright');
}

// Deterministic filesystem presence check (no exit codes): any Playwright browser
// binary under the browsers dir. This is the check ci_preflight.js gates on.
function checkBrowser() {
  const dir = defaultBrowsersDir();
  let found = [];
  try { found = fs.readdirSync(dir).filter((e) => /^(chromium|firefox|webkit)/.test(e)); } catch { /* missing dir */ }
  if (found.length) return { ok: true, dir, found };
  return { ok: false, dir, found, error: `no Playwright browser found under ${dir} — run: npx playwright-cli install-browser chromium` };
}

// Chromium-specific narrowing of checkBrowser(): a Firefox/WebKit-only cache passes
// the CI gate above but is not the Chromium binary-browser steps run.
function checkChromium(browserCheck = checkBrowser()) {
  const found = (browserCheck.found || []).filter((e) => /^chromium/.test(e));
  if (found.length) return { ok: true, dir: browserCheck.dir, found };
  return { ok: false, dir: browserCheck.dir, found, error: `no Chromium browser found under ${browserCheck.dir} — run: npx playwright-cli install-browser chromium` };
}

module.exports = { PLAYWRIGHT_MISSING_ERROR, probe, judgePlaywrightCliProbe, probePlaywrightCli, probePlaywrightPackage, defaultBrowsersDir, checkBrowser, checkChromium, findLocalPlaywrightCli, SUPPORTED_PACKAGE_MANAGERS };

// --needs <list> (from spec_drivers.js): without browser, the playwright probes are skipped
// (the CLI probe can take up to 60s). Default: every probe, as before.
// The Node floor: Node 20+, the version the shipped CI templates (skills/test-execution/
// templates/ci/*) and docs/ci-quality-gate.md declare (the repo has no package.json engines).
const MIN_NODE_MAJOR = 20;
function judgeNode(version) {
  const major = parseInt(String(version).replace(/^v/, ''), 10);
  const required = `>=${MIN_NODE_MAJOR}`;
  if (!(major >= MIN_NODE_MAJOR)) return { ok: false, error: `Node ${version} found, ${required} required — upgrade Node`, version, required };
  return { ok: true, version, required };
}

function inventory(needs, options = {}) {
  const skip = { ok: null, skipped: 'not needed by this run' };
  const browser = !needs || needs.has('browser');
  const browserCheck = browser ? checkBrowser() : skip;
  return {
    node: judgeNode(process.version),
    'playwright-cli': browser ? probePlaywrightCli(options.manager, options.cwd) : skip,
    playwright: browser ? probePlaywrightPackage() : skip,
    browser: browserCheck,
    chromium: browser ? checkChromium(browserCheck) : skip,
    curl: probe('curl', ['--version']),
    sqlcmd: probe('sqlcmd', ['--version']),
    az: probe('az', ['--version']),
  };
}

module.exports.inventory = inventory;
module.exports.judgeNode = judgeNode;
module.exports.MIN_NODE_MAJOR = MIN_NODE_MAJOR;

if (require.main === module) {
  const i = process.argv.indexOf('--needs');
  const needs = i >= 0 ? new Set(String(process.argv[i + 1] || '').split(',').map((x) => x.trim()).filter(Boolean)) : null;
  const mi = process.argv.indexOf('--manager');
  const manager = mi >= 0 ? String(process.argv[mi + 1] || '') : undefined;
  console.log(JSON.stringify(inventory(needs, { manager })));
}
