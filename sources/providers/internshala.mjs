// Internshala provider — OFF BY DEFAULT. Owner approval required before enabling.
// Ported (MIT) from career-ops providers/internshala.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Uses undocumented public endpoints; terms not verified; personal use; may break.
import { normalizeLocation } from "./_shared.mjs";

export default {
  id: "internshala",
  label: "Internshala",
  kind: "api",
  defaultEnabled: false,
  risk: "undocumented",
  status: "unverified",
  notice:
    "Uses undocumented public endpoints; terms not verified; personal use; may break.",
  detect(entry) {
    return entry.provider === "internshala"
      ? { board: entry.board || entry.slug || null }
      : null;
  },
  async fetch(entry, ctx) {
    const data = await ctx.http.json(
      "https://internshala.com/internships/matching-preferences/?page=1",
      { source: "internshala" },
    );
    const list = Array.isArray(data.internships) ? data.internships : [];
    if (!list.length)
      throw new Error("internshala: no parseable public results");
    return list.slice(0, 30).map((job) => ({
      externalId: String(job.id),
      title: job.profile || job.title || "Internship",
      company: job.company_name || job.company || "Internshala company",
      location: normalizeLocation(
        job.location_names?.[0] || job.location || "India",
      ).location,
      remote: /work from home/i.test(job.work_from_home || ""),
      url: `https://internshala.com/internship/detail/${job.id}`,
      applyUrl: `https://internshala.com/internship/detail/${job.id}`,
      postedAt: job.start_date || undefined,
      description: job.description || "",
      salaryText: job.stipend || "",
      employmentType: "internship",
      ats: "internshala",
    }));
  },
};
