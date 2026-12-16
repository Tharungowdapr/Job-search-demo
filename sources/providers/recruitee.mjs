// Recruitee public offers API. Ported (MIT) from career-ops providers/recruitee.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation } from "./_shared.mjs";

export default {
  id: "recruitee",
  label: "Recruitee",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    if (entry.provider === "recruitee" && (entry.slug || entry.board))
      return { slug: entry.slug || entry.board };
    const m = String(entry.careersUrl || entry.url || "").match(
      /([a-z0-9_-]+)\.recruitee\.com/i,
    );
    return m ? { slug: m[1] } : null;
  },
  async fetch(entry, ctx) {
    const slug =
      entry.slug ||
      entry.board ||
      entry.company?.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const data = await ctx.http.json(
      `https://${slug}.recruitee.com/api/offers/`,
      { source: "recruitee" },
    );
    if (!Array.isArray(data.offers))
      throw new Error("recruitee: unexpected schema");
    return data.offers.map((job) => {
      const loc = normalizeLocation(
        `${job.city || ""} ${job.country_code || ""}`,
        job.remote ? "remote" : "",
      );
      return {
        externalId: String(job.id),
        title: job.title,
        company: entry.company || slug,
        location: loc.location,
        remote: Boolean(job.remote) || loc.remote,
        url: job.careers_url || job.url,
        applyUrl: job.careers_apply_url || job.careers_url || job.url,
        postedAt: job.published_at || undefined,
        description: `${job.description || ""} ${job.requirements || ""}`,
        salaryText: "",
        employmentType: job.employment_type_code || "",
        ats: "recruitee",
      };
    });
  },
};
