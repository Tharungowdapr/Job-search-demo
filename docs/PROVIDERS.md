# Providers

Provider contract (`sources/providers/*.mjs`):

```js
export default {
  id, label, kind: "api" | "rss" | "parser",
  defaultEnabled, risk: "public-api" | "undocumented" | "tos-unverified",
  detect(entry), fetch(entry, ctx) // -> RawJob[]
};
```

`RawJob = { externalId, title, company, location, remote, url, applyUrl, postedAt?, description?, salaryText?, employmentType?, ats? }`.

## Status from the live probe (`npm run probe:all`, 2026-12-16)

| Provider             | Status | Sample jobs | Notes                                                                              |
| -------------------- | ------ | ----------- | ---------------------------------------------------------------------------------- |
| greenhouse           | OK     | 720         | `?content=false`; fixture `tests/fixtures/providers/greenhouse.json`               |
| lever                | OK     | 10          | fixture `lever.json`                                                               |
| ashby                | OK     | 32          | fixture `ashby.json`                                                               |
| smartrecruiters      | OK     | 2           | fixture `smartrecruiters.json`                                                     |
| rippling             | OK     | 773         | fixture `rippling.json`                                                            |
| teamtailor           | OK     | 11          | fixture `teamtailor.json`                                                          |
| remotive             | OK     | 11          | fixture `remotive.json`                                                            |
| remoteok             | OK     | 100         | fixture `remoteok.json`                                                            |
| jobicy               | OK     | 50          | fixture `jobicy.json`                                                              |
| himalayas            | OK     | 20          | fixture `himalayas.json`                                                           |
| workingnomads        | OK     | 40          | fixture `workingnomads.json`                                                       |
| arbeitnow            | OK     | 300         | fixture `arbeitnow.json`                                                           |
| landingjobs          | OK     | 50          | fixture `landingjobs.json`                                                         |
| weworkremotely       | OK     | 100         | fixture `weworkremotely.json`                                                      |
| jobspresso           | OK     | 10          | fixture `jobspresso.json`                                                          |
| nodesk               | OK     | 10          | fixture `nodesk.json`                                                              |
| pythonorg            | OK     | 20          | fixture `pythonorg.json`                                                           |
| wordpressjobs        | OK     | 8           | fixture `wordpressjobs.json`                                                       |
| hackernews           | OK     | 120         | fixture `hackernews.json`                                                          |
| a16z-speedrun-talent | OK     | 50          | fixture `a16z-speedrun-talent.json`                                                |
| workable             | EMPTY  | 0           | probe slug `talently` returned 0 jobs; provider works only with a valid board slug |
| recruitee            | BROKEN | 0           | probe slug `probe-unverified` returned HTTP 404; needs a real tenant slug          |

20 of 22 probed providers returned live jobs. Fixtures are trimmed live responses saved under `tests/fixtures/providers/`; unit tests never use the network.

## Stubbed or config-required providers

These ship as stubs with honest status labels and stay disabled until configured:

- **Config required:** darwinbox (tenant + companyId), keka (two-step feed id), zoho-recruit, turbohire, ripplehire, workday, bamboohr, breezy, eightfold, oraclecloud, successfactors, getro, consider, builtin.
- **Blocked / unverified:** techinasia (blocked), workable (empty on probe slug), recruitee (broken on probe slug).
- **Opt-in OFF by default:** instahyre, internshala, wellfound. Notice shown in Settings: "uses undocumented public endpoints; terms not verified; personal use; may break". They are never enabled by migration or scheduled runs; enabling requires the owner toggle plus explicit consent, which is audit-logged.
- **Alert-email only (no provider):** Naukri, LinkedIn, Glassdoor, Indeed.

## Health, circuit breaker and pacing

- Registry validates every provider on startup and skips files starting with `_`.
- Circuit opens after 3 consecutive failures and half-opens after 5 minutes.
- Health rows live in `data/provider-health.db` (`provider_health`, `provider_runs`).
- Shared HTTP client: ETag/Last-Modified cache, per-host pacing (1 req/sec + jitter), retry/backoff on 429/5xx honoring Retry-After, 20s timeout, 5MB response cap, robots.txt for non-API HTML fetches, Cloudflare/403/429 detection marks the provider `blocked` without evasion.
- Scheduled runs always exclude opt-in providers.

## Commands

- `npm run probe -- <provider>` — probe one provider and save a trimmed fixture.
- `npm run probe:all` — probe all providers with a probe target, print the OK/BROKEN table, write fixtures and health rows.
- `npm run scan` — zero-token scan of enabled providers (`--since 7`, `--company X`, `--dry-run`, `--verify`, `--resume`).
- `npm run catalog:verify` — resolve catalog slugs, mark dead entries, write `data/catalog-verify-report.json`.
- `npm run eval:golden` — run the 20-JD golden set against the mock model (`--local` uses Ollama).
- `npm run license:check` — verify attribution headers and NOTICE/ATTRIBUTION docs.
