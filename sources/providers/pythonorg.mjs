// Python.org Jobs public feed provider. Ported (MIT) concept from career-ops providers/pythonorg.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";

export default {
  id: "pythonorg",
  label: "Python.org Jobs",
  kind: "rss",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "pythonorg" || !entry.provider
      ? { board: "pythonorg" }
      : null;
  },
  async fetch(entry, ctx) {
    const xml = await ctx.http.text("https://www.python.org/jobs/feed/rss/", {
      source: "pythonorg",
    });
    const jobs = parseRss(xml, {
      source: "pythonorg",
      sourceName: "Python.org Jobs",
    });
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
