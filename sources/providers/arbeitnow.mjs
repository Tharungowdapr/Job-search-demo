// Arbeitnow public feed provider. Ported (MIT) concept from career-ops providers/arbeitnow.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";
import { htmlToText } from "./_shared.mjs";

export default {
  id: "arbeitnow",
  label: "Arbeitnow",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "arbeitnow" || !entry.provider
      ? { board: "arbeitnow" }
      : null;
  },
  async fetch(entry, ctx) {
    const data = await ctx.http.json(
      "https://www.arbeitnow.com/api/job-board-api",
      { source: "arbeitnow" },
    );
    const jobs = (data.data || []).map((job) => ({
      externalId: job.slug,
      title: job.title,
      company: job.company_name,
      location: normalizeLocation(job.location || "").location,
      remote: Boolean(job.remote),
      url: job.url,
      applyUrl: job.url,
      postedAt: job.created_at
        ? new Date(Number(job.created_at) * 1000).toISOString()
        : undefined,
      description: htmlToText(job.description || ""),
      salaryText: "",
      employmentType: (job.tags || []).join(", "),
      ats: "arbeitnow",
    }));
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
