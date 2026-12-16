// Himalayas public feed provider. Ported (MIT) concept from career-ops providers/himalayas.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";
import { htmlToText } from "./_shared.mjs";

export default {
  id: "himalayas",
  label: "Himalayas",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "himalayas" || !entry.provider
      ? { board: "himalayas" }
      : null;
  },
  async fetch(entry, ctx) {
    const data = await ctx.http.json(
      "https://himalayas.app/jobs/api?limit=50",
      { source: "himalayas" },
    );
    const jobs = (data.jobs || []).map((job) => ({
      externalId: String(job.guid || job.id || job.applicationLink),
      title: job.title,
      company: job.companyName,
      location: normalizeLocation(
        (job.locationRestrictions || []).join(", ") || "Remote",
        job.locationRestrictions?.length ? "remote" : "",
      ).location,
      remote: true,
      url: job.applicationLink || job.url,
      applyUrl: job.applicationLink || job.url,
      postedAt: job.pubDate || undefined,
      description: htmlToText(job.description || job.excerpt || ""),
      salaryText: job.minSalary
        ? `USD ${job.minSalary}-${job.maxSalary || job.minSalary}`
        : "",
      employmentType: job.employmentType || "",
      ats: "himalayas",
    }));
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
