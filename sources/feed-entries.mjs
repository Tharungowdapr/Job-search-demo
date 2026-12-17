// Extra entries for free public remote-job feeds. Jobicy publishes one public
// API and accepts a `geo` filter, so we query it for several regions/countries
// to surface remote and abroad roles without any paid portal or scraping.
export const FEED_ENTRIES = Object.freeze({
  jobicy: [
    {
      provider: "jobicy",
      board: "jobicy-worldwide",
      geo: "",
      label: "Worldwide",
    },
    { provider: "jobicy", board: "jobicy-usa", geo: "usa", label: "USA" },
    {
      provider: "jobicy",
      board: "jobicy-canada",
      geo: "canada",
      label: "Canada",
    },
    {
      provider: "jobicy",
      board: "jobicy-europe",
      geo: "europe",
      label: "Europe",
    },
    { provider: "jobicy", board: "jobicy-uk", geo: "uk", label: "UK" },
    { provider: "jobicy", board: "jobicy-asia", geo: "asia", label: "Asia" },
    {
      provider: "jobicy",
      board: "jobicy-australia",
      geo: "australia",
      label: "Australia",
    },
  ],
});

export function mergeFeedEntries(entriesByProvider = {}) {
  for (const [providerId, entries] of Object.entries(FEED_ENTRIES)) {
    if (!entriesByProvider[providerId]?.length)
      entriesByProvider[providerId] = entries.map((entry) => ({ ...entry }));
  }
  return entriesByProvider;
}
