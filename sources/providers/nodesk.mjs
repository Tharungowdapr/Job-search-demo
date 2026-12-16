// NoDesk public feed provider. Ported (MIT) concept from career-ops providers/nodesk.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";

export default {
  id: "nodesk",
  label: "NoDesk",
  kind: "rss",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "nodesk" || !entry.provider
      ? { board: "nodesk" }
      : null;
  },
  async fetch(entry, ctx) {
    const xml = await ctx.http.text("https://nodesk.co/remote-jobs/index.xml", {
      source: "nodesk",
    });
    const jobs = parseRss(xml, { source: "nodesk", sourceName: "NoDesk" });
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
