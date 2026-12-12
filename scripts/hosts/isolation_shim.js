'use strict';
// Test-only preload interceptor for generated_tree.test.js (Rev. 2 plan §7.2).
// Loaded via NODE_OPTIONS=--require in shimmed child processes BEFORE any generated
// code. Policy (env-configured, fail-closed):
//   AGENTEX_SHIM_LOG           JSONL log path (required; inside test temp)
//   AGENTEX_SHIM_ROOTS         JSON array: writable roots + node-script spawn roots
//   AGENTEX_SHIM_LOOPBACK_PORT single allowed loopback port (0/absent = none)
//   AGENTEX_SHIM_SPAWN         JSON array of rules: "node-install" | "git-read" | "stub"
//   AGENTEX_SHIM_STUB          abs path of the one stub executable (F3)
// Blocks (throws + logs): non-fixture network, non-allowlisted process spawning,
// writes outside the roots. Depth limit is documented in the plan §7.2/§14: this
// patches Node-level APIs; it is a harness control, not an OS sandbox. Never shipped
// (scripts/hosts is excluded from every host tree).

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const dns = require('node:dns');
const http = require('node:http');
const https = require('node:https');
const cp = require('node:child_process');

const LOG = process.env.AGENTEX_SHIM_LOG || null;
const ROOTS = (JSON.parse(process.env.AGENTEX_SHIM_ROOTS || '[]')).filter((r) => typeof r === 'string' && r).map((r) => path.resolve(r));
const LOOPBACK_PORT = Number(process.env.AGENTEX_SHIM_LOOPBACK_PORT || 0);
const SPAWN_RULES = new Set(JSON.parse(process.env.AGENTEX_SHIM_SPAWN || '[]'));
const STUB = process.env.AGENTEX_SHIM_STUB ? path.resolve(process.env.AGENTEX_SHIM_STUB) : null;

// Logger bypasses the patched fs surface entirely: capture the ORIGINAL writeFileSync
// (appendFileSync delegates to the public writeFileSync in Node 26 — using it here
// would recurse through guardWrite forever).
const origWriteForLog = fs.writeFileSync.bind(fs);
function log(kind, action, detail) {
  if (!LOG) return;
  try { origWriteForLog(LOG, JSON.stringify({ kind, action, detail: String(detail).slice(0, 300) }) + '\n', { flag: 'a' }); } catch { /* logging must never crash the host */ }
}
function block(kind, detail) {
  log(kind, 'BLOCK', detail);
  throw new Error(`blocked by isolation shim [${kind}]: ${detail}`);
}
const isLoopback = (h) => h === '127.0.0.1' || h === '::1' || h === 'localhost';
function insideRoots(p) {
  const abs = path.resolve(p);
  return ROOTS.some((r) => abs === r || abs.startsWith(r + path.sep));
}
function netTarget(args) {
  // (port, host, …) | (options) | ([options, …] normalized form) | (path string).
  let host; let port;
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (typeof first === 'number') { port = first; host = args[1]; }
  else if (first && typeof first === 'object') { host = first.host || first.hostname; port = first.port; }
  else if (typeof first === 'string') { const m = first.match(/^(?:https?:\/\/)?([^/:]+)(?::(\d+))?/); if (m) { host = m[1]; port = Number(m[2]); } }
  if (host === undefined && typeof args[1] === 'string') host = args[1];
  return { host: host || 'localhost', port: Number(port) || 0 };
}
function guardNet(kind, args) {
  const { host, port } = netTarget(args);
  if (isLoopback(host) && LOOPBACK_PORT && port === LOOPBACK_PORT) { log(kind, 'allow', `${host}:${port}`); return; }
  block(kind, `${host}:${port}`);
}

for (const name of ['connect', 'createConnection']) {
  const orig = net[name].bind(net);
  net[name] = (...a) => { guardNet('net', a); return orig(...a); };
}
const origSocketConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) { guardNet('socket', a); return origSocketConnect.apply(this, a); };
const origLookup = dns.lookup.bind(dns);
dns.lookup = (hostname, ...rest) => {
  if (isLoopback(hostname)) return origLookup(hostname, ...rest);
  return block('dns', hostname);
};
for (const [mod, kind] of [[http, 'http'], [https, 'https']]) {
  for (const name of ['request', 'get']) {
    const orig = mod[name].bind(mod);
    mod[name] = (...a) => { guardNet(kind, a); return orig(...a); };
  }
}
const origFetch = globalThis.fetch;
if (origFetch) {
  globalThis.fetch = (input, init) => {
    let host; let port;
    try {
      const u = new URL(typeof input === 'string' ? input : input.url);
      host = u.hostname; port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
    } catch { return block('fetch', String(input).slice(0, 120)); }
    if (isLoopback(host) && LOOPBACK_PORT && port === LOOPBACK_PORT) { log('fetch', 'allow', `${host}:${port}`); return origFetch(input, init); }
    return block('fetch', `${host}:${port}`);
  };
}
const origListen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...a) {
  const { host, port } = netTarget(a);
  if (isLoopback(host) && (!port || (LOOPBACK_PORT && port === LOOPBACK_PORT))) { log('listen', 'allow', `${host}:${port}`); return origListen.apply(this, a); }
  return block('listen', `${host}:${port}`);
};

// ---- child_process -------------------------------------------------------------
function spawnAllowed(file, args) {
  const cmdStr = `${file} ${(args || []).join(' ')}`;
  if (STUB && SPAWN_RULES.has('stub') && cmdStr.includes(STUB)) return 'stub';
  if (SPAWN_RULES.has('node-install')) {
    const script = (args || []).find((a) => typeof a === 'string' && /\.js$/.test(a));
    if (file === process.execPath && script && insideRoots(path.resolve(script))) return 'node-install';
    // Shell-command form (ci_gate spawns preflight/stub as one shell string):
    // `"C:\…\node.exe" "C:\…\allowed.js" --flag "value"`. Authorized ONLY when the
    // executable token is node itself, a .js script inside the roots is present, and
    // no shell metacharacters appear outside quoted segments.
    const exeMatch = cmdStr.trim().match(/^(?:"([^"]+)"|'([^']+)'|(\S+))/);
    const exe = exeMatch && (exeMatch[1] || exeMatch[2] || exeMatch[3]);
    const base = exe ? path.basename(exe).toLowerCase() : '';
    const unquoted = cmdStr.replace(/"[^"]*"|'[^']*'/g, '');
    if ((base === 'node' || base === 'node.exe' || exe === process.execPath)
      && !/[;&|`$<>\n\r]/.test(unquoted)) {
      const inCmd = [...cmdStr.matchAll(/"([^"]+\.js)"/g)].map((m) => m[1])
        .concat([...cmdStr.matchAll(/'([^']+\.js)'/g)].map((m) => m[1]))
        .concat([...unquoted.matchAll(/(\S+\.js)/g)].map((m) => m[1]));
      if (inCmd.some((s) => insideRoots(path.resolve(s)))) return 'node-install';
    }
  }
  if (SPAWN_RULES.has('git-read')) {
    const arr = String(file).toLowerCase().endsWith('git') || file === 'git'
      ? [...(args || [])]
      : cmdStr.trim().split(/\s+/);
    const i = arr[0] === 'git' ? 1 : 0;
    const rest = arr.slice(i);
    // Skip git global options before the subcommand: -C <dir> / -c <k=v> pairs
    // (migrate.js:49 uses `git -C <root> -c core.quotepath=off <cmd>`) and bare
    // boolean flags. Anything else starting with '-' is treated as the subcommand
    // candidate and will fail the allowlist below.
    let subAt = 0;
    while (rest[subAt] === '-C' || rest[subAt] === '-c') subAt += 2;
    while (['-p', '--paginate', '--no-pager', '--literal-pathspecs'].includes(rest[subAt])) subAt += 1;
    const sub = rest[subAt];
    const subArgs = rest.slice(subAt + 1);
    if (sub === 'config' && subArgs.some((a) => a === '--get' || a === '--get-regexp' || a === '--get-all' || a === '--list' || a === '-l')) return 'git-read';
    if (['ls-files', 'show', 'status', 'check-ignore', 'rev-parse', 'diff'].includes(sub)) return 'git-read';
  }
  return null;
}
function guardSpawn(kind, file, args) {
  const rule = spawnAllowed(file, args);
  if (rule) { log('spawn', 'allow:' + rule, `${file} ${[...(args || [])].join(' ').slice(0, 160)}`); return; }
  block('spawn', `${kind} ${file} ${[...(args || [])].join(' ').slice(0, 160)}`);
}
for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'fork']) {
  const orig = cp[name].bind(cp);
  cp[name] = (file, args, ...rest) => { guardSpawn(name, file, Array.isArray(args) ? args : []); return orig(file, args, ...rest); };
}
for (const name of ['exec', 'execSync']) {
  const orig = cp[name].bind(cp);
  cp[name] = (command, ...rest) => { guardSpawn(name, command, []); return orig(command, ...rest); };
}

// ---- filesystem writes ---------------------------------------------------------
function guardWrite(kind, target) {
  if (typeof target === 'number') return; // fd-based: already-open handle, nothing to resolve
  const abs = path.resolve(String(target));
  if (insideRoots(abs)) { log('fs', 'allow', `${kind} ${abs}`); return; }
  block('fs', `${kind} ${abs}`);
}
for (const name of ['writeFileSync', 'writeFile', 'appendFileSync', 'appendFile', 'mkdirSync', 'mkdir', 'rmSync', 'rm', 'rmdirSync', 'rmdir', 'unlinkSync', 'unlink', 'truncateSync', 'truncate']) {
  if (typeof fs[name] !== 'function') continue;
  const orig = fs[name].bind(fs);
  fs[name] = (target, ...rest) => { guardWrite(name, target); return orig(target, ...rest); };
}
for (const name of ['renameSync', 'rename', 'copyFileSync', 'copyFile']) {
  if (typeof fs[name] !== 'function') continue;
  const orig = fs[name].bind(fs);
  fs[name] = (src, dest, ...rest) => { guardWrite(name + ':dest', dest); return orig(src, dest, ...rest); };
}
const origCWS = fs.createWriteStream.bind(fs);
fs.createWriteStream = (target, ...rest) => { guardWrite('createWriteStream', target); return origCWS(target, ...rest); };
if (fs.promises) {
  for (const name of ['writeFile', 'appendFile', 'mkdir', 'rm', 'rmdir', 'unlink', 'rename', 'copyFile', 'truncate']) {
    if (typeof fs.promises[name] !== 'function') continue;
    const orig = fs.promises[name].bind(fs.promises);
    fs.promises[name] = (target, ...rest) => { guardWrite('promises.' + name, target); return orig(target, ...rest); };
  }
}

log('shim', 'loaded', `roots=${ROOTS.join(',')} port=${LOOPBACK_PORT} rules=${[...SPAWN_RULES].join(',')}`);
