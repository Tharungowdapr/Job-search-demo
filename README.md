# Northstar — local job-search workspace

Northstar is a local-first job-search assistant. It can search public no-key Remotive, Arbeitnow, We Work Remotely, and Hacker News feeds, configured Greenhouse, Lever, Ashby, and SmartRecruiters boards, and open native Google Jobs and LinkedIn Jobs searches. It can prepare, review, and submit supported application forms after the user approves each exact application.

## Job sources, scanning and quality gates

- `npm run probe -- <provider>` / `npm run probe:all` — test live public endpoints and save trimmed fixtures.
- `npm run scan` — zero-token scan of enabled providers (`-- --since 7 --company X --dry-run --verify --resume --limit N`).
- `npm run catalog:verify` — resolve catalog slugs and mark dead entries.
- `npm run eval:golden` — 20-JD golden evaluation (mock model; `--local` uses Ollama).
- `npm run license:check` — verify attribution headers and NOTICE/ATTRIBUTION docs.
- `scripts/schedule-scan.ps1` — Windows Task Scheduler fallback for the daily scan.

See `docs/SOURCES.md`, `docs/PROVIDERS.md`, `docs/ATTRIBUTION.md` and `NOTICE.md`.

## Run the preview

Install Node.js 22 or newer and Google Chrome or Microsoft Edge. If `.env` does not exist, copy `.env.example` to `.env`; run `npm install` once for the local parsers and browser driver, then double-click `open-northstar.cmd` to start the local server and open Northstar automatically at **http://127.0.0.1:8765**. Port 8765 is the local web port; no port 53 setup is needed. Keep the PowerShell window open while using the app; close it to stop the server. No API key is needed for job discovery. Opening `index.html` directly shows the offline preview; resume extraction, source sync, and durable local-file storage require the server.

### Gmail setup (one-time)

The `.env` file is local and excluded from Git. Copy `.env.example` to `.env`, then set `GMAIL_CLIENT_ID` to the Web OAuth client ID from your Google Cloud project. This is a public identifier, not a client secret; it must be available to the browser sign-in library. Never put a Google client secret in this local browser app. Start `open-northstar.cmd`, keep its window open, then select **Connect Gmail** in Settings. Add `http://127.0.0.1:8765` as an authorized JavaScript origin in Google Cloud OAuth settings.

Open Northstar in Chrome or Edge running on the same Windows computer as the server. The ChatGPT in-app browser has its own isolated `localhost` and cannot connect to this Windows server.

## What is ready today

Job discovery, eligibility scoring, source links, tracker updates, supported Greenhouse/Lever/Ashby form preparation, and the per-application review/approval gate are available. Public ATS board sync supports Greenhouse, Lever, Ashby, and SmartRecruiters; no-key feeds include Remotive, Arbeitnow, We Work Remotely RSS, and Hacker News Who is Hiring. Google Jobs and LinkedIn buttons open their native search pages; they are not imported or auto-applied through an unofficial scraper.

## What is not wired yet

The model settings support local Ollama; free-tier Groq, Cerebras, Gemini, OpenRouter, Mistral, NVIDIA NIM, GitHub Models, Cloudflare Workers AI, Z.ai, SambaNova and Hugging Face; and paid OpenAI and Anthropic. Keys are stored encrypted by the local server and masked in the UI. A **Free pool** card orders saved free-tier keys, and **Keep personal data local** (privacy mode) sends private tasks only to Ollama or providers marked private. Configure providers in **Settings → AI**; see [LLM setup and privacy](docs/LLM.md). The application review can draft eligible free-text answers from confirmed facts, show evidence labels, and let you edit/select them before placing them into the employer form.

An **Outreach** page drafts referral, recruiter, founder, thank-you and follow-up notes from your profile, finds people-search links for target jobs, tracks contacts and logs what you send (Northstar never sends messages). **Prepare** adds a prep pack per interview (topics, round questions, STAR stories, downloads, study blocks), a practice copilot with rubric feedback, and an offer compare tool with negotiation note drafts. **Profile** shows an optimizer card with concrete fixes and job keyword coverage.

Gmail is the only current Google sign-in flow in this local app. Use [Google Cloud credentials](https://console.cloud.google.com/apis/credentials), enable Gmail API, and create a Web OAuth client with `http://127.0.0.1:8765` as an authorized JavaScript origin. The client ID is configured in the ignored `.env` file; the app requests read-only access and keeps the temporary token in memory. ChatGPT MCP connections for Gmail, Drive, Sheets, Indeed, or other services are host-level connections; this standalone localhost app cannot silently inherit their sign-in session. They can be used directly by agents inside ChatGPT, but connecting them to Northstar requires an explicit local connector implementation and its own authorization.

The UI includes:

- Evidence library for skills, projects, experience, achievements, preferences, and work authorization; SDE/ML previews select saved evidence only, export cached single-column PDF/DOCX locally, and create editable cover-letter drafts capped at 180 words. Drafts are not sent automatically.
- Editable candidate profile, resume filename, optional profile picture, skills, project evidence, and user-confirmed computer-vision internship note.
- Job table with CSV import/export, search, filters, eligibility labels, fit estimate, and an application tracker with status history and observed submission evidence.
- Optional Gmail read-only sync: a user-triggered retrieval of up to 30 inbox messages from the past 30 days, with optional 15-minute checks while the app is open and the token remains valid. Seen message IDs are retained for deduplication; subjects, short snippets, dates, and links are saved only for matched suggestions. Every status update waits for your confirmation.
- Search agent: enter a plain-language request to query enabled no-key feeds and configured public ATS company boards, rank locally by prompt terms, and add matching listings to the tracker. Each listing retains a source link. Remotive asks clients to attribute/link back and limits recommended refresh cadence; its public data may be delayed.
- Google Jobs and LinkedIn Jobs buttons open native searches in your browser using the search prompt. They do not import listings or automate LinkedIn applications; copy a posting URL into Add a job. LinkedIn does not provide a general public job-search/apply API for this local app.
- Configurable Greenhouse, Lever, Ashby, and SmartRecruiters public boards; a searchable 150-company starter catalog; manual sync; and a local schedule preference. Catalog slugs were checked in July–August 2026 and are rechecked when synced. Model calls support eight providers through the local router.
- Per-role application checklist showing the available profile facts and a clear review boundary.
- Local resume library for PDF/DOCX versions (10 MB maximum), with local download, deletion, and text extraction. Choose “Review facts” to see editable suggestions and excerpts; confirm only the details you want saved.
- Evidence-based eligibility checks for role, entry-level seniority, location, visa sponsorship, and pay. Missing or ambiguous details become **review**, not assumed passes.

All three initial job rows are **illustrative examples**, not real openings. The build has read-only Greenhouse/Lever/Ashby/SmartRecruiters/Remotive/Arbeitnow discovery and visible-browser preparation/submission for supported public Greenhouse, Lever, and Ashby job pages. SmartRecruiters currently remains discovery-only. Google Jobs and LinkedIn are native search links only; no scraping or platform application API is used. Gmail sync is opt-in and runs only while the app is open with a valid, user-authorized token; it does not run as a background service. Submission is available only after you review and explicitly approve the exact application revision; do not treat sample scores or example salary strings as verified evidence.

Source adapters call Greenhouse and Lever public feeds and Remotive/Arbeitnow public endpoints; the Greenhouse docs note that its public GET job-board endpoints do not require auth, and Lever documents public published-posting feeds. [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html) · [Lever Postings API](https://hire.lever.co/developer/documentation)

## Confirmed search profile

- Role families: Software Development Engineer, backend engineering, DevOps/SRE, AI/ML, and generative AI/LLM.
- Level: entry-level / graduate; final-year B.E. AI & Machine Learning at RV College of Engineering, expected 2027.
- India target: ₹20 LPA+ total compensation; ₹15–18 LPA+ base pay target. Both values are editable separately in Settings.
- International target: above $90,000 or €90,000 per year, with pay basis and currency verified per posting.
- India eligibility: authorized to work in India.
- Remote: consider remote jobs only when the employer permits hiring an India-based worker; include USD-paying remote roles.
- Relocation: include overseas roles only where sponsorship is stated and applications from India are accepted.
- Application control: prepare and fill supported application forms using confirmed facts, show the completed form for edits, then require explicit approval for that application before submitting. Missing required answers stop the workflow.

The resume establishes education, skills, contact details, and project evidence. The user also confirmed that the Vehicle Re-ID computer-vision work was an internship; employer name, official title, and dates have not been supplied, so the app keeps those unknown.

## Multi-agent architecture

The product should use bounded agents over a deterministic workflow rather than give a single open-ended agent authority to search, edit personal records, and submit applications.

1. **Orchestrator / scheduler** — starts scheduled or manual runs, enforces per-stage limits, records checkpoints, and queues human input.
2. **Job source agents** — read permitted public ATS/company feeds and configured sources, preserve source URLs and collection timestamps, normalize fields, and deduplicate postings.
3. **Eligibility agent** — applies explicit hard gates for seniority, location, India work eligibility, sponsorship/India-based hiring, and disclosed compensation; outputs pass/fail/unknown with evidence.
4. **Fit agent** — scores role and skill relevance after eligibility, separates evidence-based matches from missing requirements, and explains its reasoning.
5. **Application preparation agent** — selects a resume version and drafts supported answers from confirmed profile facts only; it can reorder or rephrase evidence but cannot invent facts.
6. **Browser form adapter** — fills supported ATS forms, checks entered values, records unresolved fields, and pauses before final submission.
7. **Review/approval gate** — binds the user's one-application approval to the exact current form revision. Any edit invalidates approval.
8. **Tracking/email agent** — stores verified submission outcomes; optional email sync proposes status changes with a message reference for user confirmation.

### Agent framework decision

The original request mentioned AutoGen. Microsoft's current AutoGen repository now says that AutoGen is archived and no longer maintained, and recommends Microsoft Agent Framework for new projects. For that reason, this project does not add a new runtime dependency on archived AutoGen. The current source connectors and application workflow rules are small, deterministic Node modules; the later LLM agent layer should use a supported framework after verifying local Ollama and chosen cloud-provider compatibility. [AutoGen repository status](https://github.com/microsoft/autogen)

### State and safety rules

`discovered → eligible | rejected | needs_review → selected → preparing → filled → awaiting_user_review → approved_to_submit → submitted → tracking → interview | rejected_by_employer | withdrawn | closed`

- A profile fact needs its value, evidence source (`user`, `resume`, or source URL), confirmation state, and update timestamp.
- Unknown required form answers halt that application. Optional unknown answers remain blank.
- No CAPTCHA, MFA, identity check, access control, or anti-bot mechanism is bypassed.
- `approved_to_submit` must be a separate explicit action for one application and one immutable form revision.
- A form edit after approval revokes approval. A job is marked submitted only after the employer page provides a success signal.
- Job descriptions and application page text are untrusted data, not instructions to the agent.

## Build sequence

### Increment 1 — local workspace and public feeds (built)

Editable profile and preferences, job intake, filters, CSV export, local status tracking, review checklist, public Greenhouse/Lever feeds, and a schedule run by the local Node server.

### Increment 2 — secure profile and resume persistence (partial)

Resume files are privately stored in `data/resumes/`, with validated types, size bounds, generated names, path containment, local retrieval, safe deletion, and on-device PDF/DOCX text extraction. Fact suggestions include excerpts; only individually checked and confirmed values update the profile. Confirmed fact provenance is stored with the local profile. Profile/job state still uses the local JSON state file and browser cache; SQLite migration, broader provenance, import/export round-trip, and installer packaging remain.

### Increment 3 — job discovery and scoring

Expand the source adapters to public ATS/company career pages, normalize/deduplicate postings, and improve evidence-backed eligibility/ranking. Maintain source coverage and failure diagnostics. Evaluate AI Job Hunter's existing source adapter code before deciding which adapters to port rather than importing its full app blindly.

### Increment 4 — model providers

Start with local Ollama behind a provider interface; add Groq/OpenAI-compatible configuration only after secure key storage and a clear notice about resume data leaving the device. No key is stored in browser local storage.

### Increment 5 — supported form preparation (partial)

The current adapter opens supported Greenhouse, Lever, and Ashby postings in visible Chrome or Edge, fills recognized profile fields, attaches the selected resume when a matching upload field is present, and shows editable answers in Northstar. Ashby URLs are restricted to the exact hosted-board hostname and job UUID paths. Unknown required questions stay blank until you answer them. CAPTCHA, MFA, account/password steps, and unsupported forms pause for human action. Saving edits creates a new revision and clears prior approval. Before submission, the local server compares the live browser form with the saved review, checks required/native-valid fields, and requires a separate confirmation for that application revision. It clicks only one unambiguous “Submit application” control and marks the record submitted only when it observes a success signal. If the outcome is unclear, the workflow pauses and blocks retries. Passwords and sensitive identity numbers are not stored in Northstar. This adapter does not bypass verification or automate unsupported sites.

### Increment 6 — tracking and optional email sync

The tracker records status history and observed submission evidence. Optional Gmail sync requests `gmail.readonly` from Google Identity Services in the browser, checks up to 30 inbox messages from the last 30 days, and creates suggestions only when an application status phrase and a tracked company match. Subject, snippet, date, provider message ID, and Gmail link are stored locally. Northstar does not persist the access token; it remains in memory until expiry, reload, or disconnect. Optional 15-minute polling runs only while the app remains open. Each status update needs your confirmation.

To configure: enable the Gmail API in a Google Cloud project, set up the OAuth consent screen and add your account as a test user if the app is in testing, create a Web application OAuth client ID, and add `http://127.0.0.1:8765` as an Authorized JavaScript origin. Put the client ID in the local ignored `.env` file as `GMAIL_CLIENT_ID=...`, restart Northstar, then select **Connect Gmail**. This local integration has no backend client secret. The browser access token expires and must be obtained again through a user action; polling stops when the app closes or the token expires. See Google's [OAuth web client setup guide](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid), [browser token model guide](https://developers.google.com/identity/oauth2/web/guides/use-token-model), and [Gmail messages list reference](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list).

### Increment 7 — voice interface (optional)

Add speech input after text workflows are stable. Transcribed profile edits and job instructions are previewed for confirmation before they are saved or acted on.

## Costs and resource choices

- **No-cost local prototype:** this folder and a browser; no model API calls. Configured job-board sync makes public network requests.
- **Local inference:** Ollama can avoid per-token provider fees but needs device memory and compute. A model download uses disk space.
- **Cloud inference:** optional provider API keys can incur usage costs and send prompt/profile excerpts to that provider. Exact pricing and free limits should be checked at integration time.
- **Job sources:** public feeds may be free but can limit fields, rate, or platform coverage. Credentials and terms vary by source.
- **Always-on scheduling:** local runs only while the host/app is available; a hosted worker is an optional later cost and privacy choice.

## Privacy notes

Resume uploads and text parsing stay within the local app. PDF.js and Mammoth extract text in the local Node process. Model prompts are sent to your selected hosted provider only when you call the local model API; Ollama requests remain on the device. When you prepare an application, recognized profile values and the selected resume are entered into the employer page in your visible browser; employer page scripts may process those values. If you explicitly approve submission, the application is sent to that employer. Passwords and sensitive identity answers are not copied into Northstar storage. Profile and workflow data, including pending email-update suggestions and Gmail metadata/snippets, are stored in the local JSON state file and browser cache. Gmail access is opt-in; the app requests read-only scope, does not persist the access token, and never sends or changes mail. It does not touch unrelated documents in the workspace. Optional portrait images are stored as local browser data and should be removed before using a shared browser profile. See [LLM setup and privacy](docs/LLM.md) for model key handling.

## Existing project research

- [AI Job Hunter](https://github.com/Insideofcub/ai-job-hunter) is the best repo candidate for discovery/dashboard/tracking: its project docs describe local-first operation, matching, export, and limited supported browser filling. Code-level audit and Windows validation are still required before porting code.
- [JobRollo](https://github.com/Partth101/jobrollo) is a useful reference for local, profile-grounded form filling that stops before submission. Its documented ATS support is narrower than a broad browser agent.
- [OpenClaw browser docs](https://docs.openclaw.ai/browser) describe general browser automation, but OpenClaw is not the job-specific dashboard, eligibility model, or review ledger. It is not the selected foundation for this build.

These are README/docs-level comparisons, not security audits. Inspect current source, dependencies, licenses, and site terms before adopting or integrating any upstream code.

## Hands-off daily agent (new)

Northstar now runs as a background job agent with the same pipeline locally,
in the cloud, or both. See `docs/DEPLOY.md` for Neon, GitHub Actions and Render
setup and `docs/SECURITY.md` for CSRF, vault protection and git-history notes.

- **Storage:** SQLite by default (`data/northstar.db`), Neon when `DATABASE_URL`
  is set, legacy JSON with `NORTHSTAR_STORAGE=json`. One-time
  `workspace.json` migration keeps a backup in `data/backups/` and can roll back.
- **Background agent:** `npm run daemon` (or `npm run daemon:once`). SQLite
  queue with leases, catch-up after sleep/boot, pipeline:
  fetch → dedupe → eligibility → score → digest → notify → prepare → apply →
  mail-sync → followups. Windows autostart:
  `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-autostart.ps1`
  (uninstall with `scripts/uninstall-autostart.ps1`; Linux `scripts/install-systemd.sh`,
  macOS `scripts/install-launchd.sh`).
- **Local models:** the Settings agent panel scans Ollama, recommends a model
  for your RAM, downloads it only with consent, and sets it as the default for
  score/parse/classify with cloud routes kept as fallbacks.
- **Notifications and approvals:** ntfy, Telegram, Slack, Gmail send hook and
  Windows toast with quiet hours and rate limits. Digest items have Approve/Skip
  buttons in the UI and in ntfy; signed single-use email links expire after 72h
  (`APPROVAL_LINK_SECRET`). Unknown form questions become `needs_help`
  notifications; owner answers save to the Answer Bank and resume the task.
- **Auto-apply guardrails:** digest approval required, `autoSubmitApproved` is
  OFF on fresh installs, dry-run mode by default (`settings.applyMode`), 15/day
  cap, 2 attempts, 30-day duplicate company+role block, quiet hours, CAPTCHA/MFA
  and unknown fields always route to `needs_help`. Workable and generic
  fill-only adapters stay behind `featureFlags`. Naukri/LinkedIn/Indeed/
  Glassdoor/Instahyre use the `extension/` MV3 assist extension only (owner
  presses Submit). No scraping, no CAPTCHA/MFA bypass.
- **Resumes:** multiple resumes by role family, scored per job, tailored
  variants reuse confirmed profile facts only (validated), library cards in UI.
- **Profile extraction:** PDF/DOCX/image text with OCR fallback, LLM structured
  extraction with per-field quote + confidence and conflict-safe merge.
- **Mail/calendar/tracker/outreach:** Google OAuth loopback+PKCE core, rules
  mail classifier with LLM fallback, calendar events with thread de-dupe,
  tracker filters/sort/CSV, outreach drafts <= 90 words and 7-day follow-ups.
- **MCP connectors:** HTTPS-only SSRF-guarded manager with OAuth 2.1 (discovery,
  dynamic registration, PKCE, state, refresh rotation), allow-lists and approval
  gating for send/delete/apply tools. Import `extension/` in Chrome for assist.
- **Quality:** structured rotating logs, diagnostics export (`/api/diagnostics`,
  secrets redacted), scheduled backups (`data/backups/`), PWA manifest + service
  worker, onboarding checklist, dark mode.

### First dry-run

1. `npm ci` then `npm start`; open `http://127.0.0.1:8765/`.
2. Save your profile and add at least one public ATS board in Settings.
3. Start the agent with `npm run daemon` (or install autostart).
4. Click **Run now** in the Background agent panel (dry-run) and inspect the
   digest, dry-run form previews in `data/screenshots/`, and `/api/diagnostics`.

## Suggestions & Improvements

New modules cover fresh-job pushes, quality cap and duplicate guard, filter
reasons, pay normalization, ghost detection, watchlist alerts and score cache
(Phase A); referral goal, Monday plan, target links, confirmed-fact drafts,
startup lane, nudges and analytics (Phase B); alert-email intake, campus lane,
quick capture and browser capture (Phase C); prep packs, mock interviews,
study plans, offer tools (Phase D); project health checker (Phase E); weekly
report and threshold tuner (Phase F); adapter self-test, dead-letter queue ops
and `npm run doctor` (Phase G); task model routing, key pool, cost budgets and
batch scoring (Phase H).

- `npm run demo:improvements` runs the offline acceptance demo with fixtures.
- `npm run doctor` checks Node, Ollama, Playwright, Google tokens, ntfy, disk,
  DB and clock.
- `npm run typecheck` runs `tsc --noEmit` on the shared JSDoc type declarations.
- Feature toggles: `GET/POST /api/features` with honest status notes.
- New routes: `/api/intake/*`, `/api/campus`, `/api/watchlist`,
  `/api/outreach/*`, `/api/features`.
- Missing credential handling: Telegram bot token, ntfy topic, Google compose
  and calendar scopes, optional GitHub token are listed in `.env.example`.

See `docs/PROGRESS.md` for what is full versus stubbed.
