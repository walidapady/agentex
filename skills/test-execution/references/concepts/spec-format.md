# Concept: spec format

A spec is one markdown file under `test/<suite>/` — or, when the user names it directly
(`/agentex:execute-test test/authentication/AUTH-001/test.md`), a single `.md` file wherever it lives, run alone.
Conventions: `<agentex-root>/test/README.md` and the `<agentex-root>/test/suite1/` samples.

## Header (before the first `## ` heading)
| Line | Meaning |
|---|---|
| `Target: <url>` | The page under test. Required when the spec has browser steps; optional otherwise. |
| `Type: <text>` | Free text for the reader. Not machine-read. |
| `env: <name>` | Optional: run this spec against `environments/<name>.json`. |
| `Drivers: <list>` | Optional: the drivers this spec uses, e.g. `Drivers: api, db`. Authoritative when present. |

## Steps
- A numbered step with no prefix is a **browser** step (prose the browser-driver executes).
- A prefixed step goes to its driver: `api:` · `db:` · `kb:` · `ui-check:`. The prefix may follow a number (`2. api: …`), a `Step 4:` label, or a list bullet.
- `ui-check:` compares a live page, so it always implies `browser`.
- Mark a stateful chain in the spec ("stateful — run in order, in one session"). Its scenarios stay in one executor, in order.

## How the drivers of a spec are resolved (`spec_drivers.js`)
1. A `Drivers:` header wins.
2. Otherwise: `browser`, plus every prefix found in the steps. So every spec written before `Drivers:` existed resolves exactly as before.
3. Prefixes inside HTML comments or code fences do not count. `README.md` files and `.auth/` are skipped.
4. An unreadable spec resolves to `browser`, the strictest checks.

An API-only spec therefore declares `Drivers: api`: it needs no browser, no `Target:`, and no `portalUrl`.

A native-app spec declares `Drivers: mobile`. Test-execution never runs it: it is BLOCKED with "mobile specs run via /agentex:execute-mobile-test", locally and in CI (`ci_preflight.js` → `preflight-driver`). It is never run in a browser.

## Is this file an AgenTeX spec? (intake check for a directly named file)

Supported — runnable as written — when ANY of these holds:
- a header line before the first `## ` heading (`Target:` / `Drivers:` / `env:` / `Type:`), or
- a `## Scenarios` heading (matched case-insensitively), or
- an executable step list: numbered prose steps and/or prefixed steps (`api:` · `db:` · `kb:` · `ui-check:`)
  (legacy header-less specs keep working, exactly as `spec_drivers.js` resolves them).

Unsupported — BLOCKED at intake, before any run folder, browser action, or step; never "fixed up" by the
agent — when the file has a `## Test Steps` heading (matched case-insensitively) with no spec header
and no `## Scenarios`, whether or not an `## Expected Results` section follows — its steps and
expectations live in separate sections, which is not the AgenTeX spec shape — or when it has no
executable steps at all (e.g. a `README.md`). This unsupported shape takes precedence over the
executable-step-list shape above — numbered steps under a `## Test Steps` heading do not make it a spec.
Report it as an unsupported format, name the sections found, and give the fix:
rewrite it as an AgenTeX spec (header + `## Scenarios`, expectations inline with each step), or build the
spec live via `/agentex:define-flow-command`. Never invent, merge, or substitute test steps to bridge the formats, and
never silently run a different, similar-looking file instead.
