# Sources and scanning

## Board policy

- Public APIs and public feeds are enabled by default when verified.
- **Instahyre, Internshala and Wellfound** ship **OFF** by default behind a Settings toggle with the notice: "uses undocumented public endpoints; terms not verified; personal use; may break". They are never enabled by migration or scheduled runs until the owner turns each on and accepts the notice (logged in the audit trail).
- **Naukri, LinkedIn, Glassdoor and Indeed** stay alert-email-only. Northstar does not automate logged-in sessions, bypass CAPTCHA/anti-bot walls, or use stealth.
- Every non-API HTML fetch and liveness fetch respects robots.txt (fail closed on 5xx/network errors) and per-host pacing.

## Scan pipeline (`npm run scan`)

1. Fetch enabled providers concurrently with bounded concurrency and per-host pacing.
2. Run every posting through `security/posting-guard.mjs` before scoring, tailoring, drafting or prompt storage. Blocked posts are dropped with a reason; suspicious posts are flagged and excluded from auto-apply.
3. Normalize fields (India-aware city aliases, remote/India-remote, salary text, UTC timestamps, first-seen fallback with "date unknown").
4. Dedupe by canonical apply URL, company+title+location hash, and fuzzy title similarity; merged jobs keep `sources[]`.
5. Apply blacklist/whitelist and hard filters, insert new jobs as `new`.
6. Store a `scan_runs` summary (checked boards, new jobs, failed providers with errors, zero LLM tokens, duration). Exit code 2 only if every provider failed.
7. Overall budget defaults to 10 minutes with checkpoint/resume (`data/scan-checkpoint.json`) so a sleep or shutdown mid-run continues instead of restarting.

## Liveness and upkeep

- `--verify` and the weekly sweep use API/HEAD first; Playwright headless only when robots allow. 404/410 and "position filled" patterns mark a job `expired`.
- Dead/empty boards auto-disable after repeated failures or empty runs and raise a notification.
- Repost/ghost detection flags the same text re-appearing or jobs open >60 days; `closing-soon` flags deadlines within 48 hours.
- Role-change radar watches list changes at watchlist companies; funded-company discovery uses public structured feeds only and is review-first (never auto-add).

## Scheduling

- Local daemon mode runs the same scan command with catch-up.
- Fallback: `scripts/schedule-scan.ps1` registers a Windows Task Scheduler daily 07:30 task.
- Cloud mode runs `npm run scan` in GitHub Actions.

## Catalog

`seed/companies.json` has 430 entries, prioritizing India and India-remote friendly product companies and startups. The original 150 entries keep the LastRound AI ATS directory attribution (CC-BY-4.0). The 280 added India candidates are marked `verified: false` until `npm run catalog:verify` resolves each slug and marks dead entries.

`discover-ats` flow: paste a careers URL or company name into `POST /api/companies`; the registry detects provider/slug, previews up to 5 jobs, and adds the company only when `confirm: true`.
