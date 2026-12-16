// Workable public widget API provider. Ported (MIT) from career-ops providers/workable.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { htmlToText, normalizeLocation } from "./_shared.mjs";

export default {
  id: "workable",
  label: "Workable",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    if (entry.provider === "workable" && (entry.slug || entry.board))
      return { slug: entry.slug || entry.board };
    const m = String(entry.careersUrl || entry.url || "").match(
      /apply\.workable\.com\/([a-z0-9_-]+)/i,
    );
    return m ? { slug: m[1] } : null;
  },
  async fetch(entry, ctx) {
    const slug =
      entry.slug ||
      entry.board ||
      entry.company?.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const data = await ctx.http.json(
      `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(slug)}?details=true`,
      { source: "workable" },
    );
    if (!Array.isArray(data.jobs))
      throw new Error("workable: unexpected schema (no jobs array)");
    return data.jobs.map((job) => {
      const loc = normalizeLocation(
        `${job.city || ""} ${job.country || ""}`,
        job.telecommuting ? "remote" : "",
      );
      return {
        externalId: String(job.shortcode || job.id),
        title: job.title,
        company: entry.company || data.name || slug,
        location: loc.location,
        remote: Boolean(job.telecommuting) || loc.remote,
        url:
          job.url ||
          job.shortlink ||
          `https://apply.workable.com/${slug}/j/${job.shortcode}/`,
        applyUrl:
          job.application_url ||
          job.url ||
          `https://apply.workable.com/${slug}/j/${job.shortcode}/`,
        postedAt: job.published_on || job.created_at || undefined,
        description: htmlToText(
          `${job.description || ""} ${job.requirements || ""}`,
        ),
        salaryText: "",
        employmentType: job.employment_type || "",
        ats: "workable",
      };
    });
  },
};
