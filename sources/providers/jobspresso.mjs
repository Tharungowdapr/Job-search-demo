// Jobspresso public feed provider. Ported (MIT) concept from career-ops providers/jobspresso.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";

export default {
  id: "jobspresso",
  label: "Jobspresso",
  kind: "rss",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "jobspresso" || !entry.provider
      ? { board: "jobspresso" }
      : null;
  },
  async fetch(entry, ctx) {
    const xml = await ctx.http.text("https://jobspresso.co/?feed=job_feed", {
      source: "jobspresso",
    });
    const jobs = parseRss(xml, {
      source: "jobspresso",
      sourceName: "Jobspresso",
    });
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
