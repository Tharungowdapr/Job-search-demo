// Known public live targets used by `npm run probe` / `probe:all` and tests.
// Each target was checked once during development and its trimmed response is
// saved under tests/fixtures/providers/<id>.json.
export const PROBE_TARGETS = Object.freeze({
  greenhouse: {
    provider: "greenhouse",
    company: "Anthropic",
    board: "anthropic",
  },
  lever: { provider: "lever", company: "Lever Demo", board: "leverdemo" },
  ashby: { provider: "ashby", company: "Linear", board: "linear" },
  smartrecruiters: {
    provider: "smartrecruiters",
    company: "SmartRecruiters",
    slug: "SmartRecruiters",
  },
  workable: {
    provider: "workable",
    company: "Hugging Face",
    slug: "huggingface",
  },
  bamboohr: {
    provider: "bamboohr",
    company: "Fly.io",
    board: "flyio",
    slug: "flyio",
    maxDetails: 2,
  },
  breezy: {
    provider: "breezy",
    company: "Reiss",
    board: "reiss",
    slug: "reiss",
  },
  workday: {
    provider: "workday",
    company: "Salesforce",
    board: "salesforce",
    tenant: "salesforce",
    site: "External_Career_Site",
    host: "salesforce.wd12.myworkdayjobs.com",
    careersUrl:
      "https://salesforce.wd12.myworkdayjobs.com/External_Career_Site",
    limit: 5,
    maxDetails: 3,
  },
  rippling: { provider: "rippling", company: "Rippling", slug: "rippling" },
  teamtailor: { provider: "teamtailor", company: "Podimo", slug: "podimo" },
  remotive: { provider: "remotive" },
  remoteok: { provider: "remoteok" },
  jobicy: { provider: "jobicy" },
  himalayas: { provider: "himalayas" },
  workingnomads: { provider: "workingnomads" },
  arbeitnow: { provider: "arbeitnow" },
  landingjobs: { provider: "landingjobs" },
  weworkremotely: { provider: "weworkremotely" },
  jobspresso: { provider: "jobspresso" },
  nodesk: { provider: "nodesk" },
  pythonorg: { provider: "pythonorg" },
  wordpressjobs: { provider: "wordpressjobs" },
  hackernews: { provider: "hackernews" },
  "a16z-speedrun-talent": { provider: "a16z-speedrun-talent" },
  recruitee: {
    provider: "recruitee",
    company: "HelloPrint",
    slug: "helloprint",
  },
});
