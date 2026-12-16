// Greenhouse public job board API provider. Ported (MIT) from career-ops providers/greenhouse.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import {
  htmlToText,
  normalizeLocation,
  normalizeSalaryText,
} from "./_shared.mjs";

export default {
  id: "greenhouse",
  label: "Greenhouse",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    const m = String(entry.careersUrl || entry.url || "").match(
      /greenhouse\.io\/(?:embed\/job_app\?for=|job-boards\/|boards\/)?([a-z0-9_-]+)/i,
    );
    if (m) return { board: m[1] };
    if (entry.provider === "greenhouse" && (entry.board || entry.slug))
      return { board: entry.board || entry.slug };
    return null;
  },
  async fetch(entry, ctx) {
    const board =
      entry.board ||
      entry.slug ||
      entry.company?.toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (!board) throw new Error("greenhouse: board slug required");
    const data = await ctx.http.json(
      `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=false`,
      { source: "greenhouse" },
    );
    return (data.jobs || []).map((job) => {
      const loc = normalizeLocation(
        job.location?.name || "",
        job.description || "",
      );
      return {
        externalId: String(job.id),
        title: job.title,
        company: entry.company || board,
        location: loc.location,
        remote: loc.remote,
        url: job.absolute_url,
        applyUrl: job.absolute_url,
        postedAt: job.updated_at || job.first_published || undefined,
        description: htmlToText(job.content || ""),
        salaryText: normalizeSalaryText(
          (htmlToText(job.content || "").match(
            /[₹$€£]\s?[\d,.]+\s?(?:LPA|lakhs?|k|per month)?/i,
          ) || [""])[0],
        ),
        employmentType: "",
        ats: "greenhouse",
      };
    });
  },
};
