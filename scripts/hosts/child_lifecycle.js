'use strict';
// Child-process lifecycle helpers for generated_tree.test.js (Rev. 2 plan §7.2).
// Exists because of the 2026-12-12 hang: a leaked wizard child kept the harness
// event loop alive after the suite finished, and a throwing cleanup hid the results.
// Rules enforced here:
//  - trackChild() attaches the 'exit' listener synchronously at spawn time, so a
//    process that exits before anyone waits still resolves waitForExit() (no race,
//    no indefinite wait on an already-exited process).
//  - ensureChildDead() escalates SIGTERM -> SIGKILL with bounded waits and THROWS if
//    the child survives — a leaked child is an explicit test failure, never silent.
//  - cleanupTempDir() only ever removes directories under the OS temp dir, retries
//    transient EPERM/EBUSY (e.g. a just-killed child's handles closing) a bounded
//    number of times, and reports failure as a value instead of throwing.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function trackChild(child) {
  const exited = new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal, timeout: false }));
  });
  return {
    child,
    exited,
    isDead: () => child.exitCode !== null || child.signalCode !== null,
  };
}

async function waitForExit(tracked, ms) {
  return Promise.race([
    tracked.exited,
    delay(ms).then(() => ({ code: null, signal: null, timeout: true })),
  ]);
}

async function ensureChildDead(tracked, { termMs = 3000, killMs = 3000 } = {}) {
  if (!tracked || !tracked.child) return { alreadyDead: true, timeout: false };
  if (tracked.isDead()) return { ...(await tracked.exited), alreadyDead: true };
  try { tracked.child.kill('SIGTERM'); } catch { /* already gone */ }
  let r = await waitForExit(tracked, termMs);
  if (!r.timeout) return r;
  try { tracked.child.kill('SIGKILL'); } catch { /* already gone */ }
  r = await waitForExit(tracked, killMs);
  if (r.timeout) throw new Error(`child pid ${tracked.child.pid} survived SIGTERM+SIGKILL`);
  return r;
}

async function cleanupTempDir(dir, {
  tmpBase = os.tmpdir(), retries = 5, delayMs = 250,
  rmSyncImpl = fs.rmSync, sleepImpl = delay,
} = {}) {
  const resolved = path.resolve(dir);
  const base = path.resolve(tmpBase);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error(`refusing cleanup outside temp dir: ${resolved}`);
  }
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      rmSyncImpl(resolved, { recursive: true, force: true });
      return { ok: true, attempts: attempt };
    } catch (e) {
      lastErr = e;
      if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code) || attempt === retries) break;
      await sleepImpl(delayMs * attempt);
    }
  }
  return { ok: false, error: lastErr, attempts: retries };
}

module.exports = { trackChild, waitForExit, ensureChildDead, cleanupTempDir, delay };
