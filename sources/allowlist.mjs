// Per-provider host allowlists for fetch-guard. Extend when adding providers.
export const PROVIDER_HOST_ALLOWLIST = Object.freeze({
  greenhouse: ["greenhouse.io"],
  lever: ["lever.co"],
  ashby: ["ashbyhq.com"],
  smartrecruiters: ["smartrecruiters.com"],
  workable: ["workable.com"],
  rippling: ["rippling.com"],
  teamtailor: ["teamtailor.com"],
  recruitee: ["recruitee.com"],
  bamboohr: ["bamboohr.com"],
  breezy: ["breezy.hr"],
  workday: ["myworkdayjobs.com", "myworkdaysite.com"],
  remotive: ["remotive.com"],
  remoteok: ["remoteok.com"],
  jobicy: ["jobicy.com"],
  himalayas: ["himalayas.app"],
  workingnomads: ["workingnomads.com"],
  arbeitnow: ["arbeitnow.com"],
  landingjobs: ["landing.jobs"],
  weworkremotely: ["weworkremotely.com"],
  jobspresso: ["jobspresso.co"],
  nodesk: ["nodesk.co"],
  pythonorg: ["python.org"],
  wordpressjobs: ["wordpress.net"],
  hackernews: ["algolia.com"],
  "a16z-speedrun-talent": ["speedrun-talent-network.com"],
  wellfound: ["wellfound.com"],
  instahyre: ["instahyre.com"],
  internshala: ["internshala.com"],
  adzuna: ["adzuna.com"],
  jooble: ["jooble.org"],
});

export function allowedHostsFor(providerId) {
  return PROVIDER_HOST_ALLOWLIST[providerId] || null;
}
