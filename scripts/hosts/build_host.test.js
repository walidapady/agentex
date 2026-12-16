'use strict';
// Tests for build_host.js — the per-host branch builder, against throwaway git repos.
// Run: node scripts/hosts/build_host.test.js
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { buildTree, buildHostCommit, exportTree, COMMON_EXCLUDES } = require('./build_host.js');
const { matcher } = require('./transforms.js');

const SCRIPT = path.join(__dirname, 'build_host.js');
let passed = 0; const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok - ${name}`); }
  catch (e) { failures.push(name); console.error(`  FAIL - ${name}: ${e.message}`); }
}

// buildHostCommit runs git in this process (commit-tree), so the identity goes into our own
// environment, not only the children's: a clean runner has no git identity to fall back on.
Object.assign(process.env, {
  GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@example.com',
});
const GIT_ENV = { ...process.env };
function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: GIT_ENV }).trim();
}
function write(dir, rel, content = 'x\n') {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}
function commitAll(dir, msg) {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', msg);
}
function treeFiles(cwd, ref) {
  return git(cwd, 'ls-tree', '-r', '--name-only', ref).split('\n').filter(Boolean).sort();
}
function tmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

const CLAUDE_HOST = { target: { branch: 'store' }, guards: { maxFiles: 512, forbiddenPaths: ['.gitattributes'] } };
const DEMO_HOST = {
  label: 'Demo Host',
  target: { branch: 'demo' },
  tag: 'demo-v{version}',
  exclude: ['skills/legacy'],
  transforms: [
    ['commandsToSkills'],
    ['invocations', { prefix: '/demo:' }],
    ['pluginRoot', { mode: 'placeholder' }],
    ['preamble', { text: '> On {host}, root is `{root}`.' }],
    ['manifest', { target: '.demo-plugin/plugin.json', pick: ['name', 'version'], removeSource: true }],
  ],
  guards: {
    skills: { nameMatchesFolder: true },
    forbiddenText: [{ pattern: '\\$\\{CLAUDE_PLUGIN_ROOT\\}' }],
    manifest: { path: '.demo-plugin/plugin.json', required: ['name', 'version'] },
  },
};

// A repo shaped like the plugin: runtime files, dev-only paths, and two host configs.
function pluginRepo() {
  const dir = tmp('agentex-host-test-');
  git(dir, 'init', '-q', '-b', 'main');
  write(dir, '.claude-plugin/plugin.json', '{"name":"agentex","version":"1.0.0","description":"d"}\n');
  write(dir, 'README.md');
  write(dir, '.gitattributes', '* text=auto eol=lf\n');
  write(dir, '.github/workflows/hosts.yml');
  write(dir, 'evals/trigger-x/prompt.md');
  write(dir, 'skills/run-it/SKILL.md', '---\nname: run-it\ndescription: Runs it.\n---\nnode ${CLAUDE_PLUGIN_ROOT}/skills/run-it/scripts/run.js\n');
  write(dir, 'skills/run-it/scripts/run.js', '// x\n');
  write(dir, 'skills/run-it/scripts/run.test.js');
  write(dir, 'skills/run-it/scripts/golden/case1.json', '{}\n');
  write(dir, 'skills/legacy/scripts/old.js');
  write(dir, 'commands/go.md', '---\ndescription: Go. Usage: /go\n---\nGo with $ARGUMENTS\n');
  write(dir, 'scripts/hosts/build_host.js');
  write(dir, 'scripts/run-tests.js');                 // maintainer tooling (delivery-speed)
  write(dir, 'scripts/release-gate/gate-plan.js');
  write(dir, 'scripts/release-gate/prepare.js');      // a gate script that does ship
  write(dir, 'hosts/claude/host.json', JSON.stringify(CLAUDE_HOST));
  write(dir, 'hosts/demo/host.json', JSON.stringify(DEMO_HOST));
  write(dir, 'hosts/demo/overlay/DEMO.md', 'demo only\n');
  commitAll(dir, 'init');
  return dir;
}
function bareRemote(dir) {
  const bare = tmp('agentex-host-remote-');
  git(bare, 'init', '-q', '--bare');
  git(dir, 'remote', 'add', 'origin', bare);
  return bare;
}
function runCli(cwd, args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env: GIT_ENV });
  return { code: r.status, out: JSON.parse(r.stdout.trim().split('\n')[0]), stdout: r.stdout };
}

const CLAUDE_KEPT = ['.claude-plugin/plugin.json', 'README.md', 'commands/go.md',
  'scripts/release-gate/prepare.js',
  'skills/legacy/scripts/old.js', 'skills/run-it/SKILL.md', 'skills/run-it/scripts/run.js'];

test('claude host: main minus evals, tests and golden fixtures, .github, .gitattributes, hosts/, scripts/hosts and the maintainer runners', () => {
  const dir = pluginRepo();
  const res = buildHostCommit({ cwd: dir, source: 'main', host: 'claude' });
  assert.strictEqual(res.ok, true, JSON.stringify(res.findings));
  assert.deepStrictEqual(treeFiles(dir, res.commit), CLAUDE_KEPT);
});

test('claude host: untouched files reuse their source blobs, so the tree is byte-identical', () => {
  const dir = pluginRepo();
  const res = buildHostCommit({ cwd: dir, source: 'main', host: 'claude' });
  for (const p of CLAUDE_KEPT) {
    assert.strictEqual(git(dir, 'rev-parse', `${res.commit}:${p}`), git(dir, 'rev-parse', `main:${p}`), p);
  }
});

test('transform host: commands become skills, the root is rewritten, preamble and manifest added, overlay applied', () => {
  const dir = pluginRepo();
  const res = buildHostCommit({ cwd: dir, source: 'main', host: 'demo' });
  assert.strictEqual(res.ok, true, JSON.stringify(res.findings));
  assert.deepStrictEqual(treeFiles(dir, res.commit), ['.demo-plugin/plugin.json', 'DEMO.md', 'README.md',
    'scripts/release-gate/prepare.js', 'skills/go/SKILL.md', 'skills/run-it/SKILL.md', 'skills/run-it/scripts/run.js']);
  assert.strictEqual(git(dir, 'show', `${res.commit}:skills/run-it/SKILL.md`),
    '---\nname: run-it\ndescription: Runs it.\n---\n\n> On Demo Host, root is `../..`.\n\nnode <agentex-root>/skills/run-it/scripts/run.js');
  assert.match(git(dir, 'show', `${res.commit}:skills/go/SKILL.md`), /^---\nname: go\ndescription: "Go\. Usage: \/demo:go"[\s\S]*Go with \(the argument text/);
  assert.deepStrictEqual(JSON.parse(git(dir, 'show', `${res.commit}:.demo-plugin/plugin.json`)), { name: 'agentex', version: '1.0.0' });
  assert.strictEqual(git(dir, 'show', `${res.commit}:DEMO.md`), 'demo only');
});

test('a guard finding fails the build: no commit, exit 1, nothing pushed', () => {
  const dir = pluginRepo();
  write(dir, 'skills/broken/scripts/x.js');           // a skill folder with no SKILL.md
  commitAll(dir, 'broken skill');
  const bare = bareRemote(dir);
  const res = buildTree({ cwd: dir, source: 'main', host: 'demo' });
  assert.deepStrictEqual(res.findings.map((f) => `${f.guard}:${f.path}`), ['skills:skills/broken/']);
  const r = runCli(dir, ['--host', 'demo', '--push', 'origin']);
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.out.ok, false);
  assert.strictEqual(r.out.pushed, false);
  assert.strictEqual(spawnSync('git', ['rev-parse', '-q', '--verify', 'demo'], { cwd: bare }).status, 1, 'no demo branch');
});

test('working tree, index and HEAD are untouched by a build', () => {
  const dir = pluginRepo();
  const head = git(dir, 'rev-parse', 'HEAD');
  buildHostCommit({ cwd: dir, source: 'main', host: 'demo' });
  assert.strictEqual(git(dir, 'status', '--porcelain'), '');
  assert.strictEqual(git(dir, 'rev-parse', 'HEAD'), head);
});

test('no change on main → no new commit; a change → one commit on top of the target head', () => {
  const dir = pluginRepo();
  const first = buildHostCommit({ cwd: dir, source: 'main', host: 'claude' });
  git(dir, 'branch', 'store', first.commit);
  assert.strictEqual(buildHostCommit({ cwd: dir, source: 'main', host: 'claude', parent: 'store' }).changed, false);

  write(dir, 'evals/trigger-y/prompt.md');           // dev-only change: target unaffected
  commitAll(dir, 'eval only');
  assert.strictEqual(buildHostCommit({ cwd: dir, source: 'main', host: 'claude', parent: 'store' }).changed, false);

  write(dir, 'README.md', 'updated\n');              // runtime change: target moves
  commitAll(dir, 'readme');
  const next = buildHostCommit({ cwd: dir, source: 'main', host: 'claude', parent: 'store' });
  assert.strictEqual(next.changed, true);
  assert.strictEqual(git(dir, 'rev-parse', `${next.commit}^`), first.commit, 'parent is the target head');
});

function setVersion(dir, version) {
  write(dir, '.claude-plugin/plugin.json', `{"name":"agentex","version":"${version}","description":"d"}\n`);
  commitAll(dir, `release ${version}`);
}

test('CLI --push: the version a branch starts at is never tagged; each new version is tagged once', () => {
  const dir = pluginRepo();
  const bare = bareRemote(dir);
  const r1 = runCli(dir, ['--host', 'demo', '--push', 'origin']);
  assert.strictEqual(r1.code, 0, r1.stdout);
  assert.deepStrictEqual([r1.out.pushed, r1.out.tagged], [true, null], 'unreleased 1.0.0 content is not tagged');

  git(dir, 'fetch', '-q', 'origin');
  const r2 = runCli(dir, ['--host', 'demo', '--push', 'origin']);
  assert.deepStrictEqual([r2.out.changed, r2.out.pushed, r2.out.tagged], [false, false, null]);

  setVersion(dir, '1.1.0');
  git(dir, 'fetch', '-q', 'origin');
  const r3 = runCli(dir, ['--host', 'demo', '--push', 'origin']);
  assert.deepStrictEqual([r3.out.pushed, r3.out.tagged], [true, 'demo-v1.1.0']);
  assert.strictEqual(git(bare, 'rev-parse', 'demo-v1.1.0'), git(bare, 'rev-parse', 'demo'));
  assert.strictEqual(git(bare, 'rev-parse', 'demo^'), r1.out.commit, 'fast-forward on top of the first build');

  write(dir, 'README.md', 'new\n');
  commitAll(dir, 'readme');
  git(dir, 'fetch', '-q', 'origin');
  const r4 = runCli(dir, ['--host', 'demo', '--push', 'origin']);
  assert.deepStrictEqual([r4.out.pushed, r4.out.tagged], [true, null], 'same version: no second tag');
  assert.strictEqual(git(bare, 'rev-parse', 'demo-v1.1.0'), r3.out.commit, 'the tag stays on the release build');
});

test('a tag whose push was missed is made by the next build of the same version', () => {
  const dir = pluginRepo();
  const bare = bareRemote(dir);
  runCli(dir, ['--host', 'demo', '--push', 'origin']);
  setVersion(dir, '1.1.0');
  git(dir, 'fetch', '-q', 'origin');
  runCli(dir, ['--host', 'demo', '--push', 'origin']);
  git(bare, 'tag', '-d', 'demo-v1.1.0');            // the tag push "failed"
  write(dir, 'README.md', 'later\n');
  commitAll(dir, 'later');
  git(dir, 'fetch', '-q', 'origin');
  assert.strictEqual(runCli(dir, ['--host', 'demo', '--push', 'origin']).out.tagged, 'demo-v1.1.0');
});

function handEdit(bare) {
  const other = tmp('agentex-host-other-');
  git(other, 'clone', '-q', '-b', 'store', bare, '.');
  write(other, 'hand-edit.md');
  commitAll(other, 'hand edit');
  git(other, 'push', '-q');
}

test('a hand edit on the target is refused, not overwritten — with a current ref, as in CI', () => {
  const dir = pluginRepo();
  const bare = bareRemote(dir);
  assert.strictEqual(runCli(dir, ['--host', 'claude', '--push', 'origin']).code, 0);
  handEdit(bare);
  write(dir, 'README.md', 'new\n');
  commitAll(dir, 'readme');
  git(dir, 'fetch', '-q', 'origin');                 // CI's checkout refreshes origin/store
  const r = runCli(dir, ['--host', 'claude', '--push', 'origin']);
  assert.strictEqual(r.code, 2);
  assert.match(r.out.reason, /was not made by the builder/);
  assert.ok(git(bare, 'ls-tree', '--name-only', 'store').includes('hand-edit.md'), 'hand edit survives');
});

test('a hand edit with a stale local ref still fails at the push', () => {
  const dir = pluginRepo();
  const bare = bareRemote(dir);
  runCli(dir, ['--host', 'claude', '--push', 'origin']);
  git(dir, 'fetch', '-q', 'origin');
  handEdit(bare);
  write(dir, 'README.md', 'new\n');
  commitAll(dir, 'readme');
  assert.strictEqual(runCli(dir, ['--host', 'claude', '--push', 'origin']).code, 2);
  assert.ok(git(bare, 'ls-tree', '--name-only', 'store').includes('hand-edit.md'));
});

test('an older source (a re-run, or another ref) is refused instead of rolling the branch back', () => {
  const dir = pluginRepo();
  const bare = bareRemote(dir);
  write(dir, 'README.md', 'v2\n');
  commitAll(dir, 'v2');
  runCli(dir, ['--host', 'claude', '--push', 'origin']);
  git(dir, 'fetch', '-q', 'origin');
  const r = runCli(dir, ['--host', 'claude', '--source', 'main~1', '--push', 'origin']);
  assert.strictEqual(r.code, 2);
  assert.match(r.out.reason, /is not newer than/);
  assert.strictEqual(git(bare, 'show', 'store:README.md'), 'v2');
  git(dir, 'checkout', '-q', '-b', 'side', 'main~1');
  write(dir, 'side.md');
  commitAll(dir, 'side branch');
  assert.match(runCli(dir, ['--host', 'claude', '--push', 'origin']).out.reason, /is not newer than/, 'a diverged ref');
  assert.strictEqual(runCli(dir, ['--host', 'claude', '--source', 'main', '--push', 'origin']).code, 0, 'rebuilding the same source is fine');
});

test('the legacy store sync commit is accepted as a builder-made parent', () => {
  const dir = pluginRepo();
  const src = git(dir, 'rev-parse', 'main');
  const tree = git(dir, 'rev-parse', 'main^{tree}');
  const legacy = git(dir, 'commit-tree', tree, '-m', `store: sync from main ${src.slice(0, 7)}\n\nmain's tree minus development-only paths.\nSource: ${src}`);
  git(dir, 'branch', 'store', legacy);
  write(dir, 'README.md', 'new\n');
  commitAll(dir, 'readme');
  const res = buildHostCommit({ cwd: dir, source: 'main', host: 'claude', parent: 'store' });
  assert.strictEqual(res.changed, true);
  assert.strictEqual(git(dir, 'rev-parse', `${res.commit}^`), legacy);
});

test('publish:false builds and guards but never pushes', () => {
  const dir = pluginRepo();
  write(dir, 'hosts/demo/host.json', JSON.stringify({ ...DEMO_HOST, publish: false }));
  commitAll(dir, 'demo off');
  const bare = bareRemote(dir);
  const r = runCli(dir, ['--host', 'demo', '--push', 'origin']);
  assert.strictEqual(r.code, 0);
  assert.deepStrictEqual([r.out.ok, r.out.pushed, r.out.reason], [true, false, 'publish is off for this host']);
  assert.strictEqual(spawnSync('git', ['rev-parse', '-q', '--verify', 'demo'], { cwd: bare }).status, 1);
});

test('--list prints the built paths after the JSON line', () => {
  const dir = pluginRepo();
  const r = runCli(dir, ['--host', 'claude', '--list']);
  assert.deepStrictEqual(r.stdout.trim().split('\n').slice(1).sort(), CLAUDE_KEPT);
});

test('unknown host, unknown ref, bad arguments → exit 2 with a reason', () => {
  const dir = pluginRepo();
  assert.match(runCli(dir, ['--host', 'claude', '--push', '--list']).out.reason, /unexpected argument: --push --list/);
  assert.match(runCli(dir, ['--host', 'nope']).out.reason, /unknown host "nope"/);
  assert.strictEqual(runCli(dir, ['--host', 'claude', '--source', 'nope']).code, 2);
  assert.strictEqual(runCli(dir, ['--bogus', 'x']).code, 2);
  assert.match(runCli(dir, []).out.reason, /--host <name> is required/);
});

// Every real host config must build cleanly from this repo's HEAD — the same check CI
// runs before publishing, caught here first.
const REPO = git(__dirname, 'rev-parse', '--show-toplevel');
function repoBuild(host) {
  const res = buildTree({ cwd: REPO, source: 'HEAD', host });
  const paths = [...res.files.keys()];
  const read = (p) => require('./transforms.js').text(res.files.get(p));
  return { res, paths, read, has: (p) => res.files.has(p), under: (dir) => paths.filter((p) => p.startsWith(`${dir}/`)) };
}

test('this repo: every host in hosts/ builds from HEAD with no guard findings', () => {
  const hosts = git(REPO, 'ls-tree', '--name-only', 'HEAD:hosts').split('\n').filter(Boolean).map((p) => p.replace(/^hosts\//, ''));
  assert.ok(hosts.includes('claude'), 'the claude host exists');
  for (const host of hosts) {
    const res = buildTree({ cwd: REPO, source: 'HEAD', host });
    assert.deepStrictEqual(res.findings, [], `${host}: ${JSON.stringify(res.findings.slice(0, 5))}`);
  }
});

test('this repo, claude: the `store` branch content — unconverted, no dev-only paths', () => {
  const b = repoBuild('claude');
  assert.strictEqual(b.res.config.target.branch, 'store');
  assert.ok(b.has('.claude-plugin/plugin.json') && b.under('commands').length && b.under('agents').length);
  assert.ok(!b.paths.some((p) => /^(evals|hosts|\.github)\//.test(p) || p.endsWith('.test.js') || p === '.gitattributes'));
  assert.ok(!b.has('scripts/run-tests.js') && !b.has('scripts/release-gate/gate-plan.js'), 'maintainer runners never ship');
  assert.ok(b.read('skills/test-execution/SKILL.md').includes('${CLAUDE_PLUGIN_ROOT}'), 'Claude keeps its own variable');
});

test('COMMON_EXCLUDES drops changelog fragments and the maintainer tooling that reads them', () => {
  const drop = matcher(COMMON_EXCLUDES);
  assert.ok(drop('changelog.d/a.md') && drop('changelog.d/.gitkeep') && drop('scripts/dev/changelog.js'));
  assert.ok(!drop('CHANGELOG.md'), 'the changelog itself still ships');
});

test('this repo, copilot: Claude layout kept, root placeholder, explicit agents/commands in the manifest', () => {
  const b = repoBuild('copilot');
  const manifest = JSON.parse(b.read('.claude-plugin/plugin.json'));
  assert.deepStrictEqual([manifest.agents, manifest.commands], ['./agents', './commands']);
  assert.ok(b.under('commands').length >= 10 && b.under('agents').length >= 3);
  assert.match(b.read('skills/test-execution/SKILL.md'), /AgenTeX on GitHub Copilot[\s\S]*<agentex-root>/);
  assert.match(b.read('commands/execute-test.md'), /^---\ndescription:[\s\S]*?---\n\n> \*\*AgenTeX on GitHub Copilot\.\*\* .*`\.\.` from/);
  assert.ok(!b.has('skills/browser-testing/scripts/ci_gate.js'), 'the SKILL.md-less CI forwarder is dropped');
  const market = JSON.parse(b.read('.github/plugin/marketplace.json'));
  assert.deepStrictEqual([market.name, market.plugins[0].name, market.plugins[0].source], ['agentex-copilot', 'agentex', './'],
    'the branch is its own marketplace: copilot plugin marketplace add <repo>#copilot');
});

test('this repo, devin: commands became skills (clashes get -command), agents kept', () => {
  const b = repoBuild('devin');
  assert.deepStrictEqual(b.under('commands'), []);
  for (const s of ['execute-test', 'init-test', 'ask-kb', 'ask-kb-command', 'define-flow-command']) {
    assert.ok(b.has(`skills/${s}/SKILL.md`), s);
  }
  assert.ok(b.has('agents/qa-executor.md'));
  assert.match(b.read('skills/test-design/SKILL.md'), /`ask_user_question` call/);
  assert.match(b.read('skills/ask-kb-command/SKILL.md'), /\/agentex:ask-kb-command/);
  assert.ok(!/(^|\s)\/ask-kb\b/m.test(b.read('skills/ask-kb-command/SKILL.md')), 'no bare /ask-kb left');
});

test('this repo, codex: skills-only plugin, agents moved to references/agents, own manifest', () => {
  const b = repoBuild('codex');
  assert.deepStrictEqual([b.under('commands'), b.under('agents'), b.under('.claude-plugin')], [[], [], []]);
  assert.deepStrictEqual(b.under('references/agents').sort(),
    ['references/agents/api-executor.md', 'references/agents/mobile-qa-executor.md', 'references/agents/qa-executor.md']);
  const manifest = JSON.parse(b.read('.codex-plugin/plugin.json'));
  assert.strictEqual(manifest.version, JSON.parse(git(REPO, 'show', 'HEAD:.claude-plugin/plugin.json')).version);
  assert.ok(!('$schema' in manifest));
  assert.match(b.read('skills/execute-test/SKILL.md'), /^---\nname: execute-test\n[\s\S]*disable-model-invocation: true[\s\S]*references\/agents\/<name>\.md/);
  assert.strictEqual(manifest.skills, './skills/');
  for (const s of ['execute-test', 'init-test', 'update-agentex', 'ask-kb-command']) {
    assert.strictEqual(b.read(`skills/${s}/agents/openai.yaml`), 'policy:\n  allow_implicit_invocation: false\n', s);
  }
  assert.ok(!b.has('skills/ask-kb/agents/openai.yaml'), 'real skills stay implicitly invocable');
  assert.match(b.read('skills/ask-kb-command/SKILL.md'), /\$agentex:ask-kb-command/);
  assert.ok(!b.paths.some((p) => /\/golden\//.test(p)), 'golden fixtures never ship');
  const market = JSON.parse(b.read('.agents/plugins/marketplace.json'));
  assert.deepStrictEqual([market.name, market.plugins[0].source], ['agentex-codex', { source: 'local', path: './' }],
    'the branch is its own marketplace: codex plugin marketplace add <repo> --ref codex');
});

test('this repo, opencode: native .opencode layout, converted agents, no Claude placeholders, relocated joins', () => {
  const b = repoBuild('opencode');
  assert.deepStrictEqual(b.res.findings, [], JSON.stringify(b.res.findings.slice(0, 5)));
  assert.strictEqual(b.res.config.target.branch, 'opencode');
  // Single authoritative layout: root skills/agents/commands are gone (moved, not copied).
  for (const root of ['skills', 'agents', 'commands']) assert.deepStrictEqual(b.under(root), [], root);
  assert.deepStrictEqual(b.under('.opencode/agents').sort(),
    ['.opencode/agents/api-executor.md', '.opencode/agents/mobile-qa-executor.md', '.opencode/agents/qa-executor.md']);
  assert.strictEqual(b.under('.opencode/commands').length, 11, 'all 11 commands preserved');
  const skillDirs = [...new Set(b.paths.map((p) => p.match(/^\.opencode\/skills\/([^/]+)\/SKILL\.md$/)?.[1]).filter(Boolean))].sort();
  assert.strictEqual(skillDirs.length, 17, `17 skills preserved, got ${skillDirs.join(', ')}`);
  assert.ok(!b.has('.opencode/skills/browser-testing/scripts/ci_gate.js'), 'the SKILL.md-less forwarder is dropped');
  // Option B (approved): the install is self-contained — every runtime tree moved under
  // .opencode/, so root-relative topology (and every __dirname traversal) is preserved.
  for (const moved of ['.opencode/scripts/lib/project_config.js', '.opencode/scripts/lib/scaffold.js',
    '.opencode/scripts/secret_scan.js', '.opencode/templates/config/project.json',
    '.opencode/test/suite1', '.opencode/references/tracker/jira-boards.md',
    '.opencode/docs/putting-your-project-in-git.md', '.opencode/.env.example',
    '.opencode/settings.example.json', '.opencode/.claude-plugin/plugin.json']) {
    assert.ok(b.paths.some((p) => p === moved || p.startsWith(`${moved}/`)), `self-contained tree is missing ${moved}`);
  }
  for (const root of ['scripts', 'templates', 'test', 'references', 'docs', '.claude-plugin']) {
    assert.deepStrictEqual(b.under(root), [], `root ${root}/ must be moved under .opencode/`);
  }
  assert.ok(!b.has('.env.example') && !b.has('settings.example.json'), 'root files moved under .opencode/');
  assert.notStrictEqual(b.res.config.publish, false, 'opencode host publishes like the other hosts (no publish:false opt-out)');
  // No unresolved Claude placeholders anywhere in the tree.
  for (const p of b.paths) {
    if (!/\.(md|js|json)$/.test(p)) continue;
    assert.ok(!b.read(p).includes('${CLAUDE_PLUGIN_ROOT}'), `${p} still holds \${CLAUDE_PLUGIN_ROOT}`);
    assert.ok(!b.read(p).includes('AskUserQuestion'), `${p} still holds AskUserQuestion`);
  }
  // Agents: V2 frontmatter (mode + ordered permissions), no tools: field, contracts intact.
  for (const a of ['qa-executor', 'api-executor', 'mobile-qa-executor']) {
    const text = b.read(`.opencode/agents/${a}.md`);
    assert.match(text, /^---\nname: /, a);
    assert.match(text, /\nmode: subagent\n/, a);
    assert.match(text, /\npermissions:\n/, a);
    assert.match(text, /- action: question\n\s+resource: "\*"\n\s+effect: deny/, `${a} may never ask`);
    assert.match(text, /- action: read\n\s+resource: "test\/\.auth\/\*\*"\n\s+effect: deny/, `${a} may never read saved logins`);
    assert.ok(!/^tools:/m.test(text), `${a} keeps no Claude tools field`);
    assert.ok(text.includes('<agentex-root>/.opencode/skills/') || a === 'api-executor', `${a} script paths relocated`);
  }
  assert.ok(b.read('.opencode/agents/qa-executor.md').includes('{{SESSION}}'), 'template placeholders preserved');
  assert.match(b.read('.opencode/agents/api-executor.md'), /resource: "curl \*"\n\s+effect: deny/, 'api-executor added shell denies');
  assert.ok(!/resource: "curl \*"/.test(b.read('.opencode/agents/mobile-qa-executor.md')), 'mobile keeps its documented curl path');
  // Commands keep $ARGUMENTS and their descriptions.
  const exec = b.read('.opencode/commands/execute-test.md');
  assert.ok(exec.includes('$ARGUMENTS') && exec.includes('target described below'), 'execute-test body preserved');
  assert.match(b.read('.opencode/skills/test-execution/SKILL.md'), /AgenTeX on OpenCode[\s\S]*<agentex-root>/);
  assert.match(b.read('.opencode/skills/test-design/SKILL.md'), /`question` tool call/, 'AskUserQuestion renamed');
  // Runtime joins: under Option B the original strings are correct unedited (the whole
  // topology moved together) — scaffold samples, secret-scan require, CI settings path.
  assert.ok(b.read('.opencode/scripts/lib/scaffold.js').includes("path.join(pluginRoot, 'skills', 'api-integration'"));
  assert.ok(b.read('.opencode/scripts/lib/secret_scan_core.js').includes("require('../../skills/test-execution/scripts/ci_preflight.js')"));
  assert.ok(b.read('.opencode/skills/test-execution/scripts/ci_gate.js').includes("path.join(PLUGIN_ROOT, 'skills', 'test-execution'"));
  assert.ok(b.read('.opencode/skills/test-execution/scripts/ci_gate.js').includes("path.resolve(__dirname, '..', '..', '..')"), 'PLUGIN_ROOT resolves to the .opencode install root');
  assert.ok(b.has('OPENCODE.md'), 'overlay note ships at the branch root');
  assert.ok(b.has('.opencode/.claude-plugin/plugin.json'), 'manifest kept inert under .opencode/ so version reads keep working');
  assert.ok(!b.has('.claude-plugin/plugin.json'), 'no manifest left at the branch root');
  assert.match(b.read('.opencode/agents/qa-executor.md'), /resource: "\*\*\/id_ed25519\*"/, 'ssh key reads denied');
  assert.match(b.read('.opencode/agents/qa-executor.md'), /resource: "\*\*\/\.aws\/\*\*"/, 'aws config reads denied');
  assert.match(b.read('.opencode/agents/api-executor.md'), /resource: "az \*"/, 'executors never run az directly');
});

// Permission-glob helpers shared by the HEAD-based regression test and the synthetic
// working-tree test. Observed OpenCode semantics (Tier 2 live probes): a `**/` segment
// matches ONE OR MORE path segments — `**/.env` denied `sub/.env` but NOT root `.env`;
// every sensitive-file deny therefore needs a bare root counterpart (in host.json).
const permGlobMatch = (pattern, p) => {
  const pp = pattern.split('/'); const sp = p.split('/');
  const seg = (pat, str) => new RegExp('^' + pat.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*') + '$').test(str);
  const rec = (pi, si) => {
    if (pi === pp.length) return si === sp.length;
    if (pp[pi] === '**') { for (let k = si + 1; k <= sp.length; k++) { if (rec(pi + 1, k)) return true; } return false; }
    return si < sp.length && seg(pp[pi], sp[si]) && rec(pi + 1, si + 1);
  };
  return rec(0, 0);
};
const parseAgentPerms = (text) => {
  const perms = []; let cur = null;
  for (const line of text.split('\n')) {
    const a = line.match(/^\s+-\s+action:\s*(\S+)\s*$/);
    if (a) { cur = { action: a[1] }; perms.push(cur); continue; }
    const r = line.match(/^\s+resource:\s*"?([^"\n]+)"?\s*$/); if (cur && r) cur.resource = r[1];
    const e = line.match(/^\s+effect:\s*(\S+)\s*$/); if (cur && e) cur.effect = e[1];
  }
  return perms.filter((p) => p.resource && p.effect);
};
// Base policy captured live from the Tier 0 registry payload (first rules).
const BASE_PERMS = [
  { action: '*', resource: '*', effect: 'allow' },
  { action: 'read', resource: '*.env', effect: 'ask' },
  { action: 'read', resource: '*.env.*', effect: 'ask' },
  { action: 'read', resource: '*.env.example', effect: 'allow' },
];
// Last-match-wins over base + generated agent rules (agent rules append after base).
function permDecision(perms, p) {
  let d = 'allow';
  for (const r of [...BASE_PERMS, ...perms]) {
    if ((r.action === 'read' || r.action === '*') && permGlobMatch(r.resource, p)) d = r.effect;
  }
  return d;
}

test('this repo, opencode: root-level sensitive reads are denied (glob regression, live-confirmed defect)', () => {
  // NOTE(commit-first): repoBuild() builds from committed HEAD, so this test only goes
  // green once the host.json root-pattern fix itself is committed. The synthetic
  // working-tree test below validates the uncommitted config immediately.
  const b = repoBuild('opencode');
  const denied = ['.env', '.env.local', 'sub/.env', 'sub/.env.local', 'private.pem', 'sub/private.pem',
    'server.key', 'sub/server.key', 'cert.pfx', 'key.p12', 'sub/key.p12',
    'id_ed25519', 'sub/id_ed25519', 'id_rsa', 'id_ecdsa', 'id_dsa',
    '.npmrc', 'sub/.npmrc', '.netrc', 'credentials', 'credentials.json', 'sub/credentials.json',
    '.ssh/config', 'sub/.ssh/config'];
  const allowed = ['README.md', 'src/app.js', 'config/project.json', 'test/spec.md'];
  for (const agent of ['qa-executor', 'api-executor', 'mobile-qa-executor']) {
    const perms = parseAgentPerms(b.read(`.opencode/agents/${agent}.md`));
    for (const p of denied) assert.strictEqual(permDecision(perms, p), 'deny', `${agent}: ${p} must be denied (base ask/allow must not win)`);
    for (const p of allowed) assert.strictEqual(permDecision(perms, p), 'allow', `${agent}: ${p} must stay allowed`);
  }
});

test('this repo, opencode: generation is deterministic (same source → same tree)', () => {
  const a = buildHostCommit({ cwd: REPO, source: 'HEAD', host: 'opencode' });
  const c = buildHostCommit({ cwd: REPO, source: 'HEAD', host: 'opencode' });
  assert.strictEqual(a.ok && c.ok, true);
  assert.strictEqual(git(REPO, 'rev-parse', `${a.commit}^{tree}`), git(REPO, 'rev-parse', `${c.commit}^{tree}`));
});

// Byte-level regression (Rev. 2 plan §9 RB2): trees built from the 5677a10 baseline
// source must be content-identical before/after builder changes. Hashes captured at
// remediation start (builder code at f45c285 building from 5677a10); recomputed here
// with current builder code over path+content. Any drift = stop and investigate.
const BASELINE_5677_HASHES = {
  claude: '05d279969554ee9c7c70f784c0a4146a47f9f4ae6130c38353cc46848b5dee10',
  codex: 'cc84a29a0d5fb2bd002504e874388a52f8273458f91f81ce5aa93ed79ca319a5',
  copilot: 'ff385ee23f6f7a48776a6a149091c78965d12efc7b4a01ad8200bfe3597fd194',
  devin: '6f1b7f0d0d3adc6abf75d1eb675186cf9c3166d3664352b3c05a4338289dfeb8',
};
test('existing hosts: trees built from 5677a10 are byte-identical to the captured baseline', () => {
  const crypto = require('node:crypto');
  const hash = (files) => { const h = crypto.createHash('sha256'); for (const [p, f] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) { h.update(p + '\0'); h.update(f.buf); h.update('\0'); } return h.digest('hex'); };
  for (const [host, expected] of Object.entries(BASELINE_5677_HASHES)) {
    const res = buildTree({ cwd: REPO, source: '5677a10', host });
    assert.deepStrictEqual(res.findings, [], host);
    assert.strictEqual(hash(res.files), expected, `${host} tree drifted from the 5677a10 baseline`);
  }
});

test('synthetic repo through the real opencode host.json: layout + conversion + guards', () => {
  const dir = tmp('agentex-host-opencode-');
  git(dir, 'init', '-q', '-b', 'main');
  write(dir, '.claude-plugin/plugin.json', '{"name":"agentex","version":"1.0.0","description":"d","license":"MIT"}\n');
  write(dir, 'skills/run-it/SKILL.md', '---\nname: run-it\ndescription: Runs it.\n---\nnode ${CLAUDE_PLUGIN_ROOT}/skills/run-it/scripts/run.js\n');
  write(dir, 'skills/run-it/scripts/run.js', '// x\n');
  write(dir, 'agents/w-executor.md', '---\nname: w-executor\ndescription: Works.\ntools: Bash, Read\n---\nRun {{SESSION}} with ${CLAUDE_PLUGIN_ROOT}/skills/run-it/scripts/run.js\n');
  for (const n of ['qa-executor', 'api-executor', 'mobile-qa-executor']) {
    write(dir, `agents/${n}.md`, `---\nname: ${n}\ndescription: Exec.\ntools: Bash, Read\n---\nRun {{SESSION}}\n`);
  }
  write(dir, 'commands/go.md', '---\ndescription: Go. Usage: /go\n---\nGo with $ARGUMENTS via ${CLAUDE_PLUGIN_ROOT}/skills/run-it\n');
  write(dir, 'scripts/lib/s.js', "path.join(pluginRoot, 'skills', 'run-it')\n");
  write(dir, 'templates/config/project.json', '{}\n');
  write(dir, 'test/README.md', 'samples\n');
  write(dir, 'references/r.md', 'refs\n');
  write(dir, 'docs/d.md', 'docs\n');
  write(dir, '.env.example', 'KEY=\n');
  write(dir, 'settings.example.json', '{}\n');
  const realHost = JSON.parse(fs.readFileSync(path.join(REPO, 'hosts', 'opencode', 'host.json'), 'utf8'));
  write(dir, 'hosts/opencode/host.json', JSON.stringify(realHost));
  commitAll(dir, 'init');
  const res = buildTree({ cwd: dir, source: 'main', host: 'opencode' });
  assert.deepStrictEqual(res.findings, [], JSON.stringify(res.findings));
  const paths = [...res.files.keys()].sort();
  assert.deepStrictEqual(paths.filter((p) => !p.startsWith('hosts/')), [
    '.env.example', '.opencode/.claude-plugin/plugin.json', '.opencode/.env.example',
    '.opencode/agents/api-executor.md', '.opencode/agents/mobile-qa-executor.md', '.opencode/agents/qa-executor.md',
    '.opencode/agents/w-executor.md', '.opencode/commands/go.md', '.opencode/docs/d.md',
    '.opencode/references/r.md', '.opencode/scripts/lib/s.js', '.opencode/settings.example.json',
    '.opencode/skills/run-it/SKILL.md', '.opencode/skills/run-it/scripts/run.js',
    '.opencode/templates/config/project.json', '.opencode/test/README.md',
  ].filter((p) => p !== '.env.example'));
  const agent = require('./transforms.js').text(res.files.get('.opencode/agents/w-executor.md'));
  assert.match(agent, /mode: subagent/);
  assert.ok(!/^tools:/m.test(agent));
  assert.ok(agent.includes('{{SESSION}}'));
  assert.ok(require('./transforms.js').text(res.files.get('.opencode/skills/run-it/SKILL.md')).includes('<agentex-root>/.opencode/skills/run-it/scripts/run.js'));
  assert.ok(require('./transforms.js').text(res.files.get('.opencode/commands/go.md')).includes('$ARGUMENTS'));
  assert.ok(require('./transforms.js').text(res.files.get('.opencode/scripts/lib/s.js')).includes("path.join(pluginRoot, 'skills', 'run-it')"), 'topology preserved: original join is correct under .opencode/');
  // Working-tree permission validation: realHost above was loaded from the actual
  // working-tree host.json, so these assertions see uncommitted config immediately
  // (unlike repoBuild's HEAD-based tests). Generated via the real agentFrontmatter.
  const deniedPaths = ['.env', '.env.local', 'sub/.env', 'sub/.env.local', 'private.pem', 'sub/private.pem',
    'server.key', 'cert.pfx', 'key.p12', 'id_ed25519', 'sub/id_ed25519', 'id_rsa', 'id_ecdsa', 'id_dsa',
    '.npmrc', 'sub/.npmrc', '.netrc', 'credentials', 'credentials.json', 'sub/credentials.json', '.ssh/config', 'sub/.ssh/config'];
  for (const n of ['qa-executor', 'api-executor', 'mobile-qa-executor']) {
    const perms = parseAgentPerms(require('./transforms.js').text(res.files.get(`.opencode/agents/${n}.md`)));
    assert.ok(perms.length > 40, `${n}: generated permissions unexpectedly few (${perms.length})`);
    for (const p of deniedPaths) assert.strictEqual(permDecision(perms, p), 'deny', `${n}: ${p} must be denied in working-tree config`);
    for (const p of ['README.md', 'src/app.js', 'config/project.json', 'test/spec.md']) {
      assert.strictEqual(permDecision(perms, p), 'allow', `${n}: ${p} must stay allowed`);
    }
  }
});

// ── exportTree / --export (OpenCode only): materialise the generated .opencode/ subtree ──
// A committed synthetic repo shaped like the plugin, through the real opencode host.json.
function opencodeFixture({ breakGuards = false } = {}) {
  const dir = tmp('agentex-export-src-');
  git(dir, 'init', '-q', '-b', 'main');
  write(dir, '.claude-plugin/plugin.json', '{"name":"agentex","version":"1.0.0","description":"d","license":"MIT"}\n');
  write(dir, 'README.md', 'root readme - never exported\n');
  write(dir, 'skills/run-it/SKILL.md', `---\nname: ${breakGuards ? 'other-name' : 'run-it'}\ndescription: Runs it.\n---\nnode \${CLAUDE_PLUGIN_ROOT}/skills/run-it/scripts/run.js\n`);
  write(dir, 'skills/run-it/scripts/run.js', '// x\n');
  for (const n of ['qa-executor', 'api-executor', 'mobile-qa-executor']) {
    write(dir, `agents/${n}.md`, `---\nname: ${n}\ndescription: Exec.\ntools: Bash, Read\n---\nRun {{SESSION}} with \${CLAUDE_PLUGIN_ROOT}/skills/run-it/scripts/run.js\n`);
  }
  write(dir, 'commands/go.md', '---\ndescription: Go. Usage: /go\n---\nGo with $ARGUMENTS via ${CLAUDE_PLUGIN_ROOT}/skills/run-it\n');
  write(dir, 'scripts/lib/s.js', "path.join(pluginRoot, 'skills', 'run-it')\n");
  write(dir, 'templates/config/project.json', '{}\n');
  write(dir, 'test/README.md', 'samples\n');
  write(dir, 'references/r.md', 'refs\n');
  write(dir, 'docs/d.md', 'docs\n');
  write(dir, '.env.example', 'KEY=\n');
  write(dir, 'settings.example.json', '{}\n');
  const realHost = JSON.parse(fs.readFileSync(path.join(REPO, 'hosts', 'opencode', 'host.json'), 'utf8'));
  write(dir, 'hosts/opencode/host.json', JSON.stringify(realHost));
  commitAll(dir, 'init');
  return dir;
}
function listRelFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) listRelFiles(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}
const readDest = (target, rel) => fs.readFileSync(path.join(target, ...rel.split('/')), 'utf8');

test('export: fresh export writes only the generated .opencode/ subtree, source untouched', () => {
  const dir = opencodeFixture();
  const target = tmp('agentex-export-dest-');
  const headBefore = git(dir, 'rev-parse', 'HEAD');
  const statusBefore = git(dir, 'status', '--porcelain');
  const res = exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target });
  assert.strictEqual(res.ok, true, JSON.stringify(res));
  assert.strictEqual(res.dryRun, false);
  assert.ok(res.files > 0);
  assert.strictEqual(res.created.length, res.files);
  assert.deepStrictEqual(res.updated, []);
  assert.deepStrictEqual(res.unchanged, []);
  const walked = listRelFiles(target);
  assert.strictEqual(walked.length, res.files, 'exactly the generated .opencode/ files were written');
  assert.ok(walked.every((p) => p.startsWith('.opencode/')), `non-.opencode path written: ${walked.find((p) => !p.startsWith('.opencode/'))}`);
  assert.ok(!walked.includes('OPENCODE.md') && !walked.includes('README.md'), 'branch-root files are not exported');
  const agent = readDest(target, '.opencode/agents/qa-executor.md');
  assert.match(agent, /\nmode: subagent\n/);
  assert.ok(!/^tools:/m.test(agent));
  const built = buildTree({ cwd: dir, source: 'main', host: 'opencode' });
  assert.ok(fs.readFileSync(path.join(target, '.opencode/skills/run-it/scripts/run.js'))
    .equals(built.files.get('.opencode/skills/run-it/scripts/run.js').buf), 'written bytes equal the generated tree');
  assert.strictEqual(git(dir, 'rev-parse', 'HEAD'), headBefore, 'export made no commit');
  assert.strictEqual(git(dir, 'status', '--porcelain'), statusBefore, 'export left the source tree untouched');
});

test('export: re-export is idempotent, updates modified generated files, preserves user files', () => {
  const dir = opencodeFixture();
  const target = tmp('agentex-export-dest-');
  exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target });
  write(target, '.opencode/opencode.jsonc', '// user config\n');
  write(target, '.opencode/skills/mine/SKILL.md', '---\nname: mine\ndescription: Mine.\n---\nuser skill\n');
  write(target, 'src/app.txt', 'user source\n');
  fs.appendFileSync(path.join(target, '.opencode/commands/go.md'), 'user edit\n');
  const res = exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target });
  assert.strictEqual(res.ok, true, JSON.stringify(res));
  assert.deepStrictEqual(res.created, []);
  assert.deepStrictEqual(res.updated, ['.opencode/commands/go.md'], 'only the modified generated file is updated');
  assert.strictEqual(res.unchanged.length, res.files - 1);
  assert.ok(res.preserved.includes('.opencode/opencode.jsonc'));
  assert.ok(res.preserved.includes('.opencode/skills/mine/SKILL.md'));
  assert.strictEqual(readDest(target, '.opencode/opencode.jsonc'), '// user config\n');
  assert.strictEqual(readDest(target, '.opencode/skills/mine/SKILL.md'), '---\nname: mine\ndescription: Mine.\n---\nuser skill\n');
  assert.strictEqual(readDest(target, 'src/app.txt'), 'user source\n', 'nothing outside .opencode/ is touched');
  assert.ok(!readDest(target, '.opencode/commands/go.md').includes('user edit'), 'updated file holds the generated bytes');
  const again = exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target });
  assert.deepStrictEqual(again.created, []);
  assert.deepStrictEqual(again.updated, []);
  assert.strictEqual(again.unchanged.length, again.files);
});

test('export: --dry-run classifies without writing', () => {
  const dir = opencodeFixture();
  const target = tmp('agentex-export-dest-');
  const res = exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target, dryRun: true });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.dryRun, true);
  assert.strictEqual(res.created.length, res.files);
  assert.ok(!fs.existsSync(path.join(target, '.opencode')), 'dry run wrote nothing');
  const cli = runCli(dir, ['--host', 'opencode', '--export', target, '--dry-run']);
  assert.strictEqual(cli.code, 0, JSON.stringify(cli.out));
  assert.strictEqual(cli.out.dryRun, true);
  assert.ok(!fs.existsSync(path.join(target, '.opencode')), 'CLI dry run wrote nothing');
});

test('export: a conflict aborts before the first write', () => {
  const dir = opencodeFixture();
  const target = tmp('agentex-export-dest-');
  write(target, '.opencode/commands/go.md/keep.txt', 'blocking directory\n');
  const res = exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target });
  assert.strictEqual(res.ok, false);
  assert.deepStrictEqual(res.conflicts.map((c) => c.path), ['.opencode/commands/go.md']);
  assert.match(res.conflicts[0].reason, /not a regular file/);
  assert.ok(!fs.existsSync(path.join(target, '.opencode/skills/run-it/SKILL.md')), 'nothing else was written');
  assert.strictEqual(readDest(target, '.opencode/commands/go.md/keep.txt'), 'blocking directory\n', 'the blocking file is untouched');
  // A symlinked destination is likewise refused (environment may not permit creating one — then skip).
  const target2 = tmp('agentex-export-dest-');
  let linked = false;
  try {
    fs.mkdirSync(path.join(target2, '.opencode/skills/run-it/scripts'), { recursive: true });
    write(target2, 'elsewhere.txt', 'x\n');
    fs.symlinkSync(path.join(target2, 'elsewhere.txt'), path.join(target2, '.opencode/skills/run-it/scripts/run.js'));
    linked = true;
  } catch { /* no symlink privilege on this host */ }
  if (linked) {
    const res2 = exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target2 });
    assert.strictEqual(res2.ok, false);
    assert.ok(res2.conflicts.some((c) => c.path === '.opencode/skills/run-it/scripts/run.js' && /symlink/.test(c.reason)), JSON.stringify(res2.conflicts));
    assert.ok(!fs.existsSync(path.join(target2, '.opencode/commands/go.md')), 'nothing else was written');
  }
});

test('export: guard findings abort with nothing written', () => {
  const dir = opencodeFixture({ breakGuards: true });
  const target = tmp('agentex-export-dest-');
  const res = exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target });
  assert.strictEqual(res.ok, false);
  assert.ok(res.findings.length > 0, 'the mismatched skill name fails the nameMatchesFolder guard');
  assert.ok(!fs.existsSync(path.join(target, '.opencode')), 'nothing was written');
});

test('export CLI: incompatible arguments and unsafe targets are refused (exit 2)', () => {
  const dir = opencodeFixture();
  const target = tmp('agentex-export-dest-');
  const push = runCli(dir, ['--host', 'opencode', '--export', target, '--push', 'origin']);
  assert.strictEqual(push.code, 2);
  assert.match(push.out.reason, /cannot be combined with --push/);
  const wrongHost = runCli(dir, ['--host', 'claude', '--export', target]);
  assert.strictEqual(wrongHost.code, 2);
  assert.match(wrongHost.out.reason, /only for --host opencode/);
  const missing = runCli(dir, ['--host', 'opencode', '--export', path.join(os.tmpdir(), 'agentex-no-such-export-target-xyz')]);
  assert.strictEqual(missing.code, 2);
  assert.match(missing.out.reason, /does not exist/);
  const inside = runCli(dir, ['--host', 'opencode', '--export', dir]);
  assert.strictEqual(inside.code, 2);
  assert.match(inside.out.reason, /outside the AgenTeX source repository/);
  const dryAlone = runCli(dir, ['--host', 'opencode', '--dry-run']);
  assert.strictEqual(dryAlone.code, 2);
  assert.match(dryAlone.out.reason, /requires --export/);
  const ok = runCli(dir, ['--host', 'opencode', '--export', target]);
  assert.strictEqual(ok.code, 0, JSON.stringify(ok.out));
  assert.strictEqual(ok.out.ok, true);
  assert.ok(ok.out.files > 0);
  assert.strictEqual(ok.out.exportedTo, path.resolve(target));
});

test('export: real repo HEAD tree has 17 skills, 11 commands, 3 agents under .opencode/', () => {
  const target = tmp('agentex-export-real-');
  const headBefore = git(REPO, 'rev-parse', 'HEAD');
  const statusBefore = git(REPO, 'status', '--porcelain');
  const res = exportTree({ cwd: REPO, source: 'HEAD', host: 'opencode', dir: target });
  assert.strictEqual(res.ok, true, JSON.stringify(res.findings || res.conflicts));
  const walked = listRelFiles(target);
  assert.strictEqual(walked.length, res.files);
  assert.ok(walked.every((p) => p.startsWith('.opencode/')));
  assert.ok(!walked.includes('OPENCODE.md'));
  assert.strictEqual(walked.filter((p) => /^\.opencode\/skills\/[^/]+\/SKILL\.md$/.test(p)).length, 17, '17 skills');
  assert.strictEqual(walked.filter((p) => /^\.opencode\/commands\/[^/]+\.md$/.test(p)).length, 11, '11 commands');
  assert.deepStrictEqual(
    walked.filter((p) => /^\.opencode\/agents\/[^/]+\.md$/.test(p)).map((p) => path.basename(p)).sort(),
    ['api-executor.md', 'mobile-qa-executor.md', 'qa-executor.md'], '3 agents');
  assert.strictEqual(git(REPO, 'rev-parse', 'HEAD'), headBefore);
  assert.strictEqual(git(REPO, 'status', '--porcelain'), statusBefore, 'real source repo untouched by export');
});

// ── export remediation: intermediate path components, realpath containment, refusal branches ──
function makeDirLink(src, dst) {
  for (const type of ['junction', 'dir', undefined]) {
    try { fs.symlinkSync(src, dst, type); return true; } catch {
      try { fs.rmSync(dst, { force: true, recursive: true }); } catch { /* retry next form */ }
    }
  }
  return false;
}

test('export: intermediate symlink/junction and ancestor-file conflicts abort before any write', () => {
  const dir = opencodeFixture();
  // Intermediate junction: .opencode/skills -> outside the project. Writes must not follow it.
  const target = tmp('agentex-export-dest-');
  const elsewhere = tmp('agentex-export-elsewhere-');
  fs.mkdirSync(path.join(target, '.opencode'), { recursive: true });
  if (makeDirLink(elsewhere, path.join(target, '.opencode', 'skills'))) {
    const res = exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target });
    assert.strictEqual(res.ok, false, JSON.stringify(res.conflicts));
    assert.ok(res.conflicts.some((c) => c.path === '.opencode/skills' && /intermediate path is a symlink/.test(c.reason)), JSON.stringify(res.conflicts));
    assert.deepStrictEqual(listRelFiles(elsewhere), [], 'nothing was written through the junction');
    assert.ok(!fs.existsSync(path.join(target, '.opencode/agents/qa-executor.md')), 'nothing else was written either');
    assert.ok(!fs.existsSync(path.join(target, '.opencode/commands/go.md')));
  }
  // Intermediate regular file: .opencode/skills is a file (would ENOTDIR mid-write without preflight).
  const target2 = tmp('agentex-export-dest-');
  write(target2, '.opencode/skills', 'not a directory\n');
  const res2 = exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target2 });
  assert.strictEqual(res2.ok, false, JSON.stringify(res2.conflicts));
  assert.ok(res2.conflicts.some((c) => c.path === '.opencode/skills' && /not a directory/.test(c.reason)), JSON.stringify(res2.conflicts));
  assert.deepStrictEqual(listRelFiles(target2), ['.opencode/skills'], 'preflight caught it: no partial export');
  assert.strictEqual(readDest(target2, '.opencode/skills'), 'not a directory\n');
});

test('export: a target junction resolving inside the source repository is refused', () => {
  const dir = opencodeFixture();
  const linkParent = tmp('agentex-export-link-');
  const linkPath = path.join(linkParent, 'proj-link');
  if (makeDirLink(dir, linkPath)) {
    assert.throws(
      () => exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: linkPath }),
      /outside the AgenTeX source repository/);
    assert.ok(!fs.existsSync(path.join(dir, '.opencode')), 'nothing was written into the source repo');
  }
});

test('export: an inside-repo directory named "..foo" is refused (containment prefix edge)', () => {
  const dir = opencodeFixture();
  const inside = path.join(dir, '..foo');
  fs.mkdirSync(inside, { recursive: true });
  assert.throws(
    () => exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: inside }),
    /outside the AgenTeX source repository/);
  assert.ok(!fs.existsSync(path.join(inside, '.opencode')), 'no .opencode/ was created');
  assert.deepStrictEqual(listRelFiles(inside), []);
});

test('export: target-file, .opencode-file and .opencode-symlink refusals write nothing', () => {
  const dir = opencodeFixture();
  // Target path is an existing regular file.
  const holder = tmp('agentex-export-dest-');
  write(holder, 'afile', 'x\n');
  assert.throws(
    () => exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: path.join(holder, 'afile') }),
    /not a directory/);
  assert.deepStrictEqual(listRelFiles(holder), ['afile']);
  // .opencode already exists as a regular file.
  const target = tmp('agentex-export-dest-');
  write(target, '.opencode', 'not a directory\n');
  assert.throws(
    () => exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target }),
    /exists and is not a directory/);
  assert.strictEqual(readDest(target, '.opencode'), 'not a directory\n');
  assert.deepStrictEqual(listRelFiles(target), ['.opencode']);
  // .opencode root is a symlink/junction.
  const target2 = tmp('agentex-export-dest-');
  const elsewhere = tmp('agentex-export-elsewhere-');
  if (makeDirLink(elsewhere, path.join(target2, '.opencode'))) {
    assert.throws(
      () => exportTree({ cwd: dir, source: 'main', host: 'opencode', dir: target2 }),
      /symlink, refusing/);
    assert.deepStrictEqual(listRelFiles(elsewhere), [], 'nothing was written through the .opencode link');
  }
});

test('opencode (working-tree host config + overlay): generated init-test is AGENTS.md-native and ships the permissions example', () => {
  const dir = opencodeFixture();
  write(dir, 'commands/init-test.md', fs.readFileSync(path.join(REPO, 'commands', 'init-test.md'), 'utf8'));
  write(dir, 'hosts/opencode/overlay/.opencode/templates/opencode.jsonc.example',
    fs.readFileSync(path.join(REPO, 'hosts/opencode/overlay/.opencode/templates/opencode.jsonc.example'), 'utf8'));
  commitAll(dir, 'init-test fixture');
  const res = buildTree({ cwd: dir, source: 'main', host: 'opencode' });
  assert.deepStrictEqual(res.findings, [], JSON.stringify(res.findings.slice(0, 5)));
  const initCmd = require('./transforms.js').text(res.files.get('.opencode/commands/init-test.md'));
  assert.ok(initCmd.includes('AGENTS.md guidance'), 'frontmatter guidance renamed');
  assert.ok(initCmd.includes('`AGENTS.md`/`.gitignore` are append-only'));
  assert.ok(initCmd.includes('guidance bullet in `AGENTS.md`'));
  assert.ok(initCmd.includes('<agentex-root>/.opencode/templates/opencode.jsonc.example'), 'permissions pointer relocated into the tree');
  assert.ok(initCmd.includes("into their project's `opencode.jsonc`"));
  assert.ok(!initCmd.includes('.claude/settings.json'), 'no Claude permissions instructions remain');
  assert.ok(!initCmd.includes('CLAUDE.md guidance'));
  assert.ok(!initCmd.includes('`CLAUDE.md`'), 'no CLAUDE.md references remain in the generated command');
  // Interactive prerequisite setup (OpenCode-only step 5). Ordering is asserted,
  // not just presence: detect manager -> preflight (--manager) -> Node/all-present
  // branches -> one approval -> CLI install -> Chromium install -> re-verify.
  const at = (needle) => initCmd.indexOf(needle);
  const order = [
    'Detect the project\'s package manager',
    '--needs browser --manager <detected-manager>',
    'ask **one** question',
    '(1) the CLI install command',
    '(2) The Chromium',
    '(3) Re-run the same\n   preflight command',
  ];
  for (let i = 1; i < order.length; i++) {
    assert.ok(at(order[i - 1]) >= 0 && at(order[i]) > at(order[i - 1]),
      `step order: "${order[i - 1]}" must precede "${order[i]}"`);
  }
  assert.ok(initCmd.includes('interactive prerequisite setup (OpenCode)'), 'step 5 replaced with the OpenCode setup flow');
  assert.ok(!initCmd.includes('mention they need'), 'the generic source anchor sentence is replaced, not kept');
  assert.ok(initCmd.includes('<agentex-root>/.opencode/skills/test-execution/scripts/preflight.js" --needs browser --manager <detected-manager>'), 'relocated preflight command with the detected-manager hint');
  assert.ok(initCmd.includes('Passing `--manager <detected-manager>`'), 'manager-hint probe explained (local CLI verification, no npx)');
  assert.ok(initCmd.includes('`node`') && initCmd.includes('`playwright-cli`') && initCmd.includes('`chromium`'), 'all three readiness fields named');
  assert.ok(initCmd.includes('packageManager'), 'packageManager field detection');
  for (const lock of ['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'package-lock.json']) {
    assert.ok(initCmd.includes(lock), `lockfile detection: ${lock}`);
  }
  // Exact commands, per manager, in the approval question — CLI before Chromium.
  assert.ok(at('ask **one** question') < at('npm install -D @playwright/cli'), 'commands are shown in the approval question');
  for (const [install, browser] of [
    ['npm install -D @playwright/cli', 'npx playwright-cli install-browser chromium'],
    ['pnpm add -D @playwright/cli', 'pnpm exec playwright-cli install-browser chromium'],
    ['yarn add -D @playwright/cli', 'yarn playwright-cli install-browser chromium'],
    ['bun add -d @playwright/cli', 'bunx playwright-cli install-browser chromium'],
  ]) {
    assert.ok(initCmd.includes(install), `exact install command shown: ${install}`);
    assert.ok(initCmd.includes(browser), `exact browser command shown: ${browser}`);
    assert.ok(at(browser) > at(install), `CLI installation precedes Chromium installation for: ${install}`);
  }
  // F1: Yarn Classic gets `yarn <bin>`, Berry gets `yarn exec` — never exec as the only form.
  assert.ok(initCmd.includes('Yarn Classic 1.x') && /Yarn\s+Berry 2\+/.test(initCmd), 'yarn form branched by major version');
  assert.ok(!initCmd.includes('then `yarn exec playwright-cli install-browser chromium`;'), 'yarn exec is no longer the sole yarn form');
  // N7: an undeterminable Yarn major stops before approval and before any Yarn
  // browser command is presented — never a guessed Classic/Berry form.
  const yarnStopAt = at('cannot be determined');
  assert.ok(yarnStopAt >= 0 && initCmd.includes('stop before the approval question'), 'undeterminable Yarn major is an explicit stop');
  assert.ok(initCmd.includes('do not guess whether the project uses Yarn'), 'no guessed Classic/Berry form');
  assert.ok(yarnStopAt < at('ask **one** question'), 'Yarn stop precedes the approval question');
  assert.ok(yarnStopAt < at('yarn playwright-cli install-browser chromium'), 'Yarn stop precedes any Yarn installation instruction');
  assert.ok(at('Detect the project\'s package manager') < yarnStopAt, 'Yarn stop sits in the detection step');
  assert.ok(initCmd.includes('could not be determined from the'), 'Yarn stop names the undeterminable version source');
  assert.ok(/confirm whether the project uses\s+Yarn Classic \(1\.x\) or Yarn Berry \(2\+\)/.test(initCmd), 'Yarn stop asks the user to confirm the major or fix the installation');
  assert.ok(initCmd.includes('`question` tool'), 'approval via the OpenCode question tool');
  assert.ok(initCmd.includes('chromium.dir'), 'Chromium cache location shown from preflight');
  assert.ok(initCmd.includes('PLAYWRIGHT_BROWSERS_PATH'), 'external browser-cache env honored');
  assert.ok(initCmd.includes('node_modules/'), 'project-local files named');
  assert.ok(initCmd.includes('never global'), 'project-local only');
  assert.ok(initCmd.includes('never fall back to npm'), 'no silent manager switch');
  assert.ok(initCmd.includes('not one of npm/pnpm/yarn/bun'), 'unsupported/ambiguous manager stops instead of guessing');
  assert.ok(!initCmd.includes('AskUserQuestion'), 'no Claude question tool name remains');
  // Node failure stops BEFORE any approval or installation.
  const nodeBranch = initCmd.slice(at('**Node missing or below the minimum**'), at('**All three pass**'));
  assert.ok(nodeBranch.includes('stop this setup flow at once'), 'Node failure stops the flow');
  assert.ok(nodeBranch.includes('ask no install question') && nodeBranch.includes('run no install commands'), 'Node failure: no question, no installs');
  assert.ok(at('**Node missing or below the minimum**') < at('ask **one** question'), 'Node branch precedes the approval question');
  // All-present installs neither.
  const allPresent = initCmd.slice(at('**All three pass**'), at('**Only `@playwright/cli`'));
  assert.ok(allPresent.includes('ask nothing and install nothing'), 'all-present path installs nothing');
  // Decline (F6): no installation into the project is initiated; never claims readiness.
  const declineAt = at('initiates no installation');
  assert.ok(declineAt > at('ask **one** question') && declineAt < at('After explicit approval'), 'decline is resolved before any install step');
  assert.ok(initCmd.includes('none of them installs anything'), 'pre-approval checks claim no project installation');
  assert.ok(!initCmd.includes('nothing was installed or changed'), 'F6: no absolute nothing-changed claim remains');
  // Shell permission is an independent second gate; its denial stops execution.
  const shellGate = initCmd.slice(at('On approval, note'), at('After explicit approval'));
  assert.ok(shellGate.includes('separate, independent second gate'), 'native shell permission check is the second gate');
  assert.ok(shellGate.includes('declines a shell-permission prompt'), 'shell-permission denial is the abort case');
  assert.ok(shellGate.includes('do not treat that abort as the end of your turn'), 'a denied tool call must not end the turn silently');
  assert.ok(shellGate.includes('do not end\n   silently') && shellGate.includes('run no further install command'), 'denial stops the sequence with no further installs');
  assert.ok(!shellGate.includes('stop at once and report that partial state'), 'weak one-line denial wording replaced');
  // Execution guards: CLI only if missing, Chromium only if missing, readiness gated on the re-run.
  const execPara = initCmd.slice(at('After explicit approval'));
  assert.ok(execPara.includes('(1) the CLI install command, only if the CLI is missing'), 'CLI install is conditional on CLI missing');
  assert.ok(execPara.includes('only if Chromium is missing'), 'Chromium install is conditional on Chromium missing (F4)');
  assert.ok(execPara.includes('if both CLI and\n   Chromium were present, neither command runs'), 'both-present installs neither (F4)');
  assert.ok(at('(1) the CLI install command') < at('(2) The Chromium') && at('(2) The Chromium') < at('(3) Re-run'), 'execution order CLI -> Chromium -> verify');
  assert.ok(execPara.includes('Report ready only when'), 'readiness gated on the re-run');
  assert.ok(execPara.includes('never claim the environment is ready'), 'failed verification never claims readiness');
  // Denied/failed installs: mandatory final report (found in the smoke test to be
  // missing when the model ended its turn right after a permission denial).
  assert.ok(at('Denied or failed installation commands') > at('(3) Re-run'), 'denial-report paragraph follows the execution steps');
  assert.ok(execPara.includes('states installation was not completed'), 'final report states non-completion');
  assert.ok(execPara.includes('names the') && /command that was denied or failed/.test(execPara), 'final report names the denied/failed command');
  assert.ok(/not ready for browser\s+tests/.test(execPara), 'final report says the project is not ready');
  assert.ok(execPara.includes('reports any partial state exactly'), 'final report covers partial state');
  assert.ok(/re-run\s+`\/init-test` and approve/.test(execPara), 'final report gives the re-run next step');
  assert.ok(execPara.includes('Never claim\n   success or readiness for a denied or failed install'), 'no success claim on denial/failure');
  assert.ok(res.files.has('.opencode/templates/opencode.jsonc.example'), 'permissions example ships in the generated tree (and therefore in --export)');
  const snippet = require('./transforms.js').text(res.files.get('.opencode/templates/opencode.jsonc.example'));
  assert.ok(snippet.includes('"permissions"'));
  assert.ok(snippet.includes('"resource": "node *"'));
  assert.ok(snippet.includes('"resource": "**/.env"'), 'root-path secret denies present');
});

test('other hosts (working-tree): generated init-test does NOT receive the OpenCode interactive installation flow', () => {
  // claude: commands/init-test.md ships as-is — manual offer only, anchor clause retained.
  const claudeDir = opencodeFixture();
  write(claudeDir, 'hosts/claude/host.json', fs.readFileSync(path.join(REPO, 'hosts', 'claude', 'host.json'), 'utf8'));
  write(claudeDir, 'commands/init-test.md', fs.readFileSync(path.join(REPO, 'commands', 'init-test.md'), 'utf8'));
  commitAll(claudeDir, 'claude init-test fixture');
  const claudeRes = buildTree({ cwd: claudeDir, source: 'main', host: 'claude' });
  assert.deepStrictEqual(claudeRes.findings, [], JSON.stringify(claudeRes.findings.slice(0, 5)));
  const claudeCmd = require('./transforms.js').text(claudeRes.files.get('commands/init-test.md'));
  assert.ok(!claudeCmd.includes('interactive prerequisite setup'), 'claude init-test has no OpenCode setup flow');
  assert.ok(!claudeCmd.includes('--manager'), 'claude init-test has no manager-hint preflight');
  assert.ok(claudeCmd.includes('mention they need'), 'claude keeps the manual offer anchor');
  assert.ok(claudeCmd.includes('Chromium browser available'), 'claude sees only the shared anchor clause');

  // codex: commands become skills — the converted init-test skill likewise stays manual.
  const codexDir = opencodeFixture();
  // codex's manifest guard requires author; the shared fixture manifest omits it.
  write(codexDir, '.claude-plugin/plugin.json', '{"name":"agentex","version":"1.0.0","description":"d","license":"MIT","author":"fixture"}\n');
  write(codexDir, 'hosts/codex/host.json', fs.readFileSync(path.join(REPO, 'hosts', 'codex', 'host.json'), 'utf8'));
  write(codexDir, 'commands/init-test.md', fs.readFileSync(path.join(REPO, 'commands', 'init-test.md'), 'utf8'));
  commitAll(codexDir, 'codex init-test fixture');
  const codexRes = buildTree({ cwd: codexDir, source: 'main', host: 'codex' });
  assert.deepStrictEqual(codexRes.findings, [], JSON.stringify(codexRes.findings.slice(0, 5)));
  const codexCmd = require('./transforms.js').text(codexRes.files.get('skills/init-test/SKILL.md'));
  assert.ok(!codexCmd.includes('interactive prerequisite setup'), 'codex init-test skill has no OpenCode setup flow');
  assert.ok(!codexCmd.includes('--manager'), 'codex init-test skill has no manager-hint preflight');
  assert.ok(codexCmd.includes('mention they need'), 'codex keeps the manual offer anchor');
});

test('this repo, claude: generated init-test retains CLAUDE.md guidance and .claude/settings.json', () => {
  const b = repoBuild('claude');
  const initCmd = b.read('commands/init-test.md');
  assert.ok(initCmd.includes('CLAUDE.md guidance'));
  assert.ok(initCmd.includes('.claude/settings.json'));
  assert.ok(!initCmd.includes('opencode.jsonc.example'));
});

console.log(failures.length ? `\n${failures.length} FAILED, ${passed} passed` : `\n${passed} passed`);
process.exitCode = failures.length ? 1 : 0;
