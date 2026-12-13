# AgenTeX Phase 1 — OpenCode Native Host Implementation Report

Date: 2026-12-12 · Verdict: **PASS WITH LIMITATIONS** (limitations are pre-existing environment test failures, proven identical on unmodified HEAD — §11/§12)

## 1. Executive Summary

Official native OpenCode V2 host support was added to AgenTeX's existing multi-host builder as a fifth generated host (`opencode` branch), without touching shared skill/script sources or any existing host. The generated tree ships the native `.opencode/` layout (17 skills, 11 commands, 3 converted subagent executors) as the single authoritative discovery source. Agent frontmatter is converted to OpenCode V2 (`mode: subagent` + ordered permissions) because Phase 0 proved verbatim Claude agents are silently skipped by OpenCode. All host-builder tests pass (24 build_host + 21 transforms + 7 guards), all five hosts build cleanly, determinism is test-proven, and a live OpenCode server smoke against the *generated* artifact registered 17 skills / 11 commands / 3 subagents with zero agent-skip warnings.

## 2. Working Copy Location

`<TEMP_WORKING_COPY>` — full clone of the original with all 20 remote branches fetched (`origin/codex`, `copilot`, `devin`, `store`, PR/feature/fix branches preserved as remote-tracking refs). All implementation work was done there. The spike environment from Phase 0 lives alongside it in a sibling temp directory and was not repurposed.

## 3. Original Repository Protection Verification

- Original: `<ORIGINAL_REPO>`, HEAD `5677a10` before and after (`chore: bump to 0.29.1`), `git status --porcelain` empty at start, mid-run, and end.
- Nothing pushed anywhere; no branches deleted; no commits made in the original.
- Global OpenCode configuration untouched (all OpenCode runs used project-local config in temp dirs; spike/smoke servers stopped).

## 4. Files Created

- `hosts/opencode/host.json` — OpenCode host definition (WP1): transforms, guards, research summary in `description`, per existing conventions.
- `hosts/opencode/overlay/OPENCODE.md` — minimal generated-branch note (WP6): layout, single-source rule, behaviour notes, prerequisites.

## 5. Files Modified

- `scripts/hosts/transforms.js` (+79/−…): array-aware `renderFrontmatter`; new `agentFrontmatter`, `moveDirs`, `relocateRefs` transforms (additive; existing transforms untouched in behaviour).
- `scripts/hosts/guards.js`: `skills` guard gains optional `prefix` (default `skills`; existing hosts unaffected).
- `scripts/hosts/build_host.test.js`: OpenCode contract tests (synthetic through the real host.json, real-repo shape, determinism).
- `scripts/hosts/transforms.test.js`: unit tests for the three new transforms + array frontmatter rendering.
- `.github/workflows/hosts.yml`: `opencode` added to the build matrix; header comment updated. Existing entries preserved verbatim.
- `docs/contributing/host-branches.md`: OpenCode table row, install sketch, transform bullet (WP6 minimum).

No shared skill, command, agent, or runtime script source was modified. `git show --stat`: 8 files, 433 insertions, 12 deletions.

## 6. Host Architecture Changes

OpenCode joins the builder as a data-driven host — no builder pipeline changes to `build_host.js`. Transform chain (order matters):

1. `agentFrontmatter` — converts `agents/*.md` Claude frontmatter before the move.
2. `pluginRoot` (placeholder) — `<agentex-root>` → `<agentex-root>` in all `.md`.
3. `moveDirs` — `skills→.opencode/skills`, `agents→.opencode/agents`, `commands→.opencode/commands` (move, never copy: single discovery source, no dual registration — Phase 0 precedence finding).
4. `relocateRefs` (JS) — the three plugin-root-anchored runtime joins found by audit: `scaffold.js` sample-template joins, `secret_scan_core.js` relative require, `ci_gate.js` settings join.
5. `relocateRefs` (MD) — `<agentex-root>/skills/…` → `<agentex-root>/.opencode/skills/…` (and agents/commands analogues).
6. `askUser` — message (numbered questions with lettered options; then stop and wait for the reply) → `` `question` tool call ``.
7. `preamble` — `<agentex-root>` semantics + native-subagent dispatch note, on `.opencode/**` targets only.

Excludes mirror the other non-Claude hosts (`skills/browser-testing` — SKILL.md-less deprecated forwarder; `docs/contributing`). No `tag`: OpenCode has no store pinning a version. The `.claude-plugin/plugin.json` manifest is kept inert in the tree so the scripts' version reads (`readPluginVersion`, CI preflight) keep working; OpenCode ignores it.

Guards: skills guard with `prefix: .opencode/skills` (name-matches-folder, ≤64 chars; no description cap — V2 has none); `forbiddenText` for `<agentex-root>`, message (numbered questions with lettered options; then stop and wait for the reply), unrelocated `<agentex-root>/skills/` (scoped to `.opencode`), and a `tools:` frontmatter key in agents (the silent-skip failure class); `forbiddenPaths` for root `skills`/`agents`/`commands`; manifest required-fields guard.

## 7. Agent Transformation Details

`agentFrontmatter`: keeps `name` (fallback: filename) and `description` (missing description fails the build loudly); drops `tools:`; adds `mode: subagent` and ordered `permissions` (common policy from `host.json` + per-agent extras). Bodies preserved byte-for-byte — all `{{SESSION}}`/`{{TEST_SPEC}}`/… placeholders intact (test-asserted).

Common least-privilege policy (appended after OpenCode's base policy; last-match-wins): `question * deny` (executors defer, never ask), `subagent * deny` (no nesting), `browser * deny` (no desktop-browser namespace; `playwright-cli` via shell is the driver), `edit * deny` + `edit executions/** allow` (app source and specs unreachable), `read` denies for `**/.env`, `**/.env.*`, `**/*.pem|*.key|*.pfx`, `**/id_rsa*`, `test/.auth/**`, plus shell denies for `git push *`, `git reset --hard*`, `git clean*`, `rm *`, `Remove-Item *`, `rmdir *`, `playwright-cli *close-all*/*kill-all*`, and destructive `adb`/`xcrun simctl` verbs. Per-agent: `qa-executor` and `api-executor` also deny shell `curl *`/`sqlcmd *` (their runners internalise HTTP/SQL — verified in each agent body); `mobile-qa-executor` keeps `curl` (documented Appium REST path) and denies `sqlcmd *`.

## 8. Skill and Command Generation Results

Generated `opencode` tree (198 files, dry build): `.opencode/skills/` — 17 `SKILL.md` (api-integration, ask-kb, azure-integration, browser-driver, bug-report, db-integration, define-flow, endpoint-testing, extent-report, mobile-testing, optimize-login, swagger-import, task-estimation, test-design, test-execution, tracker-ops, ui-check) with references/scripts/templates intact; `.opencode/commands/` — all 11, bodies and `$ARGUMENTS` preserved verbatim; `.opencode/agents/` — 3 converted executors. Root `skills/`/`agents/`/`commands/` absent (moved). Live smoke on the exported artifact (§10) confirmed OpenCode registers exactly these.

## 9. Security Review

- Secret reads denied at the agent layer (`.env*`, key material, `test/.auth/**` saved logins); the deterministic runners/scripts still resolve secrets from the environment themselves (unchanged design — agent `read` denies do not affect subprocess reads by bundled scripts).
- Writes confined to `executions/**` for executors; `git push`/`reset --hard`/`clean` denied; browser session mass-kill (`close-all`/`kill-all`) denied; destructive device verbs denied.
- **Known residual (Phase 2, documented not claimed):** agent-level `shell` is broad (`*` from OpenCode's base policy) narrowed only by the deny list above. The deny-by-default *project* permission configuration (allowlist prompting for `curl`/`sqlcmd`/`az`, `external_directory` gating) is Phase 2 scope per §4.5 of the brief and is not yet shipped. `settings.example.json` (Claude format) still ships in the tree, inert on OpenCode, pending Phase 2 replacement.
- No secret values were handled or printed during implementation; smoke-server passwords were ephemeral and are redacted from all records.

## 10. Build and Test Results

Executed in the working copy (Node v26.13.1 local; CI pins Node 20):

- `node scripts/hosts/transforms.test.js` — **21 passed** (incl. 4 new tests).
- `node scripts/hosts/guards.test.js` — **7 passed**.
- `node scripts/hosts/build_host.test.js` (post-commit) — **24 passed**, including: every host in `hosts/` builds from HEAD with zero findings; OpenCode shape (17 skills/11 commands/3 agents, placeholders eliminated, joins relocated); determinism (same source → identical tree hash); synthetic repo through the real `host.json`.
- Dry builds of all five hosts (`build_host.js --host <h>`, no push): claude (210 files), codex (208), copilot (198), devin (197), opencode (198) — all `ok:true`, `findings:[]`.
- **Live OpenCode smoke on the generated artifact**: exported the built `opencode` tree, installed `.opencode/` into a clean temp project, served with OpenCode v2.5.1. Registry after location boot (~3s; first poll during async boot returned empty — documented race): **17 skills, 11 commands, 3 agents** (`mode: subagent`, question-deny and executions-edit-allow present, curl-deny only where designed), **zero** `agent file skipped` warnings (contrast Phase 0 verbatim agents).
- `node --check` clean on all modified JS. No typecheck/lint tooling exists in this repo (no package.json/tsconfig) — N/A, noted honestly.
- Full suite `node scripts/run-tests.js` (pre-commit run): **81 passed, 7 failed, 4 skipped (92)**. See §11.

## 11. Existing Host Regression Results

- Codex/Copilot/Devin dry builds report `changed:false` against their published branch heads — our `main` changes do not alter their trees at all (all touched paths are excluded from those hosts).
- Claude host builds clean (210 files; content changes only because `main` docs/hosts changed — expected `store` flow-through).
- All pre-existing host-builder tests pass unchanged (24/24 includes every prior claude/codex/copilot/devin assertion).
- The 6 non-host full-suite failures are **pre-existing and environment-caused**, proven by executing the identical test files on the unmodified baseline (stash → run → restore): `git_plumbing` (1 fail, odd-names/`-z` on Windows), `precommit_hook` (4 fails, `sh ENOENT` — no `sh` on this Windows host), `secret_scan` (1), `browser_bridge` (1), `dev/e2e/harness` (1, SIGTERM semantics). `login_state` failed once under parallel full-suite load but passes standalone both on baseline and with Phase 1 changes (26/26) — parallel flake, unrelated. 4 e2e files skip (playwright not installed; installing was out of scope). CI (ubuntu, Node 20) is the suite's reference environment.

## 12. Remaining Issues

1. Pre-existing Windows-environment failures above (baseline-identical; not Phase 1 regressions).
2. Project-level deny-by-default permissions + `$agentex:init-test` scaffolding on OpenCode (`AGENTS.md`, `.claude/settings.json` references in command text, `settings.example.json`) — Phase 2 by design; command bodies still mention Claude-era paths until then.
3. VS Code **TUI** rendering (question prompts in the terminal UI) not manually driven in Phase 1 — mechanisms proven via API/headless in Phase 0 + artifact smoke here; a 2-minute manual TUI check belongs to certification.
4. Live browser/mobile/API runs against the generated tree not executed (missing `playwright-cli`/`appium` CLIs; installation explicitly out of scope §4.7).
5. `self_update.js` and `ci_gate.js` still contain Claude-specific mechanics inside the generated tree (inert unless invoked on OpenCode) — Phase 2/3 replacements, per brief §4.1–4.2.

## 13. Phase 2 Prerequisites

- Permissions translation (`settings.example.json` → OpenCode ordered rules, agent-scoped) and deny-by-default project hardening (§9 residual).
- Scaffold migration: `AGENTS.md` bullet (scaffold.js/migration 06), `$agentex:init-test` command text (`.claude/settings.json` → `opencode.jsonc`), full installation documentation.
- Certification assets: `playwright-cli` present to run one sequential spec + one parallel run + one `api:` step on the generated tree; manual VS Code TUI smoke.
- Decide CLI-gate spawn replacement (`opencode run`) and self-update replacement (`opencode plugin update` / git pull) designs.

## 14. Git Status and Commit Information

- Working copy branch: `main` (isolated clone; never pushed).
- Implementation commit: `02b2dc9` — `feat(hosts): native OpenCode V2 host (WP1-WP6)`, parent `5677a10`, 8 files (+433/−12). Amended once during validation to fix a test-side path assertion (builder output was correct; findings were clean).
- This report is committed separately on top; working tree clean after.
- Original repository: untouched at `5677a10`, clean status verified at end.

## 15. Final Verdict

**PASS WITH LIMITATIONS** — Phase 1 scope (WP1–WP6) is complete and validated: OpenCode host generation, agent conversion, native layout, placeholder elimination, build integration, contract tests, and minimal docs, with Claude/Codex/Copilot/Devin generation regression-free. Limitations are the baseline-proven Windows test-environment failures (§11), the explicitly out-of-scope Phase 2 items (§12.2, §12.5), and the pending manual TUI/browser certification (§12.3–12.4). Phase 2 not started.
