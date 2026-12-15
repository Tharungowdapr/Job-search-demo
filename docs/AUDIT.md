# Repository audit (Phase 0)

Audit date: 2026-12-15

## Current system

- Runtime: Node.js native HTTP server and static HTML/CSS/JavaScript; this is not React, Vite, or Tailwind.
- Persistence: browser storage plus a local JSON workspace and resume files under ignored `data/`.
- Discovery: public Remotive/Arbeitnow feeds and configured Greenhouse/Lever boards; Google Jobs and LinkedIn are browser search links only.
- Model providers: Ollama and Groq controls are preferences only; no inference requests or key vault are wired.
- Applying: visible Playwright form preparation for supported Greenhouse/Lever pages. Each application has a separate user review and submit approval gate. Unknown required answers, CAPTCHA/MFA, and unsupported forms pause.
- Email: optional Gmail read-only browser token flow; no background mail service.
- Scheduling: local in-process timer; it runs only while the local server is running.
- Deployment/auth: local loopback server, no user authentication, hosted deployment, MCP client, queue worker, or hosted cron.

## Risks and actions

- Replaced personal profile defaults in the current source tree with blank values; reviewed current tracked files for common credential patterns. `.env`, `data/`, and dependencies are ignored.
- The previously pushed initial Git commit contains personal profile information. This audit does not rewrite published history; removing historical data requires a coordinated history rewrite and credential/session review.
- Google OAuth client ID is a public identifier, not a client secret. Keep it in local ignored `.env`; do not add a client secret to this browser app.
- Upgraded `pdfjs-dist` to 6.5.438 after the prior version was identified with a high severity advisory. Confirm with `npm audit` for the installed dependency tree.
- CSP remains enabled and restricts scripts, connections, frames, forms, and embedding. No inline styles or event handlers were found in `index.html`.
- Localhost has no authentication. Keep the server bound to loopback and do not expose it to a LAN or public network.
- Do not scrape LinkedIn, Naukri, Indeed, or Glassdoor. Use supported public feeds, official APIs, or user-provided links/imports.

## Phase order

1. Phase 0: audit, safe defaults, developer setup, baseline checks.
2. Phase 1: evidence-backed profile/resume model and persistence.
3. Phase 2: local/cloud model provider interface and secure secrets.
4. Phase 3: source adapters, ranking, diagnostics, and repeatable worker command.
5. Phase 4: provider settings and key handling.
6. Phase 5: job digest and explicit selection/approval.
7. Phase 6: application worker behind per-application approval and supported-site limits.
8. Phase 7: user-facing review and accessibility improvements.
9. Phase 8: optional connectors using official interfaces and explicit scopes.
10. Phase 9: opt-in deployment, authentication, monitoring, and operations.

## Phase 0 exit checks

- Run `npm test`, `npm run lint`, and `npm audit`.
- Verify the setup instructions from a clean clone and confirm generated data and `.env` remain ignored.
- Review `git diff --check` and the staged diff before committing.
