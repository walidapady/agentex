# AgenTeX on OpenCode — generated branch

This branch is generated from `main` by `scripts/hosts/build_host.js`
(`hosts/opencode/host.json`). Do not edit it by hand — change `main` instead.

## Layout (single authoritative discovery source)

```text
.opencode/
├── skills/      17 skills (SKILL.md + references/ + scripts/ + templates/)
├── agents/      qa-executor, api-executor, mobile-qa-executor (OpenCode V2 frontmatter)
└── commands/    11 slash commands ($ARGUMENTS behaviour unchanged)
scripts/         deterministic Node runners (scaffold, wizard, secret scan, tracker layer)
```

OpenCode discovers skills, agents, and commands from `.opencode/` natively.
Register each skill from **exactly one** source: do not also point a `skills`
config entry at this tree's skills — config-path sources outrank project
`.opencode/skills`, so the same skill ID registered twice resolves by source
order, not by intent.

## Behaviour notes

- Bundled-script paths in skill/command/agent text use the literal
  `<agentex-root>` placeholder. Resolve it to this folder's absolute path
  before running any script it names.
- Consolidated user questions use OpenCode's `question` tool.
- Executors run as native subagents (`mode: subagent`) with least-privilege
  permissions: they never ask questions, never nest subagents, never edit
  outside `executions/`, and never read `.env`, key material, or
  `test/.auth/` saved logins. Project-level permission hardening is a
  separate, later step — see `docs/configuration.md` on `main`.

## Prerequisites

- OpenCode V2 with a configured provider/model.
- Node.js 20+ and git.
- Per feature, in the project under test (same as on Claude Code):
  `@playwright/cli` + a browser binary (browser steps), Appium + a platform
  driver (mobile), `sqlcmd` (DB steps), Azure CLI (Azure resource skill only).

Full installation documentation lives on `main` (`docs/`, in the OpenCode
section once published).
