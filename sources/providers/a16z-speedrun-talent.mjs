// a16z speedrun talent network public API. Ported (MIT) from career-ops providers/a16z-speedrun-talent.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation } from "./_shared.mjs";

export default {
  id: "a16z-speedrun-talent",
  label: "a16z Speedrun Talent",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "a16z-speedrun-talent" || !entry.provider
      ? { board: "a16z" }
      : null;
  },
  async fetch(entry, ctx) {
    const data = await ctx.http.json(
      "https://speedrun-talent-network.com/api/v1/jobs",
      { source: "a16z-speedrun-talent" },
    );
    const list = data.jobs || data;
    if (!Array.isArray(list)) throw new Error("speedrun: unexpected schema");
    return list.map((job) => {
      const loc = normalizeLocation(
        job.location || job.locations?.join(", ") || "Remote",
      );
      return {
        externalId: String(job.id),
        title: job.title || job.role,
        company: job.company || job.companyName || "Speedrun startup",
        location: loc.location,
        remote: Boolean(job.remote) || loc.remote,
        url:
          job.url ||
          job.applyUrl ||
          `https://speedrun-talent-network.com/jobs/${job.id}`,
        applyUrl:
          job.applyUrl ||
          job.url ||
          `https://speedrun-talent-network.com/jobs/${job.id}`,
        postedAt: job.postedAt || job.createdAt || undefined,
        description: job.description || "",
        salaryText: job.salary || "",
        employmentType: job.employmentType || "",
        ats: "a16z-speedrun-talent",
      };
    });
  },
};
