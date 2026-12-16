// WordPress Jobs public feed provider. Ported (MIT) concept from career-ops providers/wordpressjobs.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";

export default {
  id: "wordpressjobs",
  label: "WordPress Jobs",
  kind: "rss",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "wordpressjobs" || !entry.provider
      ? { board: "wordpressjobs" }
      : null;
  },
  async fetch(entry, ctx) {
    const xml = await ctx.http.text("https://jobs.wordpress.net/feed/", {
      source: "wordpressjobs",
    });
    const jobs = parseRss(xml, {
      source: "wordpressjobs",
      sourceName: "WordPress Jobs",
    });
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
