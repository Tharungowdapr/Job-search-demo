// Lever public postings API provider. Ported (MIT) from career-ops providers/lever.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import {
  htmlToText,
  normalizeLocation,
  normalizeSalaryText,
} from "./_shared.mjs";

export default {
  id: "lever",
  label: "Lever",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    const m = String(entry.careersUrl || entry.url || "").match(
      /lever\.co\/([a-z0-9_-]+)/i,
    );
    if (m) return { board: m[1] };
    if (entry.provider === "lever" && (entry.board || entry.slug))
      return { board: entry.board || entry.slug };
    return null;
  },
  async fetch(entry, ctx) {
    const board =
      entry.board ||
      entry.slug ||
      entry.company?.toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (!board) throw new Error("lever: board slug required");
    const data = await ctx.http.json(
      `https://api.lever.co/v0/postings/${encodeURIComponent(board)}?mode=json`,
      { source: "lever" },
    );
    return (Array.isArray(data) ? data : []).map((job) => {
      const loc = normalizeLocation(
        job.categories?.location || "",
        job.text || "",
      );
      return {
        externalId: String(job.id),
        title: job.text,
        company: entry.company || board,
        location: loc.location,
        remote: loc.remote || /remote/i.test(job.workplaceType || ""),
        url: job.hostedUrl,
        applyUrl: job.applyUrl || job.hostedUrl,
        postedAt: job.createdAt
          ? new Date(job.createdAt).toISOString()
          : undefined,
        description: htmlToText(job.descriptionPlain || job.description || ""),
        salaryText: normalizeSalaryText(
          job.salaryRange
            ? `${job.salaryRange.currency || ""} ${job.salaryRange.min || ""}-${job.salaryRange.max || ""}`
            : "",
        ),
        employmentType: job.categories?.commitment || "",
        ats: "lever",
      };
    });
  },
};
