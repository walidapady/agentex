'use strict';
// Focused tests for child_lifecycle.js — the F7 hang repair (2026-12-12).
// Spawns only harness-owned temp node sleepers; every child is terminated in a
// finally; temp dirs are removed via the same cleanupTempDir under test.
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { trackChild, waitForExit, ensureChildDead, cleanupTempDir } = require('./child_lifecycle.js');

let passed = 0; const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ok - ${name}`); }
  catch (e) { failures.push(`${name}: ${e.message}`); console.error(`  FAIL - ${name}: ${e.message}`); }
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agentex-lifecycle-test-'));
  const tracked = new Set();
  const sleeper = () => {
    const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    const t = trackChild(c);
    tracked.add(t);
    return t;
  };
  try {
    await test('exit-before-wait race: a child that exits before anyone waits still resolves', async () => {
      const c = spawn(process.execPath, ['-e', 'process.exit(7)'], { stdio: 'ignore' });
      const t = trackChild(c); tracked.add(t);
      await new Promise((r) => setTimeout(r, 500)); // child long gone before the wait
      const r = await waitForExit(t, 1000);
      assert.strictEqual(r.timeout, false);
      assert.strictEqual(r.code, 7);
    });

    await test('ensureChildDead terminates a running sleeper', async () => {
      const t = sleeper();
      await new Promise((r) => setTimeout(r, 150));
      assert.ok(!t.isDead());
      const r = await ensureChildDead(t);
      assert.ok(t.isDead(), 'child still alive after ensureChildDead');
      assert.ok(r.code !== null || r.signal, 'no exit observed');
    });

    await test('ensureChildDead on an already-dead child resolves immediately', async () => {
      const c = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
      const t = trackChild(c); tracked.add(t);
      await waitForExit(t, 5000);
      const r = await ensureChildDead(t, { termMs: 100, killMs: 100 });
      assert.strictEqual(r.alreadyDead, true);
    });

    await test('waitForExit reports timeout (never hangs) for a live child', async () => {
      const t = sleeper();
      const r = await waitForExit(t, 200);
      assert.strictEqual(r.timeout, true);
      await ensureChildDead(t);
      assert.ok(t.isDead());
    });

    await test('cleanupTempDir removes a temp tree', async () => {
      const dir = path.join(tmp, 'victim');
      fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'sub', 'f.txt'), 'x');
      const r = await cleanupTempDir(dir, { tmpBase: os.tmpdir() });
      assert.strictEqual(r.ok, true);
      assert.ok(!fs.existsSync(dir));
    });

    await test('cleanupTempDir refuses paths outside the temp base', async () => {
      const repo = path.join(__dirname, '..', '..');
      await assert.rejects(() => cleanupTempDir(repo, { tmpBase: tmp }), /refusing cleanup outside temp/);
      assert.ok(fs.existsSync(path.join(repo, 'package.json')) || fs.existsSync(path.join(repo, 'hosts')), 'repo untouched');
    });

    await test('cleanupTempDir retries transient EPERM a bounded number of times', async () => {
      const dir = path.join(tmp, 'retry-victim');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'f.txt'), 'x');
      let calls = 0;
      const flakyRm = (p, o) => { calls++; if (calls < 3) { const e = new Error('locked'); e.code = 'EPERM'; throw e; } return fs.rmSync(p, o); };
      const r = await cleanupTempDir(dir, { tmpBase: os.tmpdir(), rmSyncImpl: flakyRm, sleepImpl: async () => {} });
      assert.strictEqual(r.ok, true);
      assert.strictEqual(r.attempts, 3);
      assert.ok(!fs.existsSync(dir));
    });

    await test('cleanupTempDir reports persistent failure instead of throwing', async () => {
      const dir = path.join(tmp, 'doomed');
      fs.mkdirSync(dir, { recursive: true });
      const alwaysEperm = () => { const e = new Error('locked'); e.code = 'EPERM'; throw e; };
      const r = await cleanupTempDir(dir, { tmpBase: os.tmpdir(), retries: 3, rmSyncImpl: alwaysEperm, sleepImpl: async () => {} });
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.attempts, 3);
    });
  } finally {
    for (const t of tracked) { try { await ensureChildDead(t); } catch { /* reported by tests above */ } }
    await cleanupTempDir(tmp, { tmpBase: os.tmpdir() });
  }
  console.log(`\n${passed} passed, ${failures.length} FAILED`);
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
