Phase 0 — Repository audit and safe defaults
Audited current stack, persistence, data sources, application flow, mail, scheduling, and deployment gaps.
Removed personal profile defaults from the current source tree; documented historical repository exposure without rewriting history.
Added local setup template, Node 22 requirement, lint/test tooling, regression tests, and dependency security update.
Validation: `npm test` passed (5 tests), `npm run lint` passed, `npm audit` found 0 vulnerabilities, and `git diff --check` passed.

Phase 1 — Profile and resume engine (complete)
Added a versioned profile schema, validated profile/history/restore APIs, fact provenance, and structured editing for skills, projects, experience, achievements, preferences, and work authorization.
Added tagged SDE/ML selection, completeness/format checks, cached single-column selectable-text PDF/DOCX exports, and editable cover letters capped at 180 words.
PDF/DOCX text is post-checked against profile facts; resume parsing stays local and suggestions require user confirmation.
Validation: 18 unit tests pass, including exported text provenance; ESLint, targeted Prettier, syntax checks, and npm audit pass.

Phase 2 — Relational data foundation (complete)
Added a shared SQLite/Neon-compatible SQL schema for companies, jobs, scores, digests, approvals, applications, audit history, outreach, model usage, encrypted-secret fields, connectors, settings, and parsed alerts.
Added a Drizzle-backed database opener: local Node SQLite by default, or Neon PostgreSQL when `DATABASE_URL` is configured; the legacy workspace JSON remains active until a separately validated migration.
Added idempotent schema creation, SQLite foreign-key/WAL setup, PostgreSQL transaction setup, environment documentation, and a database readiness command.
Validation: SQLite schema and uniqueness constraints are exercised by automated tests; full test, lint, format, and dependency checks recorded with this phase commit.

Phase 3 — Public job-source reliability (complete; Workable uses alert/manual fallback)
Added public Greenhouse, Lever, Ashby, and SmartRecruiters company-board adapters plus existing Remotive and Arbeitnow feeds behind a common source interface.
Added request timeouts, transient retry with jitter/Retry-After, ETag/Last-Modified caching, six-hour Remotive cache to respect its published request cadence, and per-host circuit breaking.
Wired supported ATS board identifiers into Settings, manual sync, search, local scheduled sync, and a lock-protected `make worker-once` CLI; verified public Ashby and SmartRecruiters endpoint contracts against vendor docs.
Validation: provider normalization, URL detection, public-only query, RSS/Algolia, Gmail alert, retry/cache/circuit, expired-board removal, worker dedupe, safe status preservation, and the 150-row attributed catalog are covered by 37 passing tests; Workable remains on its documented alert/manual path because its API requires company access.

Phase 4 — Model provider foundation (complete)
Added a local AES-256-GCM key vault with masked key metadata, file permissions, and an optional external 32-byte master key.
Added Ollama, Groq, OpenAI, Anthropic, Gemini, OpenRouter, Mistral, and Cerebras adapters, timeout/retry/cooldown behavior, ordered route fallback, usage token capture, and one JSON repair attempt.
Added local API endpoints and Settings controls for saving/removing keys, model tests, and primary/fallback route configuration; credentials never enter browser storage.
Validation: all 41 unit tests pass; ESLint, repository formatting, targeted source formatting, offline npm audit (0 vulnerabilities), and `git diff --check` pass.

Phase 5 — Grounded application answer drafts (complete)
Added confirmed-fact selection and exclusion rules for personal identifiers, compensation, work authorization, demographic, account, consent, and already-filled form questions.
Added an application-specific LLM endpoint that requires per-answer confirmed fact IDs, validates question mapping and citations, retries one malformed response, and falls back through configured routes.
Added editable AI suggestions in the application review; answers remain separate until explicitly selected and saved into the live form, creating a new revision before the existing approval gate.
Validation: all 44 unit tests pass; ESLint, formatting, targeted source formatting, offline npm audit (0 vulnerabilities), and `git diff --check` pass. Real-provider and permitted employer-form checks still require user-configured credentials and a safe test form.

Phase 6 — ATS form support expansion (complete)
Added visible-browser application preparation for public Ashby job UUID URLs on the exact `jobs.ashbyhq.com` hostname, with existing field review and submission gates.
Kept SmartRecruiters as discovery-only pending a clearer candidate-facing automation permission review; did not broaden browser access to arbitrary hosts.
Added allowlist tests for supported Greenhouse, Lever, and Ashby URLs and rejection tests for malformed Ashby paths, HTTP, and lookalike hosts.
Validation: all 46 unit tests pass; ESLint, formatting, targeted source formatting, offline npm audit (0 vulnerabilities), and `git diff --check` pass. A real Ashby form and live employer submission were not exercised.

Phase 7 — Profile-aware discovery relevance (complete)
Added explainable prompt ranking that weights job-title matches above description mentions and retains matched terms with results.
Added profile relevance scoring from the saved role targets and skills, including per-match reasons that are persisted with job records.
Updated job results and review panels to show relevance separately from eligibility; fit filters now use relevance thresholds while eligibility filters use the independent pass/review/fail decision.
Validation: all 50 unit tests pass; ESLint, repository formatting, targeted source formatting, offline npm audit (0 vulnerabilities), and `git diff --check` pass.

Phase 8 — Evidence-rich job export (complete)
Expanded CSV export with source platform and links, posting/check dates, profile relevance reasons, search match reasons, independent eligibility decision, summaries, and each role/seniority/location/sponsorship/compensation gate's status, reason, and excerpt.
Added UTF-8 BOM and spreadsheet-formula neutralization for imported cell content while retaining CSV quoting for commas, quotes, and line breaks.
Kept export based on the current shortlist and preserved the existing user-driven export action.
Validation: export tests cover eligibility evidence, source links, relevance reasons, quoting, and formula neutralization; full regression, lint, format, and audit checks pending this phase.

Phase 9 — Editable preferences and provenance (complete)
Added editable target locations, remote-from-India and sponsored-relocation options, and India/USD/EUR compensation floors; these settings now feed eligibility and relevance scoring.
Recorded whether each preference is a default, legacy saved value, or explicitly confirmed by the user, plus bounded history of changed values.
Attached the preference snapshot to each eligibility review and CSV export so the user can see the criteria behind a decision.
Validation: preference provenance, invalid input, zero thresholds, location relevance, and export snapshot tests are included; final regression, lint, format, and audit checks pending.

Phase 10 — Workspace backup and restore (complete)
Versioned local JSON backups and added a restore picker in Settings, while retaining compatibility with previously downloaded workspace JSON backups.
Validated backup size, required workspace shape, arrays, and structured profile before allowing replacement; restore always requires explicit user confirmation and persists to the local server when available.
Validation: backup round-trip, legacy format, malformed JSON, missing fields, invalid profile schema, and oversized file checks pass; full regression, lint, format, and audit checks recorded for this phase commit.

Phase 11 — Per-job resume selection (complete)
Added a saved resume-version choice per job while preserving the existing candidate-wide default resume and stored source files.
Application form preparation uses the selected job-specific upload, records its resume ID on the application, and reports an actionable conflict if the chosen file was deleted.
Validation: all 62 unit tests pass; ESLint, repository formatting, targeted source formatting, offline npm audit (0 vulnerabilities), and `git diff --check` pass.

Phase 12 — Windows loopback startup recovery (complete)
Diagnosed port 8765 as occupied on IPv6 localhost while IPv4 loopback remained available; changed Northstar and its Windows launcher to bind and open `127.0.0.1` directly.
Updated first-run documentation and verified `/api/health` and the app page both return HTTP 200 from the Windows network context.
Validation: all 62 unit tests pass; ESLint, repository formatting, and `git diff --check` pass.

Phase 13 (task Phase 1) — Foundation (complete)

- Added `storage/` adapter (SQLite default, Neon via DATABASE_URL, legacy JSON option), one-time `workspace.json` migration with backup and rollback, shared `core/review.mjs`, and split `server.mjs` into `routes/*.mjs` + `services/*.mjs` with `web/` ES modules.
- Added CSRF double-submit tokens, strict Host/Origin checks, escaped DOM photo handling, OS-protected vault master key (DPAPI/Keychain/libsecret + env override), settings-driven eligibility flags, Node 22 text fix, Prettier on the repo, and CI workflow with lint/format/test/npm audit.
- Added tests for storage migration/rollback, CSRF/Host guards, scheduler catch-up math, and OS-protected vault keys.
- Validation: `npm test` (83 pass), `npm run lint` (0 errors), `npm run format:check`, and local server smoke test (health + CSRF rejection) pass.

Phase 14 (task Phase 2) — Always-on local background agent (complete)

- Added `agent/queue.mjs` (SQLite runs/tasks queue with leases, retries, resume, needs_help), `agent/steps.mjs` idempotent pipeline (fetch→dedupe→eligibility→score→digest→notify→prepare→apply→mail-sync→followups) and `agent/daemon.mjs` with catch-up scheduling, sleep-gap detection and single-owner lease.
- Added multi-channel notifier (ntfy/Telegram/Slack/Windows toast with quiet hours and rate limits), Ollama detect/recommend/pull + task default routes, `/api/agent/*` status/run/pause/resume endpoints, UI agent panel, and autostart scripts for Windows Scheduled Task, systemd user unit, and launchd.
- Tests cover queue leases/no double-run, catch-up + sleep gap, needs_help/resume, ntfy payloads/quiet hours/rate limits, and Ollama detection/consent/routes.
- Validation: `npm test` pass; lint 0 errors.

Phase 15 (task Phase 4) — Notifications, digest approval and help requests (complete)

- Added signed single-use approval links (HMAC, 72h expiry) with approve/skip/delete decisions, ntfy action buttons, bulk UI digest panel, test-notification endpoint, and audit records for every decision.
- Added Answer Bank storage/fuzzy matching with one-time confirm flag and profile-based suggested answers; needs_help tasks notify the owner with the question and suggested answer, and owner replies save to the Answer Bank and resume the task.
- Added tests for token expiry/tamper/single-use decisions and Answer Bank exact/fuzzy/scope/profile suggestions.

Phase 16 (task Phase 5) — Auto-apply guardrails, Answer Bank reuse and assist mode (complete)

- Added `apply/policy.mjs` (digest approval required, autoSubmitApproved OFF default, 15/day cap, 30-day company+role duplicate block, max 2 attempts, quiet hours, CAPTCHA/MFA and unknown-field needs_help routing), `apply/adapters.mjs` (Greenhouse/Lever/Ashby auto; Workable + generic heuristic fill-only behind flags; SmartRecruiters/LinkedIn unsupported), and `apply/runner.mjs` dry-run prepare/apply with preview artifacts and audit logs.
- Wired prepare/apply handlers into local daemon and cloud worker; added extension/ MV3 assist extension (loopback token endpoint `/api/assist/plan`, owner clicks Submit) and assist planner for Naukri/LinkedIn/Indeed/Glassdoor/Instahyre only.
- Tests cover guardrails/caps/duplicates/needs_help, adapter flags, dry-run/live submission and duplicate blocking.

Phase 17 (task Phase 6) — Resume library and tailoring (complete)

- Added `core/resume-library.mjs`: role-family classification (sde-backend, sde-fullstack, ml-engineer, data-analytics, ai-research, intern, custom), keyword/skill scoring with optional LLM blend, threshold-based selection (default 70), and fact-only tailored variant generation with post-validation against profile claims.
- Added resume library UI cards (family, last used, win rate, variant count) and tests for classification/scoring/selection/LLM tie-break and unsupported-claim rejection.

Phase 18 (task Phase 7) — Resume text extraction, OCR and LLM structured profile (complete)

- Added `resume-extract.mjs`: PDF/DOCX/text extraction, OCR fallback (`tesseract.js` + `@napi-rs/canvas` rasterization for scanned PDFs, injectable OCR hook), strict-JSON LLM extraction with one repair retry, per-field source quote/confidence validation, conflict-safe merge with provenance and history, and missing-fact questions (work authorization, notice period, expected CTC, relocation).
- Tests cover quote validation/unsupported-quote rejection, JSON repair retry, conflict preservation, DOCX + OCR fallback paths, and missing-fact detection.

Phase 19 (task Phase 8 core) — Email intelligence, calendar, tracker and outreach (core complete)

- Added Google OAuth loopback+PKCE helpers (state store, auth URL, code exchange, refresh), rules-first mail classifier with local-LLM fallback, date/link/duration extraction, application matching, auto status updates + suggestion queue.
- Added calendar event builder with thread de-dupe/reschedule updates, ICS export and Google Calendar API helper; tracker filters/multi-sort/CSV export with formula neutralization and saved views/timeline; outreach deep links (owner-opened), <=90-word fact-grounded drafts and 7-day follow-up reminders.
- Tests cover interview-invite fixture -> status+calendar+prep notes, reschedule/de-dupe, classifier/fallback, OAuth PKCE mock flow, outreach limits and tracker CSV.

Phase 20 (task Phase 9) — MCP connector manager (core complete)

- Added `mcp/security.mjs` (HTTPS-only SSRF guard blocking localhost/private/link-local targets), `mcp/oauth.mjs` (OAuth 2.1 discovery, dynamic client registration, Auth Code+PKCE, state check, token exchange, refresh rotation), `mcp/presets.mjs` (Indeed, Dice, ZipRecruiter, Upwork, Slack, GitHub, Notion verified HTTPS presets; Google presets disabled until public URLs exist), and `mcp/manager.mjs` (add/list/connect/disconnect, tool allow-list, gated send/delete/apply tools requiring explicit approval, full audit logging).
- Tests cover SSRF guard, presets, OAuth discovery/registration/PKCE/state/refresh with mock server, and manager connect/list/allow-list/gated calls/audit.

Phase 21 (task Phase 10) — UX, reliability and diagnostics (complete)

- Added rotating JSON logger, redacted diagnostics bundle endpoint, scheduled/encrypted workspace backups with restore, PWA manifest + offline shell service worker, onboarding checklist, connectors panel, dark-mode styles, honest run history/status API.
- Added tests for log rotation, diagnostics secret redaction, and backup round-trip/encryption/pruning. Updated README and docs/DEPLOY.md and docs/SECURITY.md.
- Validation: full test suite pass, ESLint 0 errors, Prettier check, and local server smoke test of status/diagnostics/MCP/run endpoints.

## Suggestions & Improvements (Phases A-H)

Integration note: these phases add tested core modules, routes and settings
defaults. Several UI surfaces (filtered tab drawer, outreach analytics page,
Reports page, campus page, offer cards, mock interview screen) are API/module
level only; the existing panels do not render every new field yet.

- **Phase A** (`core/pay.mjs`, `core/jobs-quality.mjs`, `core/watchlist.mjs`, `tests/jobs-quality.test.mjs`): fresh-job boost +8 and two push slots (08:00/18:00), quality threshold + daily cap per local day, duplicate-company 30-day guard with digest override, machine-readable filter reasons (visa, experience, pay floor/unknown, location, batch year, blacklist, stale, ghost, low score, duplicate, daily cap), annual INR pay normalization with editable weekly FX refresh, ghost-job flags, 6h watchlist polling and alerts, result cache keyed by job hash/profile revision/model. Stubbed: daemon loop does not yet call these helpers each tick; routes for filtered tab/why drawer not added.
- **Phase B** (`outreach/engine.mjs`, `tests/outreach-engine.test.mjs`, `routes/intake.mjs`): weekly goal (default 10), Monday plan with targets + A/B drafts, manual deep links (RVCE/VTU/alumni/manager/recruiter/team/blog/GitHub), confirmed-fact draft validator (rejects invented skills/years/companies), startup lane and separate outcomes, warm nudges + 7/14-day contact reminders, analytics by template and channel. Stubbed: saving Gmail drafts and copy-to-clipboard exist only as draft objects (no Gmail compose API call or UI button yet).
- **Phase C** (`intake/parsers.mjs`, `intake/campus.mjs`, `intake/quick-capture.mjs`, `routes/intake.mjs`, extension capture button, `tests/intake.test.mjs`): alert-email parsers for Internshala/Unstop/Wellfound/YC with lane tags and presets, campus drives with CGPA/branch/backlog eligibility, deadline reminders (3 days) and calendar events, owner-only quick capture (Telegram chat id + secret, ntfy topic, email-to-self, browser token) with dedupe, scoring hook and extension "Add to Northstar" button. Stubbed: an inbound webhook runner that feeds Telegram/ntfy/email events into `/api/intake/capture` is not wired into the daemon yet.
- **Phase D** (`interview/prep.mjs`, `interview/mock.mjs`, `interview/study-plan.mjs`, `interview/offer.mjs`, `tests/interview.test.mjs`): prep pack with mock-LLM topics/questions, 3-5 STAR stories from confirmed projects, public pages only when approved, printable HTML and Word-compatible export (true binary PDF/DOCX not generated; print-to-PDF and Word-openable HTML used), mock interview rubric scoring + spaced re-asks (text only), study plan with rebalancing and coverage, offer card parser, weighted comparator, negotiation draft and deadline reminders. Stubbed: automatic prep-pack creation on mail-sync interview detection and calendar attachment not wired; speech APIs not built.
- **Phase E** (`portfolio/check.mjs`, `tests/portfolio.test.mjs`): project health score 0-100 with PUBLIC GitHub API (optional token), README section checks, demo URL check, broken demo alerts (no duplicates), README improvement diff never auto-pushed, tag-based project matching for resumes/outreach. Stubbed: daily demo check not wired into the daemon tick; resume upload still uses the regex extractor.
- **Phase F** (`reports/weekly.mjs`, `tests/weekly-report.test.mjs`): funnel, response rates by source/lane/resume/score band/company size/day/time/template, top 3 plain suggestions, referral progress, stale >14-day follow-ups, threshold tuner (>=30 resolved apps, evidence, owner accept/ignore, never auto-applies), win-rate tie-breaker off by default. Stubbed: Mon 08:30 push + email schedule and Reports page are not wired.
- **Phase G** (`apply/adapter-health.mjs`, `fixtures/adapters/*.html`, `agent/queue.mjs`, `scripts/doctor.mjs`, `types/models.d.ts`, `tsconfig.json`, `docs/SECURITY.md`, `.github/workflows/ci.yml`, `tests/reliability.test.mjs`): adapter fixtures + mapper self-test + optional live read-only probe, red auto-disable and notification; queue dead-letter list, retry, discard, started/finished timing and run history; `npm run doctor` checks Node, Ollama, Playwright, Google tokens, ntfy, disk, DB, clock; JSDoc type declarations + `npm run typecheck` (incremental: JS files are parsed, not full checkJs) in CI; full git filter-repo guide with rotation checklist. Stubbed: weekly scheduled self-test job and dashboard panel not wired; queue methods not yet exposed as routes.
- **Phase H** (`llm/model-routing.mjs`, `tests/llm-router.test.mjs`): task-level model map defaults (local for classify/parse/score/extract, strong for tailoring/letter/outreach/prep), key pool with cooldowns/backoff, per-key/per-task token + estimated cost counters, warn/block budgets, estimated CSV export, batch scoring (10-20/call, truncated descriptions, temperature 0, strict JSON + one repair retry, concurrency 1 for local). Stubbed: not connected to existing model providers' call sites yet.
- **Settings toggles** (`core/feature-defaults.mjs`, `routes/features.mjs`, `tests/feature-defaults.test.mjs`): every feature has an on/off setting with label and honest status note; backend uses `featureEnabled()`. Stubbed: no Settings UI checkboxes yet (API only).
- **Demo**: `npm run demo:improvements` runs 23 offline fixture checks for acceptance items 1-7.
