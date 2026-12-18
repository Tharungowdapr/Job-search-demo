# Audit 2

## What changed in these rounds

- Matching engine: location, region, pay, role, and seniority checks with unit tests (`tests/core-match.test.mjs`).
- Profile: region cards, title keywords, avoid-list, abroad options, and safe defaults for old profiles.
- Autostart: Windows task status/enable/disable/repair routes with mocked tests (`tests/autostart.test.mjs`).
- Today: overview cards, funnel, range switcher, Find jobs now menu, progress text, Cancel.
- Server and daemon now load `.env` through `config/load-env.mjs`.
- MCP connect returns `status: "redirect"` and `authUrl` when sign-in is needed.

## Still stubbed or partial

- Full per-region matching is not yet used by the live scan filter (`sources/scanner.mjs` still uses the older matcher).
- Aggregator providers (Adzuna/Jooble) are not added.
- Live apply runner and per-application screenshots are not complete.
- XSS sweep is not complete.
- CI job for the full test suite is not added.
- Windows toast notifications are not complete.

## Evidence run

- `node --test`: 244 pass, 0 fail.
- `npm run lint`: 0 errors, 1 existing warning.
- `npx tsc --noEmit`: clean.
- `node scripts/smoke.mjs`: `SMOKE OK`.
- `node scripts/probe-mcp.mjs`: results in `docs/CONNECTIONS.md`.
