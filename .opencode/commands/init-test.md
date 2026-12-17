---
description: Initialize AgenTeX in the current project — scaffold a sample test suite, config/project.json, environments/qc.json, the executions output folder, a keys-only .env file, and AGENTS.md guidance.
---

> **AgenTeX on OpenCode.** `<agentex-root>` stands for the project root — the folder containing `.opencode/`: `../..` from the folder this file is in. The self-contained install tree (scripts, templates, samples) lives under `<agentex-root>/.opencode/`. Resolve it to an absolute path before you run or read anything that uses it. When a step says to dispatch a bundled agent (`qa-executor`, `api-executor`, `mobile-qa-executor`), start it with the `subagent` tool — the definitions are native agents in `<agentex-root>/.opencode/agents/`.

Initialize **AgenTeX** in the current project so the user has a working starting point.
Do these steps, then report what was created:

1. **Run the scaffolding script** from the project root:

   ```
   node "<agentex-root>/.opencode/scripts/init.js"
   ```

   It performs the whole file scaffold in one call, idempotently — existing files are
   never overwritten, `AGENTS.md`/`.gitignore` are append-only:
   - sample specs → `./test/suite1/` + `./test/README.md` (skipped entirely if the user
     already has their own specs under `./test/`)
   - `./executions/` output folder (no timestamped run folder — that happens at run time)
   - `./config/project.json` — project settings (Azure org/project, default environment, login mode)
   - `./environments/qc.json` — sample environment (portal URL, defaults, test users, db/api targets); copied only when `./environments/` has no environment files yet, and the wizard reconciles it to the name the user actually chooses
   - keys-only secrets `./.env` (PAT, DB password, API token, KB key) from the plugin's `.env.example` (every value left empty) and, in `.gitignore`, entries for everything that holds a live credential — `.env`, `test/.auth/` (saved login sessions) and `.playwright-cli/` (browser scratch profile)
   - `./integration/` with `sample_api.json` + `sample_db.json`
   - the `executions/` guidance bullet in `AGENTS.md`

   Relay its `[created]`/`[skipped]` summary to the user. If `node` is missing, tell the
   user to install Node.js first (playwright-cli needs it anyway) instead of replicating
   the steps by hand.

2. **Launch the Setup Wizard** to guide the user through filling in their project config:

   ```
   node "<agentex-root>/.opencode/scripts/wizard/server.js"
   ```

   Run it from the project root, like step 1, and pass no path: the wizard writes the
   config into the current folder (it refuses, exit 1, when that folder is the plugin itself).

   This starts a local web server and opens the browser automatically at
   `http://127.0.0.1:7373/setup`. The wizard is bilingual: it opens in Arabic and carries
   an EN/ع toggle in its header. If the user has been writing to you in English, add
   `--lang=en` to the command above and it opens in English instead.

   Tell the user — in the language they have been using with you — that the Setup Wizard
   is now open in their browser, that they should fill in their project data in order,
   and that the files are saved for them automatically.

   Wait silently for the wizard to complete. The server shuts itself down once the user
   saves and closes the wizard (the browser calls `/api/done`). You will see:
   `[setup-wizard] ✅ Done. Closing server.`
   in the terminal output when it finishes.

   **File / paste import:** the wizard extracts data from pasted text and uploaded
   text files (`.md`, `.txt`, `.env`, …) entirely on its own. Binary files (PDF/Word)
   are rejected with a clear message in the UI — no action needed from you.

   **If the wizard is already complete (user skipped it or ran `/init-test` again):**
   skip this step entirely.

3. **Integration catalog** — tell the user the files in `./integration/` define the ONLY
   API calls / DB queries test steps can execute (`api:`/`db:` steps in specs) and to
   replace the samples with their own services.
4. **Permissions reminder** — remind the user to add the OpenCode permission rules from
   `<agentex-root>/.opencode/templates/opencode.jsonc.example` into their project's `opencode.jsonc`
   (or `.opencode/opencode.jsonc`) if they haven't already. The example is a starting point to copy
   and adjust — AgenTeX does not apply it or change OpenCode configuration itself.
5. **Playwright preflight — interactive prerequisite setup (OpenCode).** After the
   Setup Wizard above has completed — or was skipped because it was already done on a
   re-run — set up the browser prerequisites: detect the package manager, check what
   is present, then install only what is missing and only after explicit approval.

   Detect the project's package manager (project root only), in this order:
   (1) the `packageManager` field of `package.json` (the name before `@`, e.g.
   `pnpm@9` → pnpm); (2) a lockfile — `pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn,
   `bun.lockb`/`bun.lock` → bun, `package-lock.json` → npm; (3) npm, only when neither
   of the above indicates another manager. Check the detected manager's executable
   (`<manager> --version`). If it is unavailable or fails, stop: report the detected
   manager and that its executable is missing, install nothing, and never silently
   switch to another manager (never fall back to npm). If the detected manager is not one of npm/pnpm/yarn/bun, or several different lockfiles are present with no `packageManager` field to settle it, stop and report that instead of guessing or installing. For Yarn specifically, read the
   major version from that same `--version` output (1.x = Classic, 2+ = Berry) to choose the browser
   command below; if Yarn executes successfully but its major version cannot be determined
   reliably, stop before the approval question — do not guess whether the project uses Yarn
   Classic or Yarn Berry — and report that the Yarn major version could not be determined from the
   `<manager> --version` output, asking the user to confirm whether the project uses
   Yarn Classic (1.x) or Yarn Berry (2+) — or to fix the Yarn installation — before
   re-running `/init-test`.

   Then run, from the project root:

   ```
   node "<agentex-root>/.opencode/skills/test-execution/scripts/preflight.js" --needs browser --manager <detected-manager>
   ```

   It prints one JSON line. Judge readiness from three fields: `node` (Node 20+),
   `playwright-cli` (`@playwright/cli`), and `chromium` (a Chromium binary in the
   Playwright browsers cache — `browser` ok alone is not enough: Firefox/WebKit do not
   count as Chromium). Passing `--manager <detected-manager>` makes the `playwright-cli` probe verify the locally installed CLI directly (from the project's `node_modules/.bin`, or Yarn's exec on a Plug'n'Play install) instead of invoking npm/npx, so the check works the same for npm, pnpm, Yarn, and Bun projects and never downloads anything. Then:

   - **Node missing or below the minimum** (the `node` command is unavailable, so
     preflight cannot even run, or `node.ok` is false): stop this setup flow at once —
     ask no install question, run no install commands, and report that Node.js 20+ must
     be installed first. Never claim the environment is ready, and never install Node.js
     for them.
   - **All three pass**: ask nothing and install nothing. Report that Node.js,
     `@playwright/cli`, and Chromium are all present, then continue with step 6.
   - **Only `@playwright/cli` and/or Chromium missing**: continue below. Install
     nothing yet.

   If a dependency is missing, ask **one** question with the `question` tool — one
   consolidated approval question, not a series of asks — showing all of: the current
   prerequisite status (Node version/result, `@playwright/cli` present or missing,
   Chromium present or missing); the detected package manager and how it was detected;
   the missing dependencies only; the exact commands that would run, in order; the
   files/directories that would be created or changed (`package.json` and the lockfile,
   created if absent, plus `node_modules/` in the project root); and Chromium's cache
   location outside the project (`chromium.dir` from preflight — the
   `PLAYWRIGHT_BROWSERS_PATH` directory when set, else the platform-default browsers
   cache). Exact commands by manager (project-local only — never global, never
   elevated): npm → `npm install -D @playwright/cli`, then
   `npx playwright-cli install-browser chromium`; pnpm → `pnpm add -D @playwright/cli`,
   then `pnpm exec playwright-cli install-browser chromium`; yarn →
   `yarn add -D @playwright/cli`, then `yarn playwright-cli install-browser chromium` on
   Yarn Classic 1.x or `yarn exec playwright-cli install-browser chromium` on Yarn
   Berry 2+ (use the major version your `<manager> --version` check reported);
   bun → `bun add -d @playwright/cli`, then `bunx playwright-cli install-browser chromium`.
   Show only the commands for the missing pieces (a present CLI needs no install
   command; a present Chromium needs no browser command). Only on an explicit approval
   in that question proceed; a decline, no answer, or any other response means AgenTeX initiates no installation
   into this project — end this setup flow, report exactly what is still missing, and
   never claim readiness. (The checks above only read project files, run the detected
   manager's `--version`, and run preflight probes; none of them installs anything
   into this project.) On approval, note that
   OpenCode's native shell permission check is a separate, independent second gate:
   approval here does not bypass it. If the user declines a shell-permission prompt, the
   tool call is aborted — do not treat that abort as the end of your turn and do not end
   silently: stop the installation sequence immediately, run no further install command
   (in particular no browser installation and no retry with another package manager), and
   send the final report described below as your next message before anything else.

   After explicit approval (and any shell-permission approval), run from the project
   root, in order: (1) the CLI install command, only if the CLI is missing; if it
   fails, stop — Chromium is not attempted — and report the failure plus any partial
   state (e.g. `node_modules/`, `package.json`, or the lockfile created or changed by
   the failed attempt); never retry with a different package manager. (2) The Chromium
   install command, only if Chromium is missing and only once the CLI is present —
   after a successful CLI install in
   this run, or immediately when the CLI was already present (if both CLI and
   Chromium were present, neither command runs); if it fails, stop and
   report the partial state (the CLI may now be installed). (3) Re-run the same
   preflight command. Report ready only when the re-run shows Node, `playwright-cli`,
   and `chromium` all passing; if any check still fails, report the exact failing
   check and the partial installation, and never claim the environment is ready.

   **Denied or failed installation commands:** whether a shell permission was declined/aborted
   or an approved install command simply failed, stop there — no retry, no manager switch,
   no browser installation after a failed CLI install — and finish with a clear final
   message to the user that: (a) states installation was not completed and names the
   command that was denied or failed; (b) says the project is **not ready for browser
   tests**; (c) reports any partial state exactly (e.g. CLI installed but Chromium not,
   or nothing installed); and (d) gives the exact next steps to continue later — re-run
   `/init-test` and approve (making sure the shell permission will be allowed), or run the
   commands shown in the approval question manually from the project root. Never claim
   success or readiness for a denied or failed install.

   Do not install Node.js itself, the `playwright` library package, or any optional
   integration, mobile (Appium), database, or other unrelated tooling in this step —
   `@playwright/cli` and Chromium only.
6. **Git readiness (optional)** — on first runs and re-runs alike. Run:

   ```
   node "<agentex-root>/.opencode/scripts/precommit_hook.js" status
   ```

   It prints one JSON line; branch on its `status`:
   - **`not-a-repo`** → say plainly that this folder is not a git repository yet, so the
     secret scan and the optional pre-commit hook are unavailable; `git init` first (see
     `<agentex-root>/.opencode/docs/putting-your-project-in-git.md`). Nothing else in
     `/init-test` is affected. Skip the rest of this step.
   - Otherwise, first run the on-demand scan of every tracked file:

     ```
     node "<agentex-root>/.opencode/scripts/secret_scan.js" --tracked
     ```

     Relay its result: the mode, each finding by file, line and key / field / label / remote
     **name only**, the skip counts, and any "value check skipped". **Never open, quote or
     reconstruct a flagged line or a secret value** — not even when asked to "show" it; the
     scan prints names only and so does your relay. Point to the docs section "Fixing
     findings" for each kind. Exit 1 is a leak to fix before committing or pushing; exit 2
     means the scan could not run (say so).
   - **`absent`** or **`stale`** → offer the hook in **one** question: it scans each commit's
     staged content, refuses a commit only for a real leak (warnings are shown, the commit
     proceeds), never overwrites an existing hook, and is turned off by deleting the file.
     Only after an explicit yes, run
     `node "<agentex-root>/.opencode/scripts/precommit_hook.js" install` and relay its result. A
     no, or no answer, means nothing is written — never install it by hand.
   - **`installed`** → one line saying the hook is in place.
   - **`foreign`** → an existing pre-commit hook (not AgenTeX's) is left untouched; report its
     path and point to the docs section "Calling the scan from an existing hook". Offer to
     show the snippet (`precommit_hook.js print`) if the user wants it.
   - **`shared-hooks-path`** → `core.hooksPath` points at a machine-wide hooks folder shared by
     every repository on this machine, so AgenTeX does not install there; point to the docs
     section "Calling the scan from an existing hook".

Finish by telling the user to edit the sample specs in `./test/suite1/` to match their app,
then run `/execute-test <url or scope>`. Also mention the Azure DevOps commands if they use
ADO: `/design-test <story-ids>` (create linked test cases from a story's ACs) and
`/estimate-story [ids]` / `/estimate-sprint` (estimate QA effort + create [Testing] tasks;
the first run proposes `config/estimation.json`) — all read the
`azure` block in `config/project.json` (legacy `AZURE_*` keys in `.env` still work).
