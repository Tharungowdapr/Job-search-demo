// Remotive public feed provider. Ported (MIT) concept from career-ops providers/remotive.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";
import { htmlToText } from "./_shared.mjs";

export default {
  id: "remotive",
  label: "Remotive",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "remotive" || !entry.provider
      ? { board: "remotive" }
      : null;
  },
  async fetch(entry, ctx) {
    const data = await ctx.http.json(
      "https://remotive.com/api/remote-jobs?limit=100",
      { source: "remotive" },
    );
    const jobs = (data.jobs || []).map((job) => ({
      externalId: String(job.id),
      title: job.title,
      company: job.company_name,
      location: normalizeLocation(job.candidate_required_location || "Remote")
        .location,
      remote: true,
      url: job.url,
      applyUrl: job.url,
      postedAt: job.publication_date
        ? new Date(job.publication_date).toISOString()
        : undefined,
      description: htmlToText(job.description || ""),
      salaryText: job.salary || "",
      employmentType: job.job_type || "",
      ats: "remotive",
    }));
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
