// RemoteOK public feed provider. Ported (MIT) concept from career-ops providers/remoteok.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";
import { htmlToText } from "./_shared.mjs";

export default {
  id: "remoteok",
  label: "RemoteOK",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "remoteok" || !entry.provider
      ? { board: "remoteok" }
      : null;
  },
  async fetch(entry, ctx) {
    const data = await ctx.http.json("https://remoteok.com/api", {
      source: "remoteok",
    });
    const jobs = (Array.isArray(data) ? data : [])
      .filter((job) => job.id && job.position)
      .map((job) => ({
        externalId: String(job.id),
        title: job.position,
        company: job.company,
        location: normalizeLocation(job.location || "Remote").location,
        remote: true,
        url: job.url || `https://remoteok.com/remote-jobs/${job.id}`,
        applyUrl:
          job.apply_url ||
          job.url ||
          `https://remoteok.com/remote-jobs/${job.id}`,
        postedAt: job.date
          ? new Date(Number(job.date) * 1000 || job.date).toISOString()
          : undefined,
        description: htmlToText(job.description || ""),
        salaryText: job.salary_min
          ? `USD ${job.salary_min}-${job.salary_max || job.salary_min}`
          : "",
        employmentType: "",
        ats: "remoteok",
      }));
    return jobs.map((job) => ({ ...job, remote: job.remote ?? true }));
  },
};
