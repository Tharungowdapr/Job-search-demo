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

## Port of career-ops and ai-job-search (Phases 1-6)

Attribution: see `NOTICE.md` and `docs/ATTRIBUTION.md`. Reference clones were kept outside the repo in a temp directory and never committed.

### Phase 1 - Security gates

Added `security/posting-guard.mjs`, `security/prompt.mjs`, `security/fetch-guard.mjs`, `security/robots.mjs`, poisoned fixture `tests/fixtures/poisoned-posting.html`, and `tests/security-gates.test.mjs` (hidden text, tag chars, prompt injection, SSRF/DNS rebinding/redirect to 127.0.0.1, robots edge cases). All job descriptions pass the guard before scoring/storage; capture path also guards.

### Phase 2 - Providers and scanner

Added provider contract and 41 provider files under `sources/providers/`, shared HTTP/cache/pacing/retry/normalizers, registry with circuit breaker and `provider_health`/`provider_runs` SQLite tables, scanner with posting guard + India-aware normalization + 3-source dedupe + blacklist + `scan_runs` summary + 10-minute budget checkpoint/resume, liveness checker, upkeep detectors, `scripts/probe.mjs`, `scripts/scan.mjs`, `scripts/catalog-verify.mjs`, `scripts/schedule-scan.ps1`, daemon `scan` step (enabled by `settings.scanEnabled`), `/api/sources` and `/api/companies` routes, and catalog extension to 430 entries (150 original attributed + 280 India-focused candidates marked unverified until `catalog:verify`).

Live probe (`npm run probe:all`, 2026-12-16): **20/22 providers OK** — greenhouse 720, lever 10, ashby 32, smartrecruiters 2, rippling 773, teamtailor 11, remotive 11, remoteok 100, jobicy 50, himalayas 20, workingnomads 43, arbeitnow 300, landingjobs 50, weworkremotely 100, jobspresso 10, nodesk 10, pythonorg 20, wordpressjobs 8, hackernews 120, a16z-speedrun-talent 50. **workable EMPTY** (0 jobs for probe slug `talently`); **recruitee BROKEN** (HTTP 404 for probe slug `probe-unverified`). Config-required stubs (darwinbox, keka, zoho-recruit, turbohire, ripplehire, workday, bamboohr, breezy, eightfold, oraclecloud, successfactors, getro, consider, builtin, techinasia) ship disabled with honest status labels. Opt-in providers instahyre/internshala/wellfound ship OFF with the required notice and consent rule.

Live scan sample (`npm run scan -- --limit 100 --since 7`): 37 boards checked in 87 seconds (<10 min), **2489 new jobs**, **0 LLM tokens**, 19 failed providers listed with errors, **97 jobs merged from 2+ sources and 18 from 3+ sources**, `scan_runs` summary written to `data/workspace.json` and `data/scan-runs.json`. Sleep/resume is covered by the checkpoint test in `tests/scan.test.mjs` (pauses at budget, resumes without repeating providers).

### Phase 3 - Triage, scoring, cost control

Added `sources/triage.mjs` (jd-years extraction, zero-token 0-100 triage, pre-score gate, evaluation cache keyed by job hash + profile version + model + prompt version, spend tiers economy/standard/premium, advisory calibration after 30 resolved applications) and `sources/evaluator.mjs` (strict JSON schema, one repair retry, rules fallback, estimated weights capped below the top band, link/email provenance validation, batch evaluation, per-model invalid-output stats with >10% warning). Golden set: `tests/fixtures/golden-jds.json` (20 JDs) and `scripts/eval-golden.mjs` (`npm run eval:golden` -> 20/20 with mock model; `--local` uses Ollama). Acceptance: triage + pre-score + cache cut LLM calls by >=70% on a 200-job fixture (test asserts savedPercent >=70; batch cache re-run makes 0 calls).

### Phase 4 - Application quality gates

Added `core/application-quality.mjs`: CV fact check (numbers, dates, degrees, tools must exist in confirmed profile/Answer Bank/story bank; override logs warning), title check against master CV, reviewer pass (fresh-context critique, one revision, word diff), ATS text check (literal contact details, reading order, garbled glyphs, keyword coverage, keyword-stuffing detection), story bank provenance, immutable per-application archive folder + DB rows, ICS export, loopback capture with posting guard. Quick-capture route now guards captured text.

### Phase 5 - Mail, tracking, analytics, networking, interview

Added `core/tracking.mjs`: rules-first reply classification with local-LLM fallback, application matching (ambiguous stays unmatched), approval proposals with source email shown (never auto-marks offer/rejection; high-confidence auto-apply only when setting on), follow-up cadence, close-stale, funnel normalization, dedupe tracker, velocity/rejection-latency stats, pattern analysis, weekly digest + offline HTML report, LinkedIn `Connections.csv` import with fuzzy company matching (never auto-messages), outreach drafts, gambit lane (draft-only), interview prep/practice/debrief/red flags, offer clause walk with "not legal advice" banner, salary gap, total comp, negotiation draft, upskill heatmap + study plan. Gmail fixture: 20 labelled emails, >=90% classification in tests; LinkedIn CSV fixture shows warm contacts for Acme and Beta.

### Phase 6 - Verification and docs

Docs: `docs/SOURCES.md`, `docs/PROVIDERS.md`, `docs/ATTRIBUTION.md`, `NOTICE.md`, `docs/SECURITY.md` updated. `npm run license:check` verifies 54 ported files have attribution headers and required docs exist. Endpoint drift, rate limits, Cloudflare/blocked detection, dedupe, UTC/Asia-Kolkata display, India salary/city/remote handling, Windows path/CRLF/SQLite handling, response caps/timeouts/scan budget, LLM failure fallbacks, idempotent scans, privacy (no CV/profile sent to boards; scans send no personal data) are covered by tests or documented mitigations.

### Acceptance results (2026-12-16)

1. `npm run probe:all`: 20/22 OK (workable EMPTY, recruitee BROKEN; reasons above).
2. `npm run scan -- --limit 100 --since 7`: 37 boards, 2489 new, 0 LLM tokens, 97 multi-source / 18 three-source merges, 87s, scan_runs summary; resume test passes.
3. Poisoned fixtures neutralized and flagged; blocked posts dropped; prompt wrapping tested; no un-wrapped job text reaches the evaluator.
4. Fabricated CV metric blocked; clean CV passes ATS text check (tests in `tests/application-quality.test.mjs`).
5. Triage + pre-score + cache >=70% call reduction on 200-job fixture; economy tier mock end-to-end with invalid JSON repair/fallback.
6. Gmail fixture >=90% classification with approval proposals; LinkedIn CSV import shows warm contacts for two target companies.
7. Instahyre/Internshala/Wellfound remain OFF on fresh install, with toggle on without consent, and on scheduled runs; enabling with consent logs it.
8. `node --test`: 197 tests pass; ESLint 0 errors (warnings only); Prettier clean; `npm run typecheck` clean; `npm audit --audit-level=high` 0 vulnerabilities; `npm run license:check` passes; no secrets committed.

### Final phase — resume fix, calm UI, full wiring and smoke (2026-12-16)

- Resume: `resume-parser.mjs` destroys the pdf.js loading task (`documentTask.destroy()`) in `finally`; regression tests pass (text PDF, multi-page PDF, DOCX, OCR path, corrupt, >10 MB, password PDF, review groups).
- UI: 5 pages (Today, Jobs, Applications, Profile, Settings) built on `web/design.css` with fixed tokens, progressive disclosure and Advanced area; wizard, status chip, plain-language labels. Screenshots captured with Playwright at 360/768/1280 (not committed).
- Pipeline: daemon wires model router, Google status/sync, mail sync, follow-ups, weekly report/tuner/adapter self-test; steps gated by settings; scan samples providers; 12-step chain runs end to end.
- Smoke (`npm run smoke`) output:

```
PASS resume: PDF parsed and profile auto-filled
PASS pipeline: scan -> triage -> score 73 -> digest -> notify
PASS approval: signed link verified and job approved
PASS prepare: unknown question sent to owner
PASS resume: answer saved and application prepared
PASS apply: dry-run ready; greenhouse fixture green
PASS mail: confirmation email updated status to tracking
PASS interview: calendar event and prep pack created
SMOKE OK
```

- Checks: `node --test` 204 pass, 0 fail; ESLint 0 errors / 1 warning; `npm run format:check` clean; `npm run typecheck` clean; `npm run license:check` passes; `npm audit --audit-level=high` 0 vulnerabilities.
- Not run live: Google OAuth against a real account, ntfy/Telegram push, real Ollama scoring, Windows reboot acceptance; these need owner credentials/hardware.

### Feature pass 1 — provider gaps (2026-12-17)

- Recruitee: probe slug fixed (`helloprint`, 6 offers OK). Provider now strips HTML, reads salary/company fields and supports the optional `X-Careers-Sites-Token` header (required by Recruitee from 10 Feb 2027).
- Workable: probe slug fixed (`huggingface`, 7 jobs OK). The widget API returns HTTP 200 with an empty jobs list for slugs with no openings.
- BambooHR: stub replaced with a working provider (`flyio`, 5 jobs OK). Reads `/careers/list` and one `/careers/{id}/detail` call per job for description, pay and posting date (detail calls capped by `maxDetails`, default 30).
- Breezy HR: stub replaced with a working provider (`reiss`, 226 jobs OK). Reads the public `/{slug}.breezy.hr/json` list; the list has no description.
- Workday: stub replaced with a working provider (`salesforce/External_Career_Site`, 5 jobs OK). POST `/wday/cxs/{tenant}/{site}/jobs` (20 per page) plus one detail call per job; sends an honest user-agent because Workday answers the default Node agent with HTTP 429.
- Host allowlists added for bamboohr.com, breezy.hr, myworkdayjobs.com and myworkdaysite.com. Add-company route keeps tenant/site/host for Workday URLs.
- Registry: a provider marked `blocked` now retries after the 5-minute cooldown (half-open) instead of staying blocked forever.
- Config-required stubs reduced from 15 to 11 (remaining: darwinbox, keka, zoho-recruit, turbohire, ripplehire, eightfold, oraclecloud, successfactors, getro, consider, builtin); techinasia remains blocked.

### Feature pass 2 — external service sign-in (2026-12-17)

- MCP connector sign-in is now wired end to end: `POST /api/mcp/connectors/:id/connect` tries the connector with a stored token; on an OAuth/auth error it discovers the server's OAuth metadata, registers a client (PKCE) and returns an authorization link.
- Local callback `GET /oauth/mcp/callback` exchanges the code, stores the access and refresh tokens in the AES-256-GCM vault (`llm-vault.json`), and never writes raw tokens to the workspace file.
- Tokens refresh when expired (refresh token rotation). Disconnect closes the client and removes the vault entry.
- `POST /api/mcp/connectors/:id/authorize` starts sign-in explicitly. Settings shows "Waiting for sign-in" while a sign-in is pending and follows the returned link. After the callback the app returns to Settings and shows a toast.
- Verified with a mock OAuth server and mock MCP client: connect returned an auth link, the callback completed sign-in, the vault token was used, the workspace held no raw token, and disconnect removed the vault entry.
- Live sign-in against Slack, Notion, GitHub or Indeed still needs the owner's accounts; a server that does not advertise OAuth metadata or dynamic client registration returns a clear error.

## Prompt 1 (resume extraction + AI settings) - partial

- Added `resume-sections.mjs` deterministic section parser. Tests: 6 new tests in `tests/resume-sections.test.mjs`, all pass.
- `npm test`: 210 pass, 0 fail.
- `npm run lint`: 0 errors, 1 pre-existing warning (reports/weekly.mjs).
- `npx tsc --noEmit`: clean.
- NOT TESTED: live LLM providers, PDF annotation extraction, Playwright screenshots.

## Prompt 2 (partial)

- Added `core/match.mjs` matching engine (location parse, regions, pay, role, seniority) + 26 tests in `tests/core-match.test.mjs`.
- Added `config/load-env.mjs` shared env loader.
- Added `GET /api/stats` basic funnel counters.
- `npm test`: 236 pass, 0 fail.
- NOT TESTED: autostart Windows task, stats UI, aggregator providers, live probe.

## Prompt 3 (partial)

- Loaded shared env loader in `server.mjs` and `agent/daemon.mjs`.
- MCP connect route returns redirect status + authUrl alias.
- `npm test`: 240 pass, 0 fail. `tsc` clean. Lint 0 errors, 2 pre-existing warnings.
- NOT TESTED: real Google/MCP OAuth, smoke end-to-end, XSS sweep, accessibility.

## Prompt 2 continuation

- Profile schema/defaults: titleKeywords, avoidTitleKeywords, experienceLevel, per-region pay rules, abroadOptions.
- Settings > Job preferences: region cards with toggles, pay inputs, visa/relocation and unknown-pay options.
- Autostart service + routes (`/api/autostart/status|enable|disable|repair`) with mocked-runner tests.
- Today page: KPI cards, funnel, range switcher, Find jobs now menu, progress text, Cancel.
- `node --test`: 244 pass, 0 fail. `tsc` clean. Lint 0 errors, 1 warning.
- NOT TESTED: real Windows task install/reboot, live UI of new stats/autostart cards, run cancel end-to-end.

## Page console-error sweep

- Checked Today, Jobs (incl. Saved), Applications, Profile, Settings tabs General, Job preferences, AI, Notifications, Connections.
- Fixed 500 on old saved profiles: missing `publications` now defaults to `[]`.
- Restarted local server; `/api/stats` and `/api/autostart/status` now return 200.
- `node --test`: 244 pass, 0 fail. `tsc` clean. Lint 0 errors, 1 warning.
- NOT TESTED: Data & privacy and Advanced settings tabs after restart.

## Prompt 3 continuation

- Added connection route tests for MCP auth redirect and Google secret non-disclosure: `tests/connections.test.mjs`.
- Probed MCP presets live with `node scripts/probe-mcp.mjs`; recorded in `docs/CONNECTIONS.md`.
- Added `docs/TROUBLESHOOTING.md`, `docs/KNOWN_LIMITS.md`, `docs/AUDIT-2.md`.
- `node --test`: 246 pass, 0 fail. `tsc` clean. Lint 0 errors, 1 warning.
- `node scripts/smoke.mjs`: `SMOKE OK`.
- NOT TESTED: real Google sign-in, real hosted MCP sign-in, full apply runner, XSS sweep.

## Prompt 3 continuation 2

- Added Adzuna and Jooble providers (disabled by default; keys from env or entry). Host allowlist updated.
- Added XSS HTML-line regression test `tests/xss.test.mjs`.
- `node --test`: 247 pass, 0 fail. `tsc` clean. Lint 0 errors, 1 warning.
- `node scripts/smoke.mjs`: `SMOKE OK`.
- NOT TESTED: Adzuna/Jooble live API calls (keys missing), real Google/MCP sign-in, full accessibility pass.

## Prompt 3 final polish

- Apply runner now uses the live browser runner by default; unanswered required fields return `needs_help`.
- Extended `scripts/smoke.mjs` with Google and MCP mock sign-in proofs.
- Added accessibility regression test `tests/a11y.test.mjs`; labelled dialogs in `index.html`.
- Backup/restore round-trip covered by `tests/quality.test.mjs`.
- `node --test`: 250 pass, 0 fail. `tsc` clean. Lint 0 errors, 1 warning.
- `node scripts/smoke.mjs`: `SMOKE OK` (now includes google mock and mcp mock).
- NOT TESTED: real live browser submit, real Google/MCP sign-in, visual a11y screenshots.

## Prompt 5 phases (2026-12-18)

Root cause found for "applied without confirmation":
- Workspace data had stale `applyMode: "dry_run"` and 20 apps in `prepared_dry_run` (migrated: applyMode -> test, states -> prepared).
- `stageOf()` mapped every non-terminal state to "Applied" — prepared/needs_help apps showed in the Applied column. Fixed: new "Preparing" stage.
- Live submit had no user notification. Added: submission history entry + notifier message on success.

Checks run after Phase 1+2: `npm test` 261 pass 0 fail; `npm run lint` 0 errors 3 warnings; `npm run smoke` SMOKE OK.
Checks after Phase 3: 266 pass; after Phase 5: 272 pass; after Phase 6: 278 pass 0 fail; lint 0 errors; smoke SMOKE OK.

Phase 1: core/job-insights.mjs (location chips, pay normalize, fresher fit, employment, apply method, why-rank, stable ranking), scanner enrichment, Jobs UI chips/rank/filters, Today rank + needs-help. Tests: tests/job-insights.test.mjs (9).
Phase 2: /api/jobs/resume-fit, /api/jobs/resume-select, job drawer "Resume for this job" card. NOT TESTED: UI card in a real browser.
Phase 3: /api/prepare/* + core/prepare.mjs + Prepare page (nav + tab bar). Tests: tests/prepare.test.mjs (5).
Phase 4 (start): /api/applications/:id/help + "Help this application" panel; Today "Needs your help (N)".
Phase 5: llm/providers.json + providers.mjs + router limiter/failover/privacy. Tests: tests/llm-providers.test.mjs (6).
Phase 6 (part): core/semantic.mjs (TF-IDF fallback + cache), core/signals.mjs + Today "Hot companies". Tests: tests/semantic-signals.test.mjs (4).

NOT TESTED: real Google sign-in, real hosted MCP servers, a live submission on a real Greenhouse/Lever/Ashby job, real free-provider keys, browser screenshots at 360/768/1280, fresh clone check, axe/Lighthouse.
Not built: outreach v2, profile optimizer, practice/Q library, full prompt-5 rule limits per site type/adaptive pacing, Playwright submit route gate (unit gate still prepared+policy).

## Audit pass (2026-12-19)

Bugs found and fixed:
- `web/pages/today.js`: "Open application" from Today's help card assigned to the read-only `ctx.state` getter and threw. Now it sets `ctx.state.openApplicationId` on the shared state object.
- Settings > Advanced: "Go live" set `applyMode = "live"` but left `autoSubmitApproved` false, so the policy blocked every live submit with `auto-submit-disabled`. "Go live" now sets both; added "Back to test mode".
- Approving a job from the UI called `apply()` without `notify`, so a live submit sent no notification. `prepareAndApplyNow` now takes a `notify` callback and routes/approvals.mjs passes the real notifier.
- `prepareAndApplyNow` called `apply({})` for ALL prepared applications, so approving one job could submit older prepared apps. `apply()` now accepts `payload.jobIds` / `payload.applicationIds` and the UI path scopes to the approved jobs.
- `apply/runner.mjs`: a successful live submit now sets the job to `applied` with `appliedAt`; live submit loads the selected resume bytes from the resume store (`readResume`); each job uses its own `applicationFields` entry (was always candidates[0]).
- `jobInsights` callers passed only `{preferences, settings}` so "Skills overlap" was always 0 in the UI; `web/store.js` now passes the full structured profile. Scanner no longer stores stale insights; the UI computes them fresh.
- `core/semantic.mjs` is now used by `whyRank` ("Text similarity" component, 0-10) with a shared cache; weights sum to 100.
- `core/resume-library.mjs`: `resumeTextFromProfile` dropped structured project/experience summaries and bullets; `jobKeywords` only took the first 60 words, so 90% of jobs scored 0% resume fit. Fixed both (profile text 377 -> 5910 chars; 107 sampled jobs: 1 zero, avg 16, max 46).
- `core/prepare.mjs`: role names saved in the profile ("software engineer", "aiml engineer") did not map to role families, so Prepare showed 0 skills. Added `canonicalRoleFamily` + fallback for unknown roles.
- `server.mjs`: `/login` (linked from docs/DEPLOY.md) returned 404; it now serves `login.html`.
- UI after approve now reports the real outcome (prepared / test mode / submitted / blocked) through `queuedOutcome`.

Removed dead files (not imported by app or tests):
- `job-alerts.mjs` + `tests/job-alerts.test.mjs` (duplicate of intake/parsers.mjs alert parsing)
- `web/pages/apply-queue.js` (unreachable route; no nav link, no API)
- `profile-evidence.css` (no reference)
- `scripts/audit-dead.mjs` (temporary audit helper)

Checks after the audit: `npm test` 278 pass 0 fail; `npm run lint` 0 errors 3 pre-existing warnings; `npm run typecheck` exit 0; `npm run smoke` SMOKE OK.
Live checks (headless Chrome + API against 127.0.0.1:8765): Today, Jobs, Applications, Prepare, Profile, Settings load with 0 console/page errors; job drawer shows 7-component Why this rank, Text similarity, Resume for this job; Prepare lists roles and 10 skill rows after role click; Today help card opens the drawer; approve -> prepare in test mode, help note, resume-fit/select, manual_applied -> job status applied (workspace DB restored afterwards).
NOT TESTED: live submission to a real employer page (Playwright form fill + submit), real Google sign-in, real MCP servers, real free-provider keys, Windows autostart.

## Remaining Prompt 5 phases (2026-12-19)

Phase A - stuck-application help:
- `GET /api/applications/:id/help` lists missing-field suggestions with confidence (answer bank = high, profile = medium), saved resumes and apply links.
- `POST /api/applications/:id/help` adds `override` (resume id, cover letter text, alternative apply link) and `attachment` (http/https link only) actions, recorded in history and audit log. Answer save now supports `remember=false` and global/company/ats scope.
- Application drawer: suggestions with "Use this suggestion" and "Remember for future"; collapsible resume / cover letter / apply link form; attachment list. Apply notifications include a deep link to `#applications`.

Phase B - interview prep view:
- `seed/role-baselines.json` and `seed/resources.json` load in `core/prepare.mjs` (built-in fallback). Skill rows and gaps carry free resource links.
- `GET /api/prepare/interview/:id/prep` (prep pack from matched job + profile projects, study plan, coverage), `/prep/download?format=html|md|docx`, `POST /prep/calendar` (study blocks in `calendarEvents` with `kind: "study"`, deduped, audit logged; `listInterviews` skips them).
- Prepare UI: "Prep pack" button per interview opens topics, round questions, STAR stories, checklist, study blocks, downloads, "Mark prepared" and "Add study blocks to calendar".

Phase C - AI settings:
- `/api/llm` `providerInfo` covers all 14 providers with label, key URL, hint, static models, free notes, rate limits, `piiSafe` and tier (free/paid/local).
- Settings > AI: provider picker shows every provider with tier; "Free pool" card builds routes in free-pool order from saved keys; usage and budget card shows calls, tokens, recent rows and saves warn/stop USD; privacy mode toggle sets `settings.privacyMode = local_only`.
- Privacy wiring: `llm/task-call.mjs` `json`/`text` accept `pii` and allow only Ollama or pii-safe routes when privacy mode is on; resume reading, application answer drafts, job scoring and email classification pass `pii: true`.

Phase D - outreach page, profile optimizer, practice copilot, offers:
- New Outreach page (side nav + mobile tab bar + Today card): weekly referral goal, Monday targets with people-search links, manual target search, draft builder with fact check, copy and log-as-sent, warm follow-ups, contacts with status updates, results by template, startup lane, recent activity. `/api/outreach/plan` now returns contacts and events.
- `core/profile-optimizer.mjs` + `GET /api/profile/optimize` + Profile optimizer card: missing basics/summary/links, skills without proof, projects without bullets/numbers/links/stack, experience checks, missing job keywords and coverage.
- `interview/questions.mjs` question bank and `/api/practice/questions|start|answer|summary` using `interview/mock.mjs` scoring; Prepare page Practice copilot card.
- Offer routes `/api/offers|parse|compare|negotiation|remove` using `interview/offer.mjs`; Prepare page Offer compare card with deadline reminders and negotiation note draft.
- Wired formerly test-only modules: `interview/mock.mjs`, `interview/offer.mjs`. Still test-only (not wired to UI): `job-export.mjs`, `llm/model-routing.mjs`, `services/logger.mjs`.

Phase E - verification:
- New tests: application-help (4), interview-prep-view (5), task-privacy (4), llm-key-leak (3), outreach-view (3), profile-optimizer (4), practice-offer (6). Total 307 pass, 0 fail.
- `npm run lint`: 0 errors (3 pre-existing warnings); `npm run typecheck`: exit 0; `npm run smoke`: SMOKE OK (now also covers optimizer, practice, offers, outreach, prep pack and study blocks); `npm audit --omit=dev`: 0 vulnerabilities.
- Headless Chrome (system Chrome) at 360x740, 768x1024 and 1280x900: all 7 routes load with 0 console/page errors and no horizontal overflow (Settings AI, Data, Advanced tabs also checked). Screenshots in temp folder (not committed). Workspace DB row was snapshotted and restored after UI flows.
- UI flows seen working: Settings AI shows usage, privacy toggle, free-pool card and all 14 provider options; Practice start -> score 60/100 with rubric feedback; Prep pack panel opens, study blocks add to calendar ("Added to calendar"); offer email parsed (Acme, 12 LPA, dates), compare + negotiation note render; Outreach draft created, logged as sent (weekly goal 1 of 10, activity row), contact added; Profile optimizer shows score 62/100 with fixes; application help drawer shows override fields and saves a cover letter.
- Fresh clone check: `git clone` of the repo to a temp folder (HEAD 59fc6b1) + `npm ci --ignore-scripts` installed 230 packages and loaded better-sqlite3 from its bundled prebuild; in the clone `npm test` 307 pass 0 fail, `npm run smoke` SMOKE OK, `npm run lint` 0 errors, `npm run typecheck` exit 0. Plain `npm ci` (with scripts) on this Windows machine failed in better-sqlite3 with a node-gyp error (no Visual Studio build tools); see docs/KNOWN_LIMITS.md.
- NOT TESTED: live submit to a real employer page, real Google sign-in, real MCP servers, real provider keys (free or paid) including privacy mode against a real hosted provider, Windows autostart.
