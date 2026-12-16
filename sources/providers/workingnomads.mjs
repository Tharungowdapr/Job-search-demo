// Working Nomads public feed provider. Ported (MIT) concept from career-ops providers/workingnomads.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";
import { htmlToText } from "./_shared.mjs";

export default {
  id: "workingnomads",
  label: "Working Nomads",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "workingnomads" || !entry.provider
      ? { board: "workingnomads" }
      : null;
  },
  async fetch(entry, ctx) {
    const data = await ctx.http.json(
      "https://www.workingnomads.com/api/exposed_jobs/",
      { source: "workingnomads" },
    );
    const jobs = (Array.isArray(data) ? data : []).map((job) => ({
      externalId: String(job.id || job.url),
      title: job.title,
      company: job.company_name,
      location: normalizeLocation(job.location || "Remote").location,
      remote: true,
      url: job.url,
      applyUrl: job.url,
      postedAt: job.pub_date || undefined,
      description: htmlToText(job.description || ""),
      salaryText: "",
      employmentType: job.category_name || "",
      ats: "workingnomads",
    }));
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
