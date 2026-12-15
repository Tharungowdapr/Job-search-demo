# Job source support

## Supported now

- Greenhouse and Lever public company job boards.
- Ashby public job postings endpoint: [vendor API guide](https://developers.ashbyhq.com/docs/public-job-posting-api).
- SmartRecruiters public postings endpoint, explicitly constrained with `destination=PUBLIC`: [vendor API reference](https://developers.smartrecruiters.com/reference/v1listpostings).
- Remotive public remote jobs API. Responses retain Remotive as the source and link to its posting; requests are cached for six hours in-process. Remotive asks consumers to link back, attribute listings, and generally fetch at most four times daily: [API usage and terms](https://github.com/remotive-com/remote-jobs-api/blob/main/README.md).
- Arbeitnow public job board API.
- We Work Remotely programming jobs RSS feed.
- Hacker News Who is Hiring posts via Algolia's public search API.
- Gmail alerts placed under the user-created `jobalerts` label are parsed into manual-review-only job rows; the connector reads message bodies only for this label.

ATS boards are added by a user-provided board slug in Settings, for example `ashby:company-board`. The fetcher reads public JSON endpoints only; it does not log into job sites or submit applications.

## Still to implement

Workable's public job endpoint availability varies by company/account; the documented `/spi/v3/jobs` route is not treated as an unauthenticated feed here. Add it only after confirming a supported public endpoint or user-provided API access. A verified company seed list remains pending. LinkedIn, Naukri, Indeed, Glassdoor, and similar login sites remain email-alert/manual-link sources, not crawlers.

The HTTP cache and circuit-breaker state currently lives in process memory. A restart clears it; the later worker/Neon phase must persist source cache validators and rate counters before scheduled cloud runs.
