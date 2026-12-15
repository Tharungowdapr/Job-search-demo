# Repository audit (Phase 0)

Audit date: 2026-12-15

## Current system

- Runtime: Node.js native HTTP server and static HTML/CSS/JavaScript; this is not React, Vite, or Tailwind.
- Entrypoints: `server.mjs` (API/static host), `open-northstar.cmd` and `start.ps1` (Windows startup), `app.js` (browser UI).
- Environment: `PORT` and optional public `GMAIL_CLIENT_ID`; `.env.example` documents both. No client secret is used.
- Persistence: browser storage plus a local JSON workspace and resume files under ignored `data/`.
- Features: local workspace/profile — working; structured profile contract/API — partial; PDF/DOCX fact extraction — partial (no OCR); job feeds — working for configured feeds; Google Jobs/LinkedIn — browser links only; eight model providers use a local router and encrypted key vault; supported ATS form preparation/submission — partial and approval-gated; Gmail read-only tracking — partial; local scheduling — partial (process timer only); MCP connectors, hosted deployment/auth — not implemented.
- Model providers: Ollama, Groq, OpenAI, Anthropic, Gemini, OpenRouter, Mistral, and Cerebras have adapters, Settings key controls, connection tests, and ordered fallback routes. Application answer drafts use only confirmed, cited profile facts; they remain editable and separate until selected. Live provider and employer-form testing still needs user setup.
- Applying: visible Playwright form preparation for supported Greenhouse/Lever/Ashby pages. Each application has a separate user review and submit approval gate. Unknown required answers, CAPTCHA/MFA, and unsupported forms pause. SmartRecruiters remains discovery-only pending review of candidate-facing automation permissions.
- Email: optional Gmail read-only browser token flow; no background mail service.
- Scheduling: local in-process timer; it runs only while the local server is running.
- Deployment/auth: local loopback server, no user authentication, hosted deployment, MCP client, queue worker, or hosted cron.

## Risks and actions

- Replaced personal profile defaults in the current source tree with blank values; reviewed current tracked files for common credential patterns. `.env`, `data/`, and dependencies are ignored.
- No credential pattern was found in current tracked files. Gitleaks and TruffleHog are not installed, so history scanning was not performed. The previously pushed initial Git commit contains personal profile information. This audit does not rewrite published history; removing historical data requires a coordinated history rewrite and credential/session review.
- Google OAuth client ID is a public identifier, not a client secret. Keep it in local ignored `.env`; do not add a client secret to this browser app.
- Upgraded `pdfjs-dist` to 6.5.438 after the prior version was identified with a high severity advisory. Confirm with `npm audit` for the installed dependency tree.
- CSP remains enabled and restricts scripts, connections, frames, forms, and embedding. No inline styles or event handlers were found in `index.html`.
- Localhost has no authentication. Keep the server bound to loopback and do not expose it to a LAN or public network.
- Do not scrape LinkedIn, Naukri, Indeed, or Glassdoor. Use supported public feeds, official APIs, or user-provided links/imports.

## Maintenance findings

- No TODO/FIXME markers were found. Remaining `console.log` statements were replaced with structured server events.
- No committed build output or `node_modules` directory was found. `.env`, local workspace data, and installed dependencies are ignored.
- The dependency audit is clean after the PDF.js update. ESLint, Prettier (new modules/tests/docs), and Node's built-in test runner are configured.
- A `worker-once` command is not present because the queue worker belongs to Phase 3; deployment, MCP, and authentication work are not part of this increment.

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
