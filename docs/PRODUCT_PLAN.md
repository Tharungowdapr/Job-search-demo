# Northstar | Audit and implementation plan

**20 December 2026 · Baseline [2b12a61](https://github.com/Tharungowdapr/Job-search-demo/commit/2b12a610fb2eb26c99f9d6b8ad64d6c8514f4d84)** · [One-minute plan](../QUICK_PLAN.md) · [Current architecture](../PROJECT_GUIDE.md)

**Decision proposed.** Keep the existing Node app, browser automation, job sources, résumé tools, tracker and career screens. Make the laptop the only process allowed to send applications. Deliver the phone experience as an installable companion. Before packaging either, prove that one reviewed batch produces a trustworthy result per selected job.

The local main branch and the supplied GitHub repository's remote main pointed to the same commit. The working tree was clean before adding these documents. Git does not synchronize the local workspace database. The review covered the checkout, database selection, migrations, local aggregate data and critical execution paths. The desktop and phone designs below are proposals. No application was sent, no daemon was started for testing and no settings were edited.

## 1. Why pressing Approve has not worked

### Local evidence

The configured store resolved to SQLite. Counts came from the default workspace snapshot in `data/northstar.db`, rather than normalized tables. The workspace revision advanced during inspection. The counts below were rechecked while the app data was active. The review did not inspect a separate hosted database.

| Measurement | Result | Product implication |
|---|---|---|
| Job status | 423 new, 11 digested, 14 approved, 2 review = 450 | A decision on a job does not imply a corresponding application was created. |
| Stored eligibility | 281 fail, 168 review, 1 pass | 167 of 168 reviews include compensation review. All 14 approvals have pay uncertainty plus at least one other review reason. |
| Automatic adapter by stored job URL | 205 Greenhouse, 3 Ashby, 2 Lever, 240 unsupported | Only 210 URLs match automatic patterns. None of the 210 also has a stored eligibility pass. The single pass has an unsupported URL. URL recognition is only a first check. |
| Approved URLs | 5 Arbeitnow, 4 Jobicy, 3 Hacker News, 2 Greenhouse | 12 of 14 need an employer link or manual handoff. No better automatic route appeared by simply switching to the stored job apply URL. |
| Applications | 10 prepared, 2 needs_manual, 0 recorded submitted | Ten belong to approved jobs. The two manual records belong to jobs now in review. Zero recorded submissions does not prove an employer never received one. |
| Policy replay on the ten prepared records | 9 unsupported-ats, 1 max-attempts | No prepared item could advance. The Greenhouse item had 2 attempts and 18 entries in unknownFields. These need reinspection and may include repeated labels. |
| Remaining approved jobs | 3 unsupported and 1 Greenhouse with no linked application | The approval-to-application handoff is incomplete. Historical data does not prove why these four records are absent. |
| Attachments | 9 of 12 applications lack a résumé ID | The active ID is present on the simple profile and missing from the structured profile used for automatic selection. Verify actual uploads independently. |
| Saved mode and history | Live, auto-submit approved, unpaused. Retained log has 64 auto-submit-disabled blocks and 6 unsupported-ats blocks. | Those are historical events, not unique jobs. Turning live mode on again does not fix today's blockers. |
| Background queue | Two runs, 12 tasks, 3 done and 9 cancelled. Both apply tasks cancelled. No pending tasks at inspection. | Nothing in this queue was waiting to finish the backlog. Immediate HTTP attempts can occur outside it. |
| Daily search | 08:00 Asia/Kolkata, schedule on, 0 saved boards, 4 free source selections, scanEnabled false, no lastScheduledRunAt | The saved-board step has no inputs and automatic registry scan is disabled. A scheduled time is a poor health indicator. |

**Reconcile the existing 14 before any live rollout.** Preserve the original records, decisions, audit history and attempt counts. Quarantine all legacy approvals on upgrade. Resolve and verify direct links for the 12 aggregator listings, route any that remain unresolved to manual help, and create a preview for the missing Greenhouse record. For the other Greenhouse record, check evidence and matching mail for prior delivery before a new form inspection. Request a fresh decision for newly prepared packets. Do not turn the two unrelated manual records into automatic submissions.

### What the user sees and what the product should say

| Today | Proposed behavior |
|---|---|
| “Run a daily search” can look healthy even if both discovery steps are skipped. | “No active search sources” with **Choose sources**. Show last successful fetch, boards attempted, new jobs, partial failures and next occurrence. |
| A recommended role and a technically submittable role can look equally ready. | Separate **Fit**, **Work authorization**, **Pay evidence** and **Application method** on each card. Show the employer URL and timestamp. |
| Approve can leave the browser waiting for Playwright. | First review selected jobs and exact materials. Return a durable batch receipt immediately after approval. Stream changes or poll by sequence. |
| “Ready to apply” can describe a permanently blocked draft. | Persist a specific action like **Find employer link**, **Answer 2 questions**, **Check prior attempt** or **Waiting until 09:00**. |
| A mixed batch can look successful if any item succeeded. | Display totals that add up to the number selected. Let each total open exactly those records. |
| The user must understand workers, ports and settings. | Show a single readiness screen with server, worker, browser, sources, résumé and last sync. Offer repair in context. |

The reference is [NextHire's public home](https://app.nexthireconsulting.com/home) and its [published job workflow](https://www.nexthireconsulting.com/jobs/). It describes reusable profile answers, selected applications, automated form completion and tracking. Its [extension description](https://app.nexthireconsulting.com/extension-privacy-policy.html) also describes browser handoffs. These are product descriptions. No signed-in workflow or submission rate was independently verified. For Northstar, retain the user's final review before sending and make **one batch approval** sufficient for unchanged reviewed packets. Future discoveries never inherit it.

## 2. Reproduction notes and decisions

### Confirmed with isolated examples

| Case | Actual result | Required behavior |
|---|---|---|
| N02 · Send a synthetic failed-fit job to the first prepare handler with test mode on | HTTP 200, status became approved and an application record was created | Draft-only operation. No approval, no send. The second prepare handler in `routes/applications.mjs` has checks the first path bypasses. |
| N04 · Save the final answer on a waiting synthetic application using a copied in-memory workspace and disabled submission | The middle write contained `application_apply_blocked`. The final write contained only `application_answer_saved`. | Persist both events. The older caller must never overwrite the result of the nested worker. A lost real submission is a risk, not an observed incident. |
| N05 · Call policy with an approved synthetic job marked eligibility fail, an automatic adapter and auto-submit permission | Policy allowed it | Recompute eligibility and authorization before approving and sending, independent of UI filters. |
| N09 · Junior US software role with “We serve customers worldwide. Must be authorized to work in the United States. No sponsorship.” and USD 110,000 annually | The default eligibility function passed all five gates | Exclude the role when local authorization is required. Separate the hiring location from employer marketing text. |
| N10 · Junior India role, INR 26 LPA CTC and INR 19 LPA base | Compensation review despite clear split | Compare base and total independently. Preserve evidence and review genuinely ambiguous ranges. |
| N10 · Junior Berlin role with sponsorship available and EUR 105,000 annually | Visa passed while location remained in review | When relocation is enabled, resolve location and explicit sponsorship together, subject to other conditions. |
| N27 · Instantiate the same default steps used by the cloud entry point without scanner or mail callbacks | Even with scan enabled the steps returned scan-disabled and mail-sync-not-configured | Declare missing capabilities at startup. Never report a skipped required task as a successful sync. |

### Preferences needing a single source of truth

The current region editor writes a list and also copies the first enabled minimum to a single legacy field (`web/pages/settings-preferences.js`, lines 198–239). `core/match.mjs` reads regions. `eligibility-config.mjs` lines 104–145 can assign that minimum to both total and base and `eligibility.mjs` applies one USD threshold. The result is different decisions between screening paths. The India branch also always routes a clearly stated base to review. A conservative review should remain available without making every Indian role permanently uncertain.

| Choice | Observed or previously requested | Proposed handling before turning on live work |
|---|---|---|
| Role families | Saved families cover software, backend and AI/ML. Earlier request also includes DevOps. GenAI expands through AI/ML terms. | Show the resolved titles, including DevOps as a suggested addition. Preserve current selections until confirmed. |
| Experience | Current maximum is 0 years | Preserve fresher-only. Show separately how many opportunities would appear at 1–2 years. |
| India | Saved total ₹21 lakh. Effective base becomes ₹21 lakh. Earlier request was above ₹20 lakh total and ₹15–18 lakh base. | Offer separate minimum and preferred base fields. Confirm threshold inclusivity. Do not silently replace the newer saved total. |
| India-based remote | Saved remote USD 25,000 per year. One eligibility path uses USD 90,000. | Apply the remote minimum only when employment from India is explicit. Require review for ambiguous geography or currency. |
| Relocation | Saved abroad USD 90,000. Earlier target also included over EUR 90,000. | Keep separate USD and EUR floors and require sponsorship evidence. Relocation assistance alone is insufficient. Never infer foreign work rights. |

Run one deterministic eligibility service for discovery, digest, cards, preview and worker. It returns each gate, evidence, reason code, preference version and confidence. Rank entry-level role fit separately from eligibility. Reject explicit exclusions and clearly below-floor offers. Offer an explicit per-job exception for missing compensation if the user wants it. Do not infer salary or sponsorship or reuse sensitive answers globally.

## 3. Target design

```mermaid
flowchart LR
  Phone[Installable phone app] <-->|Authenticated HTTPS| Relay[Limited sync relay]
  Relay <-->|Desktop starts connection| Sync[Desktop sync client]
  UI[Desktop window and tray] --> Commands[Command service]
  Sync --> Commands
  Commands --> DB[(Local SQLite)]
  Scheduler[One daily scheduler] --> Search[Discovery and matching]
  Search --> DB
  DB --> Prep[Preview and validate]
  Prep --> DB
  DB --> Worker[Approved work only]
  Worker --> Browser[Local employer form]
  Browser --> Evidence[Receipt or outcome check]
  Evidence --> DB
  Mail[Optional mail sync] --> DB
  DB --> Sync
```

**Desktop.** Use Electron as a Windows tray shell around the existing web UI and a bundled Node runtime for the server and worker. This keeps the current JavaScript and Playwright investment. Choose compatible packaged native SQLite and Chromium builds, test the installer on a clean machine and measure idle resource use. Keep rendering isolated from credentials and Node privileges. Make startup at sign-in explicit, enforce a single instance, write runtime data under the user's local app data folder and offer pause, open, diagnostics, update and quit. Closing the window leaves the worker available. Quitting, signing out, sleeping and powering off stop local execution. The phone must show that difference.

**Discovery.** Use the existing registry, direct employer boards, permitted public feeds and connected sources. Prefer direct, current employer links. Track origin, canonical employer, requisition ID, location, original and final URL, last verification time and supported mode. Respect source access conditions, rate limits and opt-outs. Reuse manual link or description intake and offer the phone share action where supported. Validate the destination and employer before sending personal data. Preserve permissioned browser assistance for sites needing an account. Unsupported sites stay visible with a clear handoff.

**Preparation.** Preflight top matching jobs where form inspection is possible without submitting. First show an editable list of the applicant facts, supporting evidence, generated cover text, chosen résumé variant, final file, questions and missing answers. Make the source of every answer visible. Never guess a credential, work authorization, eligibility claim or consent. Rendering a tailored résumé must produce the exact PDF attached. A preview uses an immutable version of the employer, job, form, answers, attachments and relevant profile settings. If inspection requires login, show that action separately.

**Approval.** A checkbox selects. A single button **Approve & apply to N** authorizes exactly the reviewed versions listed in the tray. Excluded, unready and hidden items must be visible with their reasons. Keep a draft-only option. Reopen just the affected item if the destination, material question, selected file or applicant facts change. A question requiring changed content returns to review. A login-only interruption can resume the same packet if it still matches. Stop at CAPTCHA, sign-in, MFA and personal attestations.

**Execution and tracking.** Use a durable per-application queue. Check pause, cancellation, approval validity, duplicate key, local budget, page identity, form values and attachment immediately before action. Record intent first. Use explicit confirmation evidence, including employer receipt identifiers when available. Never claim exactly-once delivery from an external website. If delivery is ambiguous, freeze retries and reconcile with the employer portal or a matched confirmation email. Separate manually marked outcomes from employer-confirmed receipts. Keep interview and reply proposals connected to the correct job. An unconnected inbox must not block applications or imply a successful mail sync.

**Phone.** Deliver a responsive installable web app first. Use a trusted HTTPS origin, a short-lived QR invitation and explicit device confirmation on the laptop. Pair individual devices and allow revocation. The laptop initiates outbound sync. The relay holds only encrypted, expiring messages and minimal delivery metadata. Keep raw browser sessions, Gmail tokens and model keys on the laptop. Limit remote commands to reading the shortlist, adding links or PDFs, editing answers, approving a version, pausing and cancelling. Verify file type, size and actual content locally, then preview parsed facts before activation. Purge temporary uploads after import or expiry. Cache a versioned public shell only. Protect local drafts and clear them on sign-out.

Show **Saved on phone → Waiting for laptop → Received → Running → Confirmed / Needs you / Check outcome**. A relay acknowledgement is not a laptop acknowledgement. On reconnect, process revocations and cancellations before work, expire old commands and require a current packet version. If a pause is still in transit, say so. The proposed first version does not submit while the laptop is off. An always-on cloud executor would require a separate decision about browser credentials, cost and trust.

**Cost choices.** Start with SQLite, the existing rules, local models if desired, and the current browser adapters. Search, validation and tracking should work without an API key. Allow optional model providers only with a visible usage policy. For remote use, prototype with an existing trusted private network or a small authenticated relay. Budget for hosted sync, storage, signing and distribution if needed. No paid service is assumed or provisioned. Native app-store clients can follow if installation, notifications or document sharing prove insufficient.

## 4. Engineering handoff

### Data and command contracts

- **Immediate protection.** Restrict static responses to public assets. Keep local-only binding. Remove state-changing GET behavior and duplicate route ownership. Disable the inline submission path during migration. Require server-side authority for every action, including extension requests. Reject missing or empty application scopes.
- **Storage transition.** Introduce an additive migration after `0003`, starting with version-checked workspace writes. Use a transaction for each approval and its work item. Reuse the existing jobs, approvals, applications and status_events tables where practical, with an explicit mapping for legacy states outside the current SQL constraints. Preserve original IDs and source history. Stage packet versions, batches, batch items, attempts, work leases, device commands and outgoing events in the same authoritative database. Add unique constraints on command ID, application intent and attempt number. Keep normalized records authoritative per migrated domain and generate the legacy read model for remaining pages.
- **Durability.** Use one writable application queue in the same transaction as approvals. Drain or quarantine the old `agent.db` work without replay. Limit the old queue to non-application work during the transition. Never send work from both queues. Claim using conditional writes, renew leases periodically, and require the current owner and generation for completion. A task must wait for its own dependencies. A blocked job cannot stall its siblings.
- **Recovery.** On restart check unfinished attempts first. A pre-click failure with proof of no submit can retry with backoff and a bounded attempt budget. A recorded intent whose click outcome is unknown goes to reconciliation. Late completions cannot resurrect a cancelled item. Cancel before click stops the attempt. After a click, keep the evidence and explain that cancellation cannot undo a submitted form.
- **Delivery.** After each transaction publish a sequenced, redacted event through an outbox. Clients can reconnect from the last acknowledged sequence. Store audit evidence and expiry separately from user-facing labels. Do not forward full HTML, signed links or personal answers into notifications or ordinary logs.

| Proposed API | Contract |
|---|---|
| `POST /api/search-runs` | Start discovery only. Return run ID, selected sources and next progress URL. The same service handles the daily occurrence. |
| `POST /api/packets/preview` | Explicit job IDs in, one draft or blocker per ID out. No consent granted. |
| `PATCH /api/packets/{id}` | Require an expected version. Return new version, material changes and readiness. |
| `POST /api/batches` | Accept a client command ID, action and nonempty list of reviewed packet IDs and versions. Return 202 only after durable receipt. A repeated identical command returns the original receipt. Reject conflicting reuse. |
| `GET /api/batches/{id}` | Return item states, evidence references, reason codes, retry times and last sequence. Counts reconcile to the receipt. |
| `POST /api/batches/{id}/cancel` and `POST /api/agent/pause` | Scope cancellation explicitly. Return acknowledged and in-flight items separately. |
| `POST /api/items/{id}/answers` | Require question ID and version. Never assign to the first waiting application. Show review diff and opt-in reuse scope. |
| `GET /api/readiness` | Return last server and worker heartbeat, browser, storage, sources, clock, schedule, mail and model readiness with repair actions. |
| Pairing and sync | Short-lived pairing invitation, device-bound credential, revocation, signed command ID, sequence, expiry and packet version. No remote full-workspace PUT or arbitrary browser commands. |

### State model

| From | Event | Result |
|---|---|---|
| Discovered | Score, verify location and pay, find employer form | Excluded, review required, manual route or preparing |
| Preparing | Read the actual form and build materials | Needs input or ready for review |
| Ready for review | Explicit batch approval of this version | Queued with immutable packet reference |
| Queued | Quiet hours, offline, quota or interruption | Waiting with next eligible time, or needs user action |
| Queued | Revalidation succeeds | Running, then durable submit intent |
| Running | Changed question, attachment or destination | Revised draft for affected application only |
| Submit intent | Employer confirmation | Confirmed with evidence and timestamp |
| Submit intent | Crash, timeout or ambiguous response | Check outcome, no automatic resend |
| Confirmed | Correlated inbox update or manual update | Tracking, screening, interview, offer or closed with history |

Separate discovery status from application state, employer pipeline stage and delivery status. A job may be eligible but manual, submitted but awaiting a reply, or approved on the phone while the laptop is offline.

## 5. Delivery plan

Estimates below are rough engineering days for one developer familiar with the code. They exclude external approvals, signing delays and new site-specific automation beyond the three existing automatic adapters. Re-estimate after the first vertical slice. Phase order is the dependency order. P0 items across **all** phases must close before enabling real submission.

| Phase and tickets | Lead responsibility | Effort | Exit requirement |
|---|---|---|---|
| A · Contain N01–08 | Backend and data | 4–7 days | Private assets excluded, review separated from sending, stale writes detected, pause respected, safe restart behavior specified and tested in a sandbox. |
| B · Match N09–17 | Discovery and product | 5–8 days | One daily search and one eligibility result with evidence. Reclassify the existing backlog in a copy. No live retries. |
| C · Prepare N18–22 | Browser automation and UX | 5–9 days | Editable real form preview, matching file, scoped questions and explicit selected batch. |
| D · Queue N23–28 | Backend and integration | 6–10 days | Durable receipt, per-item progress, no duplicate sends under crash simulation, mail status and local-time limits. Defer paid cost accounting if paid routes stay off. |
| E · Desktop N29–30 | Windows packaging | 4–7 days | Clean installation, single worker, recovery after sleep or update and verified restore. |
| F · Phone N31–33 | Mobile web and sync | 6–10 days | Pair, add a job or document, edit, approve, pause, revoke and resume over mobile data. |
| G · Release N34 | QA and product | 3–5 days | Staged validation, outcome review, rollback drill and explicit opt-in for a limited real pilot. |

**Indicative range** of 33–56 engineering days for the full scope. The first usable release is a local reviewed batch on a proven adapter. Phone and installer work should reuse that contract. No independent agent framework migration is required. Assign separate responsibilities to discovery, eligibility, preparation, execution and tracking workers with a single deterministic permission check.

### First pull requests

1. Add fake-workspace route tests for the failed-fit prepare case, answer overwrite and read-only approval preview. Restrict static serving. Introduce an explicit dry-run transport that cannot reach an employer. Keep the new worker disabled.
2. Add a migration fixture with the observed state distribution and anonymized records. Introduce version checks, a transaction-backed receipt and a held legacy state. Prove the existing UI reads the same data before and after migration.
3. Deliver one vertical slice with a fake Greenhouse page, one unsupported job, one changed field and one uncertain response. Implement the preview tray and one receipt. Demonstrate that refreshing or closing the page does not duplicate work. Run the remaining discovery and queue tickets before any external pilot.

### Rollout, rollback and checks

- **Baseline.** Stop writers during the migration window. Make a consistent backup of workspace, queue, document and evidence files. Record schema versions, counts and unresolved records. Test a restore in isolation. Compare restored IDs and relationships, not just totals.
- **Shadow run.** With all outbound sends disabled, compare new classifications to old ones. Explain every changed authorization, pay and adapter decision. Preserve all four approved jobs without linked records and both manual records. Run the migration twice to prove idempotence.
- **Automated checks.** Extend `tests/eligibility*.test.mjs`, `tests/approvals.test.mjs`, `tests/apply-*.test.mjs`, `tests/browser-agent-*.test.mjs`, `tests/agent-*.test.mjs`, `tests/storage.test.mjs` and `tests/cloud.test.mjs`. Add a route integration suite using a fake browser, synthetic mail, a controllable clock and disconnected devices. Run lint, typecheck and the complete suite against isolated data.
- **Pilot.** Enable one proven adapter at a time after an explicit decision to go live. Start with one freshly reviewed application. Inspect its PDF and receipt. Then test a small mixed batch. Preserve the manual handoff for unsupported or ambiguous sites. A newly supported site must pass its own fixture suite before a readiness label changes.
- **Rollback.** Pause and stop the worker, preserve the event ledger and uncertain intents, revoke outstanding commands and disable the new execution path. Revert the UI to a read-only compatibility view. Restore the backup only into a separate workspace for reconciliation. Never restart from a pre-submit snapshot with an empty receipt history.
- **Success measures.** Require one outcome per selected job, zero unapproved submissions, zero duplicate clicks in crash and replay tests, and evidence for every automatic confirmation. Record daily scheduled searches completed with at least one successful provider, unique eligible roles, resolvable employer links, approval-to-confirmation rate, exception reasons, median user time per batch and interview rate by source. Count manual and uncertain cases separately. First measure a baseline over seven active days before setting coverage or interview targets.

**End-to-end acceptance example.** Ten roles are selected. Six have complete reviewed packets, two require new answers, one needs a login and one has no supported application URL. The button offers to apply to six. While the laptop sleeps the phone shows six pending delivery. On wake, five receive confirmations and one times out after a click. The tracker shows five confirmed, one to check, two waiting for answers, one login and one manual handoff. Those ten reconcile to the original selection. Restarting sends none of the five confirmed or the uncertain one again.

## 6. Detailed issue register

The IDs match the editable Excel plan. **Observed** comes from local state, **Reproduced** from isolated examples, **Code** from implementation inspection, **Risk** describes a possible failure and **Gap** is proposed functionality. P0 blocks live automation, P1 is required for the intended product and P2 can wait if the affected option stays off. Code locations refer to the baseline commit.

### N01 · Contain · P0 · Risk

**The server can serve private project files outside data/. API sign-in does not cover the static handler.**

Serve a built public directory only. Keep configuration, source, databases and backups outside it. Synthetic private files cannot be served. The UI and OAuth callbacks still work.

*Evidence* — server.mjs 415–483

### N02 · Contain · P0 · Reproduced

**Prepare can approve a failed-fit job. Two handlers own prepare and answers. Live settings can lead to submission.**

Register each method and path once. Separate preview, edits and permission to send. Preparing or editing any job creates zero approvals and sends nothing in either mode.

*Evidence* — server.mjs 326–330, 397 · routes/approvals.mjs 92–130 · routes/applications.mjs 30,170

### N03 · Contain · P0 · Risk

**Opening a valid confirmation link can save decisions and trigger work. A link preview could consume it.**

Use a read-only landing page. Confirm by authenticated POST with scoped, expiring, single-use authority. Repeated previews change nothing. Replaying a confirmed command returns its receipt.

*Evidence* — routes/approvals.mjs 481–515

### N04 · Contain · P0 · Reproduced

**Saving an answer can overwrite the newer apply result with the old draft. A blocked event vanished in memory.**

Commit the answer and event once. Enqueue revalidation by ID. Never write the stale object after a run. Answer, blocked reason and latest attempt all survive reload. A sent application stays sent.

*Evidence* — routes/approvals.mjs 232–257

### N05 · Contain · P0 · Reproduced

**Policy accepts a failed eligibility result given an approved status. Bulk decisions can replace terminal states.**

Centralize hard exclusions, review exceptions, terminal states and approval of one exact version. A failed authorization, previously sent role or changed packet cannot enter the send queue.

*Evidence* — core/approvals.mjs 108–154 · apply/policy.mjs 40–65

### N06 · Contain · P0 · Risk

**Pause still drains due tasks. The web sweep ignores pause. Long batches use old settings.**

Check pause at claim and immediately before sending. Propagate cancellation. Show any click already in flight. Pause midway through a batch. No further submit clicks occur after acknowledgement.

*Evidence* — agent/daemon.mjs 264 · server.mjs 503 · apply/apply-handlers.mjs 568–658

### N07 · Contain · P0 · Risk

**Settings saves, scans and workers replace the full snapshot without checking the revision. Newer work can disappear.**

Use versioned partial updates and transactional writes. Fail closed on migration read errors. Two stale clients cannot overwrite a newer receipt. A failed load never imports legacy data.

*Evidence* — web/store.js 199 · routes/workspace.mjs 22–54 · storage/sql-store.mjs 28–45

### N08 · Contain · P0 · Risk

**Automatic attempts and success may remain in memory through the batch. Restarting could repeat a send.**

Record intent before click and evidence immediately after. Hold uncertain outcomes for reconciliation. Kill a fake worker before and after click. No second click occurs after an ambiguous result.

*Evidence* — apply/apply-handlers.mjs 654–760 · browser-agent.mjs 668–825

### N09 · Match · P0 · Reproduced

**A US role mentioning worldwide customers passed despite explicit local authorization and no sponsorship.**

Use job-specific geography and exclusion evidence before broad text matches. Check remote scope separately. US-only fixture fails. Explicit India remote passes location. Conflicting evidence needs review.

*Evidence* — eligibility.mjs 299–388

### N10 · Match · P1 · Reproduced

**Clear INR base and total still require review. A sponsored Berlin job also remains in location review.**

Parse total, base, period and currency separately. Reconcile relocation with confirmed sponsorship. 26 LPA total and 19 base can pass. Unlisted pay stays unknown. Sponsored relocation is recognized.

*Evidence* — eligibility.mjs 339–387, 391–557

### N11 · Match · P1 · Observed

**Daily schedule is on with no saved boards and provider scan off. Four free source choices do not enable the scan.**

Use one search configuration, source preview and warning when no source will run. Scheduled search with a free feed and zero company boards fetches that feed and records results.

*Evidence* — agent/steps.mjs 85–90, 232–275 · web/pages/settings-general.js

### N12 · Match · P1 · Risk

**Server and daemon share a last-run marker for different workloads. Manual agent run also queues apply.**

Give discovery one scheduler and its own occurrence key. Separate search, approved work and mail. One catch-up after sleep, zero sends on Search now, same behavior with the window closed.

*Evidence* — server.mjs 503–577 · routes/agent.mjs 92–129 · agent/steps.mjs 35

### N13 · Match · P1 · Code

**CLI scan writes legacy JSON. Manual search adds MCP providers that the default daemon scan omits.**

Share workspace, provider factory, permissions and cleanup across all search paths. CLI and UI show identical IDs. An enabled fixture connector works on the scheduled run.

*Evidence* — scripts/scan.mjs 49 · routes/sources.mjs 78–110 · agent/daemon.mjs 29–65

### N14 · Match · P1 · Code

**Repeated samples start at the same entries. Manual search clears the resumable checkpoint even after interruption.**

Persist rotating source cursors, cooldowns and interrupted checkpoints by configuration version. A bounded run reaches the final board across cycles. A timeout resumes from the last checkpoint.

*Evidence* — agent/daemon.mjs 42–65 · routes/sources.mjs 120–126 · sources/scanner.mjs

### N15 · Match · P1 · Observed

**12 of 14 approved links are unsupported. The UI can show an alternative link while automation uses the original.**

Resolve the verified employer posting before approval. Use that single URL for adapter, preview and send. A verified direct replacement works end to end. An unrelated employer or unresolved link stays manual.

*Evidence* — routes/approvals.mjs 410 · apply/apply-handlers.mjs 379,595 · browser-agent.mjs 319

### N16 · Match · P1 · Risk

**URL dedupe drops later records without remapping references. Company and title alone can block different openings.**

Prefer employer and requisition ID. Merge aliases and linked records transactionally. Flag weaker matches. Two mirrors merge with their history. Two distinct requisitions with the same title remain available.

*Evidence* — agent/steps.mjs 91–106, 283–300 · apply/policy.mjs 9–24, 77–94

### N17 · Match · P1 · Code

**The settings table advertises Workday and per-site caps. Digest, policy and browser use different capability rules.**

Generate every badge, limit and available action from one capability and policy response. No unsupported role promises automatic submission. The drawer and worker agree on the same URL.

*Evidence* — web/pages/settings-advanced.js 60–72 · core/review.mjs 179 · apply/adapters.mjs · browser-agent.mjs 16

### N18 · Prepare · P1 · Observed

**Nine of 12 applications lack a résumé ID. The default lives on a different profile. A tailored preview may differ from the file.**

Resolve one default and per-job overrides. Build and freeze the selected PDF. Verify that exact attachment. Preview and uploaded bytes match. Missing files block approval with a replacement action.

*Evidence* — application-resume.mjs · web/pages/profile.js 606 · apply/apply-handlers.mjs 187,381,466

### N19 · Prepare · P0 · Code

**Draft fields can be synthetic. Saved radio answers are skipped and replay errors can be swallowed.**

Inspect real fields without submitting. Validate required controls, choices and final values against the reviewed packet. Changed answer, new question, unchecked consent or failed replay stops only that item.

*Evidence* — apply/apply-handlers.mjs 213–289, 366–378 · browser-agent.mjs 353–558

### N20 · Prepare · P0 · Risk

**A task reply targets the first waiting application. Answer reuse defaults broadly. Resume can requeue a completed task.**

Bind replies to task, application, version and field. Require explicit scope for reuse. Resume only waiting work. Answer the second of two similar questions. Only that job changes. Completed tasks remain terminal.

*Evidence* — apply/apply-handlers.mjs 310–349 · routes/agent.mjs 203–240 · agent/queue.mjs 249

### N21 · Prepare · P1 · Observed

**Continue checks stored fields only. Nine unsupported drafts and one exhausted draft can look ready indefinitely.**

Persist every blocker, next action and retry time. Revalidate actual readiness on changes without resetting attempts. The ten drafts show nine link issues and one recovery case. Continue cannot loop back to false readiness.

*Evidence* — routes/approvals.mjs 450 · web/pages/applications.js · apply/apply-handlers.mjs 607–641

### N22 · Prepare · P1 · Risk

**Filtering the list keeps hidden selections. The approval action sends all selected IDs without showing their titles together.**

Show a batch review tray with every selected employer, hidden count, final packet and remove action. Select A, filter to B, approve only B. A is visible in the tray until removed and never sent by accident.

*Evidence* — web/pages/jobs.js 425–436, 465–541

### N23 · Queue · P0 · Observed

**Four approved jobs have no application. The main request runs work inline and fallback can truncate IDs or hide startup failure.**

Write approvals, individual work items and receipts in one transaction. Require an explicit nonempty ID list. Close UI immediately and resend the request. Every selected item has one receipt, including rejected items.

*Evidence* — routes/approvals.mjs 49–88 · services/agent-run.mjs 8–84

### N24 · Queue · P0 · Risk

**A slow worker can outlive its lease. Late completion is accepted. Task order alone cannot enforce dependencies.**

Use atomic claims, renewed leases, owner generation checks and predecessor conditions. Fail closed if ownership changes. Two workers, a long task and a retry yield one valid owner. Failed preparation blocks only its dependent send.

*Evidence* — agent/queue.mjs 163–222 · agent/daemon.mjs 88,139 · storage/sql-store.mjs 50–70

### N25 · Queue · P1 · Code

**Applied totals include blocked attempts. A single successful item hides other failures in the batch message.**

Report confirmed, waiting, needs input, manual, failed and uncertain separately. Link each count to rows. One sent plus three blocked reports one confirmed and three blocked after reload.

*Evidence* — apply/apply-handlers.mjs 686,755–760 · web/store.js 293–317

### N26 · Queue · P1 · Code

**Daily cap uses a different setting and UTC dates. Quiet hours and caps can leave prepared rows with no next run.**

Unify settings and budget reservations by local day. Defer temporary blocks to a visible next eligible time. A custom cap holds across concurrent jobs and resets at local midnight. A quiet-hours item resumes once.

*Evidence* — web/store.js 40 · apply/policy.mjs 40–79

### N27 · Queue · P1 · Reproduced

**Default cloud steps skip scan and mail with missing handlers. A completed workflow can mask skipped work.**

Keep desktop authoritative. Disable unsupported cloud schedules or explicitly inject handlers and report skipped capabilities. Cloud readiness fails for absent required handlers. Local mail fixtures update the correct tracker record once.

*Evidence* — worker/cloud.mjs 66–87 · agent/steps.mjs 268,671 · .github/workflows/agent-mail.yml

### N28 · Queue · P2 · Code

**Scoring records zero cost. A configured paid model could appear free. Connector health is separate from task success.**

Use known pricing or mark unknown cost. Default to rules or local models and expose connector-specific failures. A free-only policy makes zero paid calls. A provider outage leaves discovery available.

*Evidence* — agent/steps.mjs 165–195 · llm/model-routing.mjs

### N29 · Desktop · P1 · Gap

**The Windows logon task starts a daemon only. The browser can be unreachable with no explanation.**

Package a single-instance Windows tray supervisor, local server and worker. Surface separate health and repair controls. After login without a terminal, discovery runs with the window closed. A busy port or crash has an actionable message.

*Evidence* — scripts/install-autostart.ps1 · start.ps1 · routes/agent.mjs 42–74

### N30 · Desktop · P1 · Gap

**Runtime, browser files, backups and user data need an upgrade and recovery path outside the source checkout.**

Bundle compatible Node, SQLite and Chromium. Migrate to a per-user folder with a restore drill. Avoid duplicate startup tasks. Install, upgrade and restore on a clean Windows account. Jobs, evidence and résumé files survive with work paused.

*Evidence* — package.json · workspace-backup.mjs · storage/index.mjs

### N31 · Phone · P1 · Gap

**The phone has no paired remote command channel. Localhost links point to the phone itself.**

Use a trusted HTTPS companion, short-lived pairing and outbound desktop sync. Restrict commands and allow revocation. A paired phone on mobile data can read its shortlist. A revoked device cannot create a new command.

*Evidence* — server.mjs 67–70 · agent/daemon.mjs 188 · manifest.webmanifest

### N32 · Phone · P1 · Gap

**Phone approvals need delivery status and protection from stale or repeated commands while the laptop sleeps.**

Add signed versioned commands, durable IDs, expiry, acknowledgements and a visible offline state. Double tap, disconnect, wake and edit the résumé. One receipt survives and the outdated approval requires review.

*Evidence* — web/store.js 139–177 · routes/approvals.mjs · proposed relay

### N33 · Phone · P1 · Gap

**Offline shell omits imported pages. Users need to add links and upload documents remotely without silently changing approvals.**

Build a versioned shell and secure inbox for job links, descriptions and PDFs. Verify uploads on desktop. Install on Android and iOS. Offline drafts survive. Importing a new PDF requires review before activation.

*Evidence* — web/sw.js 1–60 · web/main.js 20 · routes/intake.mjs · routes/resumes.mjs

### N34 · Release · P1 · Gap

**Module tests alone cannot prove that the complete phone to desktop workflow is safe or usable.**

Add end-to-end fake employers and inbox, mixed batches, upgrade rehearsal and outcome metrics. Roll out per adapter. Every selected item has an outcome. Zero duplicate or unapproved sends and no automatic retry of uncertain submissions.

*Evidence* — tests/agent-queue.test.mjs · tests/cloud.test.mjs · tests/reliability.test.mjs

## 7. Scope of verification

- Read-only SQLite quick checks returned ok for northstar.db, agent.db and provider-health.db. Foreign-key checks returned no violations. They cannot validate references inside JSON. The two aggregate queries in the architecture guide were exercised against the local store.
- All 14 focused tests passed with `node --test tests/apply-adapters.test.mjs tests/apply-policy.test.mjs tests/approvals.test.mjs tests/eligibility-config.test.mjs tests/eligibility.test.mjs`. These tests cover individual functions. The additional examples in section 2 revealed integration and wording cases outside that coverage.
- The analysis followed the main UI, routes, storage, scheduler, browser, provider, tracking and packaging paths. It did not execute the full test suite, exercise live third-party integrations, access a hosted database, sign in to NextHire, or test real submissions, a Windows installer or a paired phone. No private file was requested through the static server. No disclosure is asserted. The backlog is prioritized by likely impact and evidence. It is not a guarantee that every defect has been found.
