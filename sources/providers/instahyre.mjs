// Instahyre provider — OFF BY DEFAULT. Owner approval required before enabling.
// Ported (MIT) from career-ops providers/instahyre.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Uses undocumented public endpoints; terms not verified; personal use; may break.
import { normalizeLocation } from "./_shared.mjs";

export default {
  id: "instahyre",
  label: "Instahyre",
  kind: "api",
  defaultEnabled: false,
  risk: "undocumented",
  status: "unverified",
  notice:
    "Uses undocumented public endpoints; terms not verified; personal use; may break.",
  detect(entry) {
    return entry.provider === "instahyre"
      ? { board: entry.board || entry.slug || null }
      : null;
  },
  async fetch(entry, ctx) {
    const data = await ctx.http.json(
      "https://www.instahyre.com/api/v1/job_search/?limit=30",
      { source: "instahyre" },
    );
    const list = data.objects || data.jobs || data.results || [];
    if (!Array.isArray(list) || !list.length)
      throw new Error("instahyre: no parseable public results");
    return list.map((job) => ({
      externalId: String(job.id),
      title: job.designation || job.title || "Role",
      company: job.company?.name || job.company || "Instahyre company",
      location: normalizeLocation(
        job.locations?.join(", ") || job.location || "India",
      ).location,
      remote: /remote/i.test(JSON.stringify(job.locations || "")),
      url: `https://www.instahyre.com/job-${job.id}/`,
      applyUrl: `https://www.instahyre.com/job-${job.id}/`,
      postedAt: job.created_at || undefined,
      description: job.job_description || job.description || "",
      salaryText: job.salary_range || "",
      ats: "instahyre",
    }));
  },
};
