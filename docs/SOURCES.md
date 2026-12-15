# Job source support

## Supported now

- Greenhouse and Lever public company job boards.
- Ashby public job postings endpoint: [vendor API guide](https://developers.ashbyhq.com/docs/public-job-posting-api).
- Visible-browser application preparation for public Ashby job URLs is restricted to `jobs.ashbyhq.com` and UUID-shaped job paths. Ashby documents that published job postings have associated application forms: [job postings](https://docs.ashbyhq.com/job-postings) and [application forms](https://docs.ashbyhq.com/application-forms). The form adapter pauses on CAPTCHA, login, and verification barriers and requires per-application review and approval.
- SmartRecruiters public postings endpoint, explicitly constrained with `destination=PUBLIC`: [vendor API reference](https://developers.smartrecruiters.com/reference/v1listpostings).
- Remotive public remote jobs API. Responses retain Remotive as the source and link to its posting; requests are cached for six hours in-process. Remotive asks consumers to link back, attribute listings, and generally fetch at most four times daily: [API usage and terms](https://github.com/remotive-com/remote-jobs-api/blob/main/README.md).
- Arbeitnow public job board API.
- We Work Remotely programming jobs RSS feed.
- Hacker News Who is Hiring posts via Algolia's public search API.
- Gmail alerts placed under the user-created `jobalerts` label are parsed into manual-review-only job rows; the connector reads message bodies only for this label.

ATS boards are added by a user-provided board slug in Settings, for example `ashby:company-board`. The fetcher reads public JSON endpoints only; it does not log into job sites or submit applications.

The searchable starter list includes 150 role-relevant companies from [LastRound AI's ATS Company Directory](https://github.com/fyrosofttech/lastroundai-hiring-data/tree/main/ats-directory), used under CC BY 4.0. The underlying directory was last crawled in July–August 2026. These entries are historical candidates, not a claim that a board still exists today. Select only the companies you want; a sync checks their current public endpoints and removes a saved board only when its endpoint returns 404 or 410. Transient failures remain configured.

## Limits and deployment follow-up

Workable's documented [jobs API](https://workable.readme.io/reference/jobs) requires company API access and is not an unauthenticated public feed in this app; use a Workable alert email or add its posting URL manually. LinkedIn, Naukri, Indeed, Glassdoor, and similar login sites remain email-alert/manual-link sources, not crawlers.

The HTTP cache and circuit-breaker state currently lives in process memory. A restart clears it; scheduled cloud runs should persist source cache validators and rate counters.
