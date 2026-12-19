# Known limits

- CAPTCHAs and human checks cannot be solved automatically.
- Portals that require a logged-in browser session may stop an automatic apply. Northstar asks you for help instead.
- Job boards and MCP servers set their own API and OAuth rules. Some hosted MCP servers reject third-party sign-in apps.
- Google apps in Testing status have a 7-day refresh-token limit.
- Live application submission is off by default. Dry-run mode is the safe default.
- The app does not scrape Google Jobs, LinkedIn, Naukri, or Indeed. It opens pre-filled searches and reads replies from email or pasted links.
- OCR and PDF parsing depend on file quality.
- AI budget warn/stop values are saved and shown with usage totals, but the router does not yet hard-block a call when a budget is crossed; dollar cost is recorded only when a provider reports it (currently null).
- Privacy mode (`Settings > AI > Keep personal data local`) limits private tasks (resume reading, answer drafts, job scoring, email classification) to Ollama or providers marked pii-safe. Free-tier provider limits change often; check each provider page.
- Outreach drafts, negotiation notes and practice scoring are local helpers. Northstar never sends messages; outreach messages are copied and logged by you. Practice scores are heuristic rubric hints, not hiring predictions.
- Offer email parsing is best-effort pattern matching on pasted text; always check pay, dates and clauses against the real offer letter.
- Study blocks from a prep pack are saved in Northstar's local calendar list, not pushed to Google Calendar.
- `job-export.mjs` and `services/logger.mjs` are covered by tests but not wired into the running app yet.
- `llm/model-routing.mjs` is now used by the scoring step (budget check + usage recording) and the weekly report push.
- Fresh install on Windows: plain `npm ci` may try to compile better-sqlite3 with node-gyp and fail when Visual Studio build tools are missing. Use `npm ci --ignore-scripts` (better-sqlite3 13.2.0 ships bundled prebuilds for win32-x64; verified in a fresh clone with Node 24.14.1).
