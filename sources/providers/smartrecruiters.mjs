// SmartRecruiters public postings API provider. Ported (MIT) from career-ops providers/smartrecruiters.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { htmlToText, normalizeLocation } from "./_shared.mjs";

export default {
  id: "smartrecruiters",
  label: "SmartRecruiters",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    if (entry.provider === "smartrecruiters" && (entry.slug || entry.board))
      return { slug: entry.slug || entry.board };
    const m = String(entry.careersUrl || entry.url || "").match(
      /smartrecruiters\.com\/([a-z0-9_-]+)/i,
    );
    return m ? { slug: m[1] } : null;
  },
  async fetch(entry, ctx) {
    const slug = entry.slug || entry.board || entry.company;
    const data = await ctx.http.json(
      `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings?limit=100&status=PUBLIC`,
      { source: "smartrecruiters" },
    );
    return (data.content || []).map((job) => {
      const loc = normalizeLocation(
        `${job.location?.city || ""} ${job.location?.country || ""}`,
        job.location?.remote ? "remote" : "",
      );
      return {
        externalId: String(job.id),
        title: job.name,
        company: entry.company || slug,
        location: loc.location,
        remote: Boolean(job.location?.remote) || loc.remote,
        url: job.ref || `https://jobs.smartrecruiters.com/${slug}/${job.id}`,
        applyUrl:
          job.ref || `https://jobs.smartrecruiters.com/${slug}/${job.id}`,
        postedAt: job.releasedDate || undefined,
        description: htmlToText(
          job.jobAd?.sections
            ? Object.values(job.jobAd.sections)
                .map((s) => `${s.title || ""} ${s.text || ""}`)
                .join("\n")
            : "",
        ),
        salaryText: "",
        employmentType: job.typeOfEmployment?.label || "",
        ats: "smartrecruiters",
      };
    });
  },
};
