---
name: execute-test
description: "Execute tests against a target, a named suite folder (e.g. suite3/), or a single spec file (e.g. test/authentication/AUTH-001/test.md). Sequential (human-in-the-loop) by default; say \"parallel\" for an autonomous run."
disable-model-invocation: true
---

> **AgenTeX on OpenAI Codex.** `<agentex-root>` stands for this plugin's install folder: `../..` from the folder this file is in. Resolve it to an absolute path before you run or read anything that uses it. When a step says to dispatch a bundled agent (`qa-executor`, `api-executor`, `mobile-qa-executor`), spawn a native subagent and give it the body of `<agentex-root>/references/agents/<name>.md` as its instructions, plus the values this file says to inject. Steps that reach the network (`curl`, `az`, `sqlcmd`, `playwright-cli` on a remote site, the tracker scripts) need network access: if the sandbox blocks one, ask the user to approve it; never skip the step or report it as passed.

Use the **test-execution** skill to test the target described below. It routes each spec step
to its driver (browser, `api:`, `db:`, `kb:`, `ui-check:`); a spec with no browser steps runs
without a browser.

Target / scope: (the argument text the user typed after the command's name)

**Single spec file (if a `.md` path is named) — takes precedence over every other scope form:**
- If any argument token ends in `.md` (case-insensitive; `/` or `\` separators; surrounding quotes stripped) —
  e.g. `test/authentication/AUTH-001/test.md` — the scope is that file, whatever else the arguments say: (a token
  containing `://` is a URL, never a local file path, even when it ends in `.md`)
  a suite folder, a URL, or the default suite never widens it, and a URL named alongside it is not a second
  target (the run's target comes from the file's header or the environment, as usual). Resolve a relative
  path against the project root; use an absolute path as given. One `.md` path runs ONLY that file; several
  `.md` paths run only those files, nothing else.
- **Intake, before anything is initialised or run:** the named path must be an existing regular file, and
  the file must be an AgenTeX spec (supported shapes and the blocked unsupported shape are defined in the
  test-execution skill's `spec-format` reference — read it when a file is named). If the file is missing,
  is not a regular file, or is an unsupported format, STOP — **BLOCKED** — and report the exact path as
  given (plus the resolved absolute path), naming the missing file or the unsupported format. Run no
  `init_run.js`, open no browser, execute no step, and never substitute a similar-looking file or invent,
  merge, or rewrite test steps to make the file runnable. (Evidence for a missing path: `spec_drivers.js`
  on it exits 2 with `not found: <path>`.)
- A named file suppresses all seeding: never create/seed a suite folder for it, and never run the
  "Before running" scaffold below because of it — even when `test/` holds no specs.
- Mode, environment, and driver rules are unchanged (the skill resolves them for the named file exactly
  as for any spec; a `Drivers: mobile` file stays BLOCKED with the `$agentex:execute-mobile-test` redirect).
  In CI mode the same path is the scope (`ci_gate.js --spec` form).

**Suite folder (if named in the arguments, and no single spec file above):**
- The arguments may name a suite folder, e.g. `suite3/`, `test/suite3/`, or "run suite3".
  Resolve a bare name like `suite3/` to `./test/suite3/`. Run ONLY the spec files in that
  folder (one `qa-executor` / session per file in parallel mode).
- If the named suite folder doesn't exist yet, create it and seed it with a starter spec
  copied from `<agentex-root>/test/suite1/`, tell the user to adapt it, then continue.
- If no suite is named, use the specs the user points at, or default to `./test/suite1/`.

**Environment (if named in the arguments):**
- "on uat" / "env uat" selects `environments/uat.json` as the active environment;
  otherwise the project's `defaultEnvironment` applies. A legacy project (no `config/project.json`,
  no `environments/`) uses the URL the user gave; with none, CI mode leaves the target to
  `ci_preflight.js`, and any other mode stops before running anything and says
  "give the URL, or run `$agentex:update-agentex`". Never read `.env`.
  An environment with no file is an error — list `environments/` and stop.

**Before running:**
- Never scaffold when a single spec file is named above — that scope is already settled (and a missing
  named file is BLOCKED at intake, never a cue to seed samples).
- If the current project has no `test/` directory (or it has no spec files), scaffold a
  starting point first — run the same steps as `$agentex:init-test` (copy the bundled samples from
  `<agentex-root>/test/suite1/` into `./test/suite1/` and ensure `./executions/`
  exists), tell the user they're editable examples, then continue.
- If `test/` already has the user's own specs, skip the scaffold and use theirs.

**CI mode (if the arguments contain the `ci` token):**
- This is a headless pipeline run (normally spawned by the bundled `ci_gate.js` with
  `AGENTEX_CI=1` set): use **parallel**-mode orchestration with ZERO user interaction —
  no checkpoints, no questions, no tracker writes.
- Read `<agentex-root>/skills/test-execution/references/procedures/ci-run.md` FIRST — it carries
  the hard rules (NEEDS-USER → BLOCKED with the named question, captcha/OTP → BLOCKED,
  always generate `extent-report.html`, and the deterministic `write_verdict.js` step at the end
  of MERGE).
- The scope token `all` means every spec file under `test/`.

- If no mode is stated, use **sequential** mode (stop at each checkpoint for approval).
- If the request says parallel / fast / regression / autonomous, use **parallel** mode and
  dispatch one `qa-executor` subagent per test file.
- When the run's drivers include browser, read `<agentex-root>/skills/browser-driver/SKILL.md`
  before the first browser action.
