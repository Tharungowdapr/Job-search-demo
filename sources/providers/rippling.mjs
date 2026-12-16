// Rippling public ATS board API provider (extra public feed).
// Ported (MIT) concept from career-ops providers/rippling.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation } from "./_shared.mjs";

export default {
  id: "rippling",
  label: "Rippling",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    if (entry.provider === "rippling" && (entry.slug || entry.board))
      return { slug: entry.slug || entry.board };
    return null;
  },
  async fetch(entry, ctx) {
    const slug =
      entry.slug ||
      entry.board ||
      entry.company?.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const data = await ctx.http.json(
      `https://api.rippling.com/platform/api/ats/v1/board/${encodeURIComponent(slug)}/jobs`,
      { source: "rippling" },
    );
    if (!Array.isArray(data)) throw new Error("rippling: unexpected schema");
    return data.map((job) => {
      const loc = normalizeLocation(
        job.location?.display_name || job.workLocation?.displayName || "",
      );
      return {
        externalId: String(job.uuid || job.id),
        title: job.name,
        company: entry.company || slug,
        location: loc.location,
        remote: loc.remote,
        url: job.url || `https://ats.rippling.com/${slug}/jobs/${job.uuid}`,
        applyUrl:
          job.url || `https://ats.rippling.com/${slug}/jobs/${job.uuid}`,
        postedAt: job.createdAt || undefined,
        description: job.description?.role || job.description || "",
        salaryText: "",
        employmentType: job.employmentType || "",
        ats: "rippling",
      };
    });
  },
};
