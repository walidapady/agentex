'use strict';
// Host-build guards — checks a finished host tree must pass before anything is
// published. Each guard returns findings ({ guard, path?, message }); any finding fails
// the build. Guards only read the tree; they never fix it.
const T = require('./transforms.js');

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Every folder directly under the skills root (params.prefix, default `skills` — hosts that
// relocate skills, e.g. OpenCode's .opencode/skills, pass their prefix) is a skill: it has a
// SKILL.md whose frontmatter carries a name and a description within the host's limits.
function skills(files, params) {
  const out = [];
  const prefix = (params.prefix || 'skills').replace(/\/+$/, '');
  const dirRe = new RegExp(`^${prefix.replace(/[.+?^${}()|[\]\\]/g, '\\$&')}\\/([^/]+)\\/`);
  const dirs = new Set([...files.keys()]
    .map((p) => p.match(dirRe)).filter(Boolean).map((m) => m[1]));
  for (const dir of [...dirs].sort()) {
    const p = `${prefix}/${dir}/SKILL.md`;
    const file = files.get(p);
    if (!file) { out.push({ path: `${prefix}/${dir}/`, message: 'skill folder has no SKILL.md' }); continue; }
    const { data } = T.parseFrontmatter(T.text(file));
    if (!data) { out.push({ path: p, message: 'no frontmatter' }); continue; }
    if (!data.name) out.push({ path: p, message: 'frontmatter has no name' });
    else {
      if (!NAME_RE.test(data.name)) out.push({ path: p, message: `name "${data.name}" is not lowercase-hyphenated` });
      if (params.nameMax && data.name.length > params.nameMax) out.push({ path: p, message: `name is ${data.name.length} chars (max ${params.nameMax})` });
      if (params.nameMatchesFolder && data.name !== dir) out.push({ path: p, message: `name "${data.name}" does not match its folder "${dir}"` });
    }
    if (!data.description) out.push({ path: p, message: 'frontmatter has no description' });
    else if (params.descriptionMax && data.description.length > params.descriptionMax) {
      out.push({ path: p, message: `description is ${data.description.length} chars (max ${params.descriptionMax})` });
    }
  }
  return out;
}

// Text that must not survive a conversion, e.g. `${CLAUDE_PLUGIN_ROOT}` on a host
// that never expands it. params: [{ pattern, why?, paths? }] — `paths` limits the check
// to matching files (default: every text file).
function forbiddenText(files, params) {
  const out = [];
  for (const { pattern, why, paths } of params) {
    const re = new RegExp(pattern);
    const inScope = paths ? T.matcher(paths) : () => true;
    for (const [p, file] of files) {
      if (inScope(p) && T.isText(file) && re.test(T.text(file))) out.push({ path: p, message: `contains ${pattern}${why ? ` (${why})` : ''}` });
    }
  }
  return out;
}

// Paths a store rejects outright. params: [patterns].
function forbiddenPaths(files, params) {
  const hit = T.matcher(params);
  return [...files.keys()].filter(hit).map((p) => ({ path: p, message: 'path not allowed on this host' }));
}

function maxFiles(files, params) {
  return files.size > params
    ? [{ message: `tree has ${files.size} files; the limit is ${params}` }] : [];
}

// The host manifest exists, is JSON, and carries the required fields.
// params: { path, required: [field] }.
function manifest(files, params) {
  const file = files.get(params.path);
  if (!file) return [{ path: params.path, message: 'manifest missing' }];
  let data;
  try { data = JSON.parse(T.text(file)); } catch (e) { return [{ path: params.path, message: `manifest is not JSON: ${e.message}` }]; }
  return (params.required || []).filter((k) => data[k] === undefined || data[k] === '')
    .map((k) => ({ path: params.path, message: `manifest has no "${k}"` }));
}

// Static relative-reference resolution: every require() whose argument is a literal
// relative path or a literal path.join/resolve(__dirname, …) must resolve to a file in
// the tree (exact, +.js, or /index.js). This is the guard class whose absence let the
// OpenCode moveDirs break 28 references while text guards stayed green. Dynamic
// arguments (variables, computed joins) are skipped by design — generated_tree.test.js
// covers those paths by execution. params: {} (paths scope not needed; all .js checked).
function relativeRefs(files) {
  const out = [];
  const has = (p) => files.has(p) || files.has(p + '.js') || files.has(p + '/index.js');
  const resolveRel = (dir, args) => {
    const parts = dir ? dir.split('/').filter(Boolean) : [];
    for (const a of args) { if (a === '..') parts.pop(); else if (a !== '.' && a !== '') parts.push(a); }
    return parts.join('/');
  };
  for (const [p, file] of files) {
    if (!p.endsWith('.js') || !T.isText(file)) continue;
    const text = T.text(file);
    const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
    const check = (expr, args) => {
      const tgt = resolveRel(dir, args);
      if (tgt && !has(tgt)) out.push({ path: p, message: `unresolved reference ${expr.replace(/\s+/g, ' ').slice(0, 120)} => ${tgt}` });
    };
    let m;
    const reJoin = /require\(\s*path\.(?:join|resolve)\(\s*__dirname((?:\s*,\s*(?:"[^"]*"|'[^']*'))*)\s*\)/g;
    while ((m = reJoin.exec(text))) check(m[0], [...m[1].matchAll(/"([^"]*)"|'([^']*)'/g)].map((x) => x[1] ?? x[2]));
    const reLit = /require\(\s*(["'])(\.\.?\/[^"']*)\1\s*\)/g;
    while ((m = reLit.exec(text))) check(m[0], m[2].split('/'));
  }
  return out;
}

const GUARDS = { skills, forbiddenText, forbiddenPaths, maxFiles, manifest, relativeRefs };

function runGuards(files, config) {
  const findings = [];
  for (const [name, params] of Object.entries(config || {})) {
    const fn = GUARDS[name];
    if (!fn) throw new Error(`unknown guard: ${name}`);
    for (const f of fn(files, params)) findings.push({ guard: name, ...f });
  }
  return findings;
}

module.exports = { GUARDS, runGuards };
