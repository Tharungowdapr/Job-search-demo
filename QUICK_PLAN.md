# Northstar in one minute

**Recommendation — keep the app and rebuild the path from approval to confirmed submission.** Put that worker in a Windows tray app. Pair an installable phone web app to review, edit and approve from anywhere.

## Why approvals stall today

On 20 December 2026 the local workspace held 450 jobs, 14 approved and zero recorded submissions. Live submission was already enabled. Of the 14 approved, **12 point to unsupported listing pages**, **one Greenhouse form reached its attempt limit** and **one Greenhouse job has no application record**. Enabling more AI services cannot resolve those cases. Daily search is scheduled for 08:00 India time, but saved boards are empty and scheduled provider scanning is off.

Keep the current server on localhost. Review the old approvals before running any live work. The existing Prepare action can also approve a job. The planned upgrade will hold all prior approvals for a fresh decision.

## The experience to build

1. **Set up once.** Install Northstar on Windows. Import your résumé, confirm your profile, pay targets and work authorization, then pair your phone by QR.
2. **Review a daily shortlist.** See why each job fits, whether India remote or sponsorship is confirmed, compensation evidence and whether the laptop can submit it. Add a link or PDF from the phone.
3. **Approve once per batch.** Northstar previews the answers and actual PDF for each supported job. Edit any exceptions and tap **Approve & apply to 6**. No repeated confirmations for unchanged items.
4. **Leave the laptop to work.** Close the window. If the laptop sleeps, the phone shows “Waiting for laptop”. On wake, it validates the batch and continues. One login challenge or missing answer pauses that job only.
5. **Check the tracker.** See employer confirmations, jobs needing help and interview replies. A click without confirmation goes to “Check outcome” and is never retried blindly.

## Build order

| Order | Deliverable | How we know it works |
|---|---|---|
| 1 | Protect private files and separate draft, approval and send | Preview, search, link previews and stale approvals cannot send anything. |
| 2 | Repair discovery and eligibility | A daily search finds jobs without manual intervention. Invalid and unsupported roles are clearly labeled. |
| 3 | Build a durable batch queue with real form previews | A mixed selection survives closing and restarting the app with one result for every role. |
| 4 | Package the desktop worker | It starts at sign-in and shows search, queue and connection health from the tray. |
| 5 | Pair the phone and validate recovery | On mobile data, approve a batch while the laptop sleeps. On wake each valid item runs once. |

**First milestone** — demonstrate the complete batch flow against simulated employers, with real submissions disabled. The desktop and phone builds follow that proof.

[Current architecture](PROJECT_GUIDE.md) · [Detailed findings, design, rollout and acceptance checks](docs/PRODUCT_PLAN.md)
