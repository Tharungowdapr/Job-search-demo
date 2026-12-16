// Landing.jobs public feed provider. Ported (MIT) concept from career-ops providers/landingjobs.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";
import { htmlToText } from "./_shared.mjs";

export default {
  id: "landingjobs",
  label: "Landing.jobs",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "landingjobs" || !entry.provider
      ? { board: "landingjobs" }
      : null;
  },
  async fetch(entry, ctx) {
    const data = await ctx.http.json(
      "https://landing.jobs/api/v1/jobs?limit=50",
      { source: "landingjobs" },
    );
    const jobs = (Array.isArray(data) ? data : []).map((job) => ({
      externalId: String(job.id),
      title: job.title,
      company: job.company?.name || job.company_name || "",
      location: normalizeLocation(
        [job.city, job.country_code].filter(Boolean).join(", ") || "Remote",
      ).location,
      remote: true,
      url: job.url,
      applyUrl: job.url,
      postedAt: job.published_at || job.date || undefined,
      description: htmlToText(
        [job.description, job.main_requirements].filter(Boolean).join(" "),
      ),
      salaryText: job.salary_min
        ? `EUR ${job.salary_min}-${job.salary_max || job.salary_min}`
        : "",
      employmentType: job.contract_type || "",
      ats: "landingjobs",
    }));
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
