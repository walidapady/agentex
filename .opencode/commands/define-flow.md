---
description: "Define a test flow by doing it: an agent-led session that executes each step live as you define it, then saves a runnable spec. Usage: /define-flow [url] [on <env>] [existing-spec-path]. Pass an existing spec path to walk it through step by step and clarify it."
---

> **AgenTeX on OpenCode.** `<agentex-root>` stands for the project root — the folder containing `.opencode/`: `../..` from the folder this file is in. The self-contained install tree (scripts, templates, samples) lives under `<agentex-root>/.opencode/`. Resolve it to an absolute path before you run or read anything that uses it. When a step says to dispatch a bundled agent (`qa-executor`, `api-executor`, `mobile-qa-executor`), start it with the `subagent` tool — the definitions are native agents in `<agentex-root>/.opencode/agents/`.

Use the **define-flow** skill to run a guided definition session.

Arguments: $ARGUMENTS

**Mode (from the arguments):**
- If the arguments contain a path to an existing spec file (e.g. `test/suite1/checkout.md`),
  run the skill's **walkthrough mode** over that file.
- Otherwise, define a **new flow** from scratch.

**Target (if given in the arguments):**
- A URL in the arguments is the target under definition. If none is given, the target comes
  from the environment resolution below (or, in walkthrough mode, from the spec's Target
  line).

**Environment (if named in the arguments):**
- "on uat" / "env uat" selects `environments/uat.json` as the active environment; otherwise
  the project's `defaultEnvironment` applies. A legacy project (no `config/project.json`,
  no `environments/`) uses the URL the user gave; with none, stop before the session and say
  "give the URL, or run `/update-agentex`". Never read `.env`.
  An environment with no file is an error — list `environments/` and stop.

Then follow the skill: resolve target & environment per test-execution's environment rules,
read the skill's referenced `playwright-cli.md` (browser-driver) before the first browser action, and run the
session (SETUP → STEP LOOP → ASSEMBLE → VALIDATE). The session is one sitting, forward-only,
and driven by you, the main agent — never by a subagent.
