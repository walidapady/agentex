# AgenTeX on OpenCode — generated branch

This branch is generated from `main` by `scripts/hosts/build_host.js`
(`hosts/opencode/host.json`). Do not edit it by hand — change `main` instead.

> **Status: publication enabled.** This branch is built, guarded, and pushed
> by CI on every push to `main`, like the other host branches (no tag —
> OpenCode has no store pinning a version). Use a local build of `main` and
> the `--export` workflow below, or clone this branch and copy/symlink its
> `.opencode/` tree.
>
> **Certification status (live-verified on OpenCode):** sequential headed
> browser execution with checkpoints and evidence; parallel subagent
> dispatch/merge; cataloged API execution; single-file intake (missing and
> unsupported files BLOCKED with no side effects); native `/init-test`
> (scaffold into `AGENTS.md` + Setup Wizard completion). Implemented but not
> yet live-certified: tracker flows, mobile, ui-check, kb steps, and
> define-flow. Not every AgenTeX feature is certified — see the known
> limitations below.

## Installation

**Preferred: export from a local AgenTeX checkout.** From the checkout root,
point the host builder at the (already existing) project under test:

```bash
node scripts/hosts/build_host.js --host opencode --export <project-dir>
# preview only — classify and report, write nothing:
node scripts/hosts/build_host.js --host opencode --export <project-dir> --dry-run
```

This writes **only** the generated `.opencode/` subtree into `<project-dir>` —
no manual copying, no global OpenCode configuration touched, no commit made.
It is idempotent and safe to re-run (re-running is how a project updates):
identical files are skipped, differing generated files are overwritten and
reported as `updated`, files under `.opencode/` that AgenTeX did not generate
(your own skills, agents, commands, `opencode.jsonc`) are preserved untouched
and reported as `preserved`, and nothing is ever deleted. If any destination
conflicts (e.g. a directory or symlink sits where a generated file belongs),
the export refuses before writing anything.

The export builds from the checkout's committed `HEAD` by default — the same
source the branch builder publishes — so uncommitted working-tree changes are
not included; pass `--source <ref>` to export a specific commit instead.
(`--export` is a local materialisation of the same guarded tree CI publishes;
exporting itself publishes nothing.)

**Fallback:** copy or symlink this branch's **`.opencode/` directory alone**
into the project under test. The tree is self-contained — runtime scripts,
templates, sample specs, references, docs, and the plugin manifest all live
under `.opencode/`:

```text
.opencode/
├── skills/      17 skills (SKILL.md + references/ + scripts/ + templates/)
├── agents/      qa-executor, api-executor, mobile-qa-executor (OpenCode V2 frontmatter)
├── commands/    11 slash commands ($ARGUMENTS behaviour unchanged)
├── scripts/     deterministic Node runners + lib (scaffold, wizard, secret scan, tracker layer)
├── templates/   project/environment templates      test/   sample suites
├── references/  tracker board references           docs/   project docs
└── .claude-plugin/plugin.json   inert manifest (scripts read the version from it)
```

OpenCode discovers skills, agents, and commands from `.opencode/` natively.
Register each skill from **exactly one** source: do not also point a `skills`
config entry at this tree's skills — config-path sources outrank project
`.opencode/skills`, so the same skill ID registered twice resolves by source
order, not by intent. Nothing outside `.opencode/` (this file, `README.md`)
is part of the install.

## Behaviour notes

- Bundled-script paths in skill/command/agent text use the literal
  `<agentex-root>` placeholder, meaning the **project root** (the folder
  containing `.opencode/`). Resolve it to an absolute path before running any
  script it names; everything it references lives under
  `<agentex-root>/.opencode/…`.
- Consolidated user questions use OpenCode's `question` tool.
- Executors run as native subagents (`mode: subagent`) with least-privilege
  permissions: they never ask questions, never nest subagents, cannot use the
  `edit` tool outside `executions/`, and the `read` tool is denied secret
  material (`.env*`, key files, `.ssh/`, `.aws/`, `.kube/`, saved logins).
  **Shell execution is not sandboxed by these rules** — a shell command can
  read files the `read` tool denies; the deterministic runners resolve
  secrets from the environment themselves, by design. Project-level
  deny-by-default permission hardening is a later phase; treat executor
  sessions accordingly.

## Known limitations (Phase 2 scope — not yet supported on OpenCode)

- `/init-test` is OpenCode-native: the executions guidance bullet goes to
  `AGENTS.md` (append-only, duplicates skipped), and the permissions reminder
  points at `.opencode/templates/opencode.jsonc.example` — copy its rules into
  your project's `opencode.jsonc` (or `.opencode/opencode.jsonc`) and adjust;
  AgenTeX never applies it or changes OpenCode configuration itself. One
  deferred follow-up: `/update-agentex` migration 06 still targets `CLAUDE.md`
  for the same bullet (separate change, not part of initialization).
- `ci_gate.js` (in `skills/test-execution/scripts/`) loads and preflights on
  OpenCode, but its headless-session spawn is Claude-specific
  (`claude --bare …`) and unsupported here until the Phase 2 spawn replacement.
- `self_update.js` and the optional pre-commit secret-scan hook assume a
  Claude marketplace/cache install. The scanner itself
  (`.opencode/scripts/secret_scan.js`) works when run manually; the hook's
  plugin discovery does not find an OpenCode install and fails open with a
  loud line (by its documented design) until Phase 2.
- When a user rejects a native OpenCode shell-permission request during
  `/init-test`'s prerequisite installation, the agent turn may terminate
  immediately without producing its final user-facing status report
  (reproduced in live testing). The safety behavior is unaffected: the
  rejected command does not execute, AgenTeX does not retry through another
  route or bypass the denial, and no later installation step runs. The
  limitation concerns reporting only, not installation safety.

## Prerequisites

- OpenCode V2 with a configured provider/model.
- Node.js 20+ and git.
- Per feature, in the project under test (same as on Claude Code):
  `@playwright/cli` + a browser binary (browser steps), Appium + a platform
  driver (mobile), `sqlcmd` (DB steps), Azure CLI (Azure resource skill only).
  For the browser pair, `/init-test` checks Node.js, `@playwright/cli`, and
  Chromium after the Setup Wizard and — only after one explicit approval
  question naming the exact commands and files involved — installs just the
  missing pieces project-locally (your detected package manager; never a
  silent switch), then re-checks before calling the environment ready.
  Declining the approval question, or an installation that fails, stops
  there with the exact status reported. (Exception: rejecting the native
  shell-permission prompt may end the turn without that final report — see
  Known limitations above; nothing is installed in that case either.)

Full installation documentation lives on `main` (the OpenCode section of
`docs/getting-started.md`).
