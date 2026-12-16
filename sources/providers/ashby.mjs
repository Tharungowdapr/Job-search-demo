// Ashby public posting API provider. Ported (MIT) from career-ops providers/ashby.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, normalizeSalaryText } from "./_shared.mjs";

export default {
  id: "ashby",
  label: "Ashby",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    const m = String(entry.careersUrl || entry.url || "").match(
      /ashbyhq\.com\/([a-z0-9_.-]+)/i,
    );
    if (m) return { board: m[1] };
    if (entry.provider === "ashby" && (entry.board || entry.slug))
      return { board: entry.board || entry.slug };
    return null;
  },
  async fetch(entry, ctx) {
    const board =
      entry.board ||
      entry.slug ||
      entry.company?.toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (!board) throw new Error("ashby: board slug required");
    const data = await ctx.http.json(
      `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`,
      { source: "ashby" },
    );
    return (data.jobs || []).slice(0, 500).map((job) => {
      const loc = normalizeLocation(
        job.location || "",
        job.isRemote ? "remote" : "",
      );
      return {
        externalId: String(job.id),
        title: job.title,
        company: entry.company || board,
        location: loc.location,
        remote: Boolean(job.isRemote) || loc.remote,
        url: job.jobUrl,
        applyUrl: job.applyUrl || job.jobUrl,
        postedAt: job.publishedAt || undefined,
        description: job.descriptionPlain || job.descriptionHtml || "",
        salaryText: normalizeSalaryText(
          job.compensation?.summary || job.compensationTierSummary || "",
        ),
        employmentType: job.employmentType || "",
        ats: "ashby",
      };
    });
  },
};
