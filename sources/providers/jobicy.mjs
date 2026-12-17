// Jobicy public feed provider. Ported (MIT) concept from career-ops providers/jobicy.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { htmlToText, normalizeLocation } from "./_shared.mjs";

export default {
  id: "jobicy",
  label: "Jobicy",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "jobicy" || !entry.provider
      ? { board: "jobicy" }
      : null;
  },
  async fetch(entry, ctx) {
    const geo = String(entry?.geo || "").trim();
    const endpoint = `https://jobicy.com/api/v2/remote-jobs?count=50${
      geo ? `&geo=${encodeURIComponent(geo)}` : ""
    }`;
    const data = await ctx.http.json(endpoint, { source: "jobicy" });
    const jobs = (data.jobs || []).map((job) => ({
      externalId: `${job.id}${geo ? `-${geo}` : ""}`,
      title: job.jobTitle,
      company: job.companyName,
      location: normalizeLocation(job.jobGeo || "Remote").location,
      remote: true,
      url: job.url,
      applyUrl: job.url,
      postedAt: job.pubDate || undefined,
      description: htmlToText(job.jobDescription || job.jobExcerpt || ""),
      salaryText: job.annualSalaryMin
        ? `USD ${job.annualSalaryMin}-${job.annualSalaryMax || job.annualSalaryMin}`
        : "",
      employmentType: (job.jobType || []).join(", "),
      ats: "jobicy",
    }));
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
