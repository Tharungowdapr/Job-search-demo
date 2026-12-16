// We Work Remotely public feed provider. Ported (MIT) concept from career-ops providers/weworkremotely.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";

export default {
  id: "weworkremotely",
  label: "We Work Remotely",
  kind: "rss",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "weworkremotely" || !entry.provider
      ? { board: "weworkremotely" }
      : null;
  },
  async fetch(entry, ctx) {
    const xml = await ctx.http.text(
      "https://weworkremotely.com/remote-jobs.rss",
      { source: "weworkremotely" },
    );
    const jobs = parseRss(xml, {
      source: "weworkremotely",
      sourceName: "We Work Remotely",
    });
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
