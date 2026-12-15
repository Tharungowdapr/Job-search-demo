# Northstar — Next Steps

This plan takes the current local prototype toward a usable, dependable job-search assistant. The first active implementation item is **Step 1** below. Steps that need account configuration are identified explicitly; Northstar must not silently invent profile facts or bypass an employer's access controls.

## Current state

- **Built:** local Node app; editable profile, resume storage and reviewable extraction; Greenhouse, Lever, Ashby, and SmartRecruiters boards; no-key public feeds; a searchable 150-company ATS starter catalog; labeled Gmail job-alert import; prompt-based search; profile-aware explainable match scoring; native Google Jobs/LinkedIn Jobs search links; eligibility evidence; shortlist/tracker; supported Greenhouse/Lever/Ashby form preparation; per-application submit approval; SQLite/Neon schema foundation; and `make worker-once`.
- **Still illustrative:** starter job rows are examples. Catalog board slugs were checked in July–August 2026; select preferred companies and sync to recheck live availability before treating listings as open vacancies.
- **Not integrated:** Google Jobs/LinkedIn result import or application API, voice input, hosted recurring workers, Neon migration from the JSON workspace, and installer packaging. Google/LinkedIn buttons only open native searches. Model inference and optional grounded application answer drafts are integrated; live-provider and employer-form verification still needs user configuration.
- **User setup needed for Gmail:** enable Gmail API in a Google Cloud project, configure OAuth consent and test users as needed, create a Web OAuth client, authorize `http://localhost:8765`, paste its client ID into Settings, and choose Connect Gmail.
- **Accuracy constraint:** the employer/title/dates of the Vehicle Re-ID internship remain unknown. Keep those fields blank until supplied. Overseas roles must explicitly accept applications from India and state sponsorship; remote roles must allow an India-based worker.

## Ordered completion plan

### 1. Add opt-in inbox monitoring for an open session — implemented; requires OAuth setup

- Off-by-default setting checks Gmail every 15 minutes after the user connects.
- Reuses Gmail's read-only OAuth token; never stores it or attempts a background refresh.
- Stops monitoring when the token expires, the app disconnects Gmail, or the user turns the option off.
- Continue to show all email-derived status changes as pending suggestions. The user confirms or dismisses each one.
- Keep the search limited to recent inbox mail and the existing low message cap; save only deduplication IDs and relevant message metadata/snippets.
- Still requires the Google OAuth client setup in Step 2; no mailbox has been connected or read during this implementation.

### 2. Finish Google OAuth activation

- Enable the Gmail API and create the OAuth Web client described above.
- Connect the user's own account, confirm the requested scope is read-only, and review sample suggestions for false matches.
- Improve company/role matching only with explicit evidence; keep ambiguous matches unmatched for manual entry.
- Decide later whether an authorized-code server flow with refresh tokens is warranted. That requires secure local credential storage and a separate privacy review; it is not part of session monitoring.

### 3. Make job discovery useful with real postings

- Use the prompt search for Remotive/Arbeitnow or add the target Greenhouse and Lever board IDs in Settings. Google Jobs and LinkedIn searches open native platform pages; import interesting postings by URL/manual entry.
- Add more first-party ATS/career-site connectors where their public feeds or APIs permit it.
- Research Google Jobs and other source terms/access before implementation; use official or permitted sources, not anti-bot workarounds.
- Add deduplication, expired-posting handling, source links, and a visible “last checked” time.
- Keep LinkedIn/Indeed integration out until a compliant, authorized interface is available.

### 4. Tighten eligibility and ranking

- Preserve source excerpts for seniority, location, remote-from-India eligibility, visa sponsorship, salary currency, pay period, and base versus total compensation.
- Treat missing or unclear facts as **needs review**, never as a pass.
- Add editable preference settings and explain every pass/fail/unknown decision on each job card.
- Confirm the application's location/sponsorship answers from the user's supplied facts before any real submission.
- Profile-based relevance and separate eligibility filters are implemented. Location/pay preferences are editable and their provenance is recorded with a bounded change history; CSV now preserves the preference snapshot alongside source details, relevance reasons, and eligibility gate evidence.

### 5. Complete candidate profile and resume workflow

- Let the user confirm missing personal facts and the Vehicle Re-ID internship employer/title/dates when available.
- Keep multiple uploaded resume versions, choose a version per job, and preserve the original files.
- Generate tailored resume and cover-letter drafts only from confirmed facts; show a diff and require review before saving or attaching.
- Versioned local workspace backup and validated restore are implemented, including compatibility with legacy backups and a confirmation step before replacement.
- Per-job uploaded resume selection is implemented for supported application preparation; generated SDE/ML resume exports remain fact-grounded previews/downloads.
- Remaining: the Vehicle Re-ID internship employer/title/dates are not in the repository; keep them blank until the user supplies them. Real browser review of generated exports remains a manual validation step.

### 6. Complete application workflow coverage

- Expand form adapters only for employer sites that permit the interaction and whose fields can be inspected reliably.
- Ashby visible-form preparation is now supported for the exact jobs.ashbyhq.com host and UUID paths; SmartRecruiters remains discovery-only pending a candidate-facing automation review.
- Verify every filled field against the exact application revision and keep unknown answers blank.
- Preserve the per-application final review and approval gate. Never auto-submit jobs the user has not selected and approved.
- Pause for CAPTCHA, MFA, login, unclear questions, unsupported forms, or uncertain submission outcomes; prevent duplicate retries until checked.
- Add a clear receipt/evidence timeline and manual status correction with timestamps.

### 7. Add optional model and voice providers

- Verify provider model names, key persistence, failure behavior, and fallback in the local Settings UI; provider adapters and encrypted key storage are implemented.
- Verify grounded drafting against a configured provider and permitted test form; unit tests cover citations, editing, and the existing per-application approval gate.
- Add optional voice input only after text flows are stable; preview the transcription before applying profile edits or actions.

### 8. Improve reliability, privacy, and packaging

- Move the local workspace from a single JSON file to SQLite with schema migrations, safe writes, and backup/restore.
- Add structured local logs, retry limits, idempotency, recovery after restart, and user-visible failure messages.
- Review local server security, file permissions, OAuth/token handling, CSP, and data deletion behavior.
- A simple Windows launcher (`open-northstar.cmd`) and first-run instructions are now included; a full Windows installer remains.
- On this Windows setup, Northstar now binds to IPv4 loopback (`127.0.0.1`) because IPv6 `localhost:8765` was unresponsive; the launcher and README use the working address.
- Perform component, integration, security, and real-browser checks only after the relevant external credentials and test postings are configured. Do not submit test applications to employers.

## Completion criteria

Northstar is ready for routine use when it can discover current eligible listings from configured permitted sources; explain each eligibility decision with evidence; prepare a selected application from confirmed facts; show and validate the exact form before requiring per-job approval; record verified submission outcomes; suggest relevant email updates without changing status unless confirmed; recover its local data safely; and report unsupported or uncertain cases clearly.

Fully unattended application submission is **not** the target safety behavior: job discovery and form preparation may run automatically, but each final submission remains tied to a job the user selected and reviewed.
