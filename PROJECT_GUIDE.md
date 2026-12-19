# Northstar | Project guide

**Start here when returning to the project.** Reviewed 20 December 2026 against [main at 2b12a61](https://github.com/Tharungowdapr/Job-search-demo/tree/2b12a610fb2eb26c99f9d6b8ad64d6c8514f4d84). The local checkout was clean and matched the remote main tip before this review. A matching commit covers tracked files only. It says nothing about installed dependencies, local secrets, database contents or a running deployment.

Northstar is a single-candidate job search and application manager. It discovers vacancies, evaluates preferences, prepares materials, attempts selected employer forms, and tracks replies. The main user journey is **profile → jobs → approval → application → evidence → follow-up**. The browser, scheduled worker and optional cloud entry point share business logic but execute different paths. For the proposed changes see [the product plan](docs/PRODUCT_PLAN.md).

## Current architecture

```mermaid
flowchart TD
  UI[Web pages and local store] --> API[Node HTTP server and routes]
  API -->|jobs/decide| Inline[Immediate prepare and apply]
  API -->|manual agent run| Q[(agent.db)]
  API -->|minute timer| Boards[Saved boards]
  D[Node daemon] <--> Q
  D --> Steps[Daily pipeline]
  Steps --> Boards
  Steps --> Scan[Provider scan and evaluation]
  Steps --> Mail[Mail and follow-ups]
  Steps --> Apply[Application handlers]
  Inline --> Apply
  Apply --> Policy[Policy and adapter checks]
  Policy --> Browser[Playwright on employer form]
  API <--> W[(Workspace store)]
  D <--> W
  Apply <--> W
  Cloud[Optional cloud worker] --> Steps
```

### Where to look first

| Question | Code path | What matters |
|---|---|---|
| How is the UI served? | `open-northstar.cmd` → `start.ps1`, `server.mjs`, `config/load-env.mjs` | Node 22+ per `package.json`. Default `127.0.0.1:8765`. The environment can change binding and storage. |
| Where does a button go? | `index.html`, `web/main.js` → `web/pages/`, `web/components/` → `web/store.js`, `web/api.js` → `routes/` | Follow the HTTP method **and registration order** in `server.mjs`. A second handler for the same path can be unreachable. |
| Where is the candidate record? | `routes/profile.mjs`, `routes/resumes.mjs`, `profile.mjs`, `resume-intake.mjs`, `resume-extract.mjs`, `resume-parser.mjs`, `resume-store.mjs` | Parsed facts, user edits, active résumé ID and uploaded file are separate. Verify the actual file selected by the submitter. |
| What finds jobs? | `sources.mjs`, `sources/`, `routes/discovery.mjs`, `routes/sources.mjs`, `intake/` | Saved company boards and registry search are distinct. Imported links may lead to aggregators instead of employer forms. |
| Who decides relevance? | `eligibility.mjs`, `eligibility-config.mjs`, `preferences.mjs`, `core/review.mjs`, `core/pay.mjs`, `sources/triage.mjs`, `sources/evaluator.mjs`, `agent/steps.mjs` | Fit, preference score, user decision and technical ability to apply are separate signals. |
| Who runs daily work? | `services/scheduler.mjs`, `agent/daemon.mjs`, `agent/queue.mjs`, `agent/steps.mjs`, `server.mjs` | The server also runs a smaller board sweep. Check which process set the last-run marker. |
| Who approves and applies? | `web/pages/jobs.js` → `routes/approvals.mjs` → `core/approvals.mjs` → `services/agent-run.mjs` → `apply/runner.mjs`, `apply/apply-handlers.mjs` | The main approval path can execute in the HTTP request. Compare `routes/applications.mjs` before changing either path. |
| Why did it stop? | `apply/adapters.mjs`, `apply/policy.mjs`, `browser-agent.mjs`, `web/pages/applications.js` | Check URL, mode, pause, cap, attempts, duplicates, required fields, file and employer confirmation. Prepared is a draft. |
| What handles optional services? | `llm/`, `mcp/`, `routes/google.mjs`, `services/gmail-sync.mjs`, `notify/`, `mail/` | Check provider permissions and connection health separately from agent status. A connected model does not add employer form support. |
| What else is here? | `extension/`, `tracker/`, `calendar/`, `interview/`, `outreach/`, `portfolio/`, `reports/`, `web/pages/career-tools.js` | Browser assistance and career tools are adjacent features. Preserve them independently of queue changes. |
| How is it tested? | `tests/`, `fixtures/`, scripts in `package.json`, `.github/workflows/` | Use isolated fixtures for `npm test`, `npm run lint`, `npm run typecheck` and `npm run test:adapters`. Review external actions before running smoke or probe scripts. |

## Storage after the database change

Read `storage/index.mjs` and `storage/sql-store.mjs` before relying on older descriptions of JSON in `docs/DATA_MODEL.md`.

| Store | Current role |
|---|---|
| `data/northstar.db` | Default SQLite workspace. The active record is `workspace_state` with ID `default`. `data_json` holds collections including jobs, applications, settings, profile and audit history. `revision` increments on save. The normalized tables can be empty while the app contains hundreds of jobs. |
| Postgres via `DATABASE_URL` | Optional SQL backend. Confirm the effective process environment first. No remote database was inspected for this review. |
| `data/workspace.json` | Legacy backend with `NORTHSTAR_STORAGE=json`, which takes precedence. Startup migration can import this file into an empty SQL store and writes a timestamped backup. `scripts/scan.mjs` still accesses this legacy path directly. |
| `data/agent.db` | Separate SQLite runs, tasks, leases and key/value state. This queue is distinct from applications in the workspace. The cloud worker uses an in-memory task queue. |
| `data/provider-health.db` | Separate provider health and run records. These indicate source activity, not proof of submission. |
| Files and configuration | Check `data/` for uploaded documents, evidence, backups, provider configuration and vault material. Keep these and `.env` private. A workspace JSON export alone cannot guarantee full recovery. |

Schema history is in `db/migrations/`. Read `0001` for initial tables, `0002` for the workspace snapshot and `0003` for leases, blobs and answers. A SQL save currently replaces the full snapshot. Treat parallel edits as a possible lost-update risk. Never manually populate the empty tables to fix an empty screen.

**Read-only check** in a SQLite viewer opened in read-only mode on the active database, or on a consistent backup

```sql
SELECT id, revision,
       json_array_length(data_json, '$.jobs') AS jobs,
       json_array_length(data_json, '$.applications') AS applications
FROM workspace_state WHERE id = 'default';

SELECT json_extract(value, '$.state') AS state, count(*) AS total
FROM workspace_state, json_each(data_json, '$.applications')
WHERE workspace_state.id = 'default' GROUP BY 1;
```

For a complete backup, stop writers, take consistent database backups including any outstanding WAL data, preserve document files and protect credentials separately. Verify a restore to an isolated directory with outbound actions disabled. Do not use an old JSON import as a shortcut to roll back current SQL data.

## Operational guide

1. **Check the active profile before enabling work.** Review the mode, old approvals, pending tasks, pause state, résumé file and enabled sources. Use an isolated test workspace for diagnosis. Starting a worker or clicking Run can process earlier decisions.
2. **Separate server from worker.** `npm start` runs the web server and board timer. `npm run daemon` runs the background worker. `scripts/install-autostart.ps1` registers and immediately starts the Windows logon task `NorthstarAgent` for the daemon. A running worker alone does not serve the UI. Check for an existing task before starting another.
3. **Check liveness.** `/api/health` checks the server. `/api/agent/status` and `/api/agent/runs` expose configuration and run history. Verify task progress and last success separately. On the phone, localhost points to the phone. The manifest and `web/sw.js` do not create a laptop connection.
4. **Trace discovery.** `DAILY_CHAIN` runs fetch → scan → dedupe → eligibility → score → digest → notify → prepare → apply → mail-sync → followups → weekly. Steps have switches. Fetch needs saved boards. Scheduled scan requires `scanEnabled`. A manual daily run can override the scan switch and includes later action steps.
5. **Trace one job.** Locate the job ID, its eligibility decision and URL, then applications by `jobId`, attempts, unknown fields, audit events and evidence. Compare the live `checkApplyPolicy` inputs. Greenhouse, Lever and Ashby have automatic adapters for specific HTTPS paths. SmartRecruiters and flagged Workable are classified for review. A recognized URL cannot guarantee that a given form will work.
6. **Treat ambiguity carefully.** For an uncertain submit, inspect employer confirmation or matching email before retrying. Keep sign-in, verification and unanswered personal claims with the user. A cancelled run alone does not prove what happened on a remote form.

When changing a workflow, update this map, the route contract and a fixture test together. Keep counts and one-time audit findings in the dated plan so this guide remains useful as data changes.
