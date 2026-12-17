// BambooHR public careers API provider. Ported (MIT) from career-ops providers/bamboohr.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Northstar: verified live 2026-12-17. GET https://{slug}.bamboohr.com/careers/list
// returns JSON; descriptions and pay need one detail call per job.
import {
  htmlToText,
  normalizeLocation,
  normalizeSalaryText,
} from "./_shared.mjs";

function tenantSlug(entry) {
  const fromUrl = String(entry.careersUrl || entry.url || "").match(
    /([a-z0-9-]+)\.bamboohr\.com/i,
  )?.[1];
  return (
    entry.slug ||
    entry.board ||
    fromUrl ||
    entry.company?.toLowerCase().replace(/[^a-z0-9]+/g, "") ||
    ""
  );
}

function compensationText(value) {
  if (!value) return "";
  if (typeof value === "string") return normalizeSalaryText(value);
  if (typeof value === "object") {
    if (value.min != null || value.max != null)
      return normalizeSalaryText(
        [
          value.currency,
          [value.min, value.max].filter((v) => v != null).join(" - "),
        ]
          .filter(Boolean)
          .join(" "),
      );
    if (value.label || value.range)
      return normalizeSalaryText(String(value.label || value.range));
  }
  return "";
}

function postedIso(value) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? undefined : date.toISOString();
}

export default {
  id: "bamboohr",
  label: "BambooHR",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  notice:
    "Reads the public BambooHR careers list and one detail call per job for the description.",
  detect(entry) {
    if (entry.provider === "bamboohr" && (entry.slug || entry.board))
      return { board: entry.slug || entry.board };
    const m = String(entry.careersUrl || entry.url || "").match(
      /([a-z0-9-]+)\.bamboohr\.com/i,
    );
    return m ? { board: m[1] } : null;
  },
  async fetch(entry, ctx) {
    const slug = tenantSlug(entry);
    if (!slug) throw new Error("bamboohr: tenant slug required");
    const base = `https://${slug}.bamboohr.com/careers`;
    const data = await ctx.http.json(`${base}/list`, { source: "bamboohr" });
    if (!Array.isArray(data.result))
      throw new Error("bamboohr: unexpected schema (no result list)");
    const maxDetailsRaw = Number(entry.maxDetails);
    const maxDetails = Number.isFinite(maxDetailsRaw)
      ? Math.max(0, maxDetailsRaw)
      : 30;
    const jobs = [];
    for (const [index, job] of data.result.entries()) {
      let detail = null;
      if (index < maxDetails && job.id != null) {
        try {
          const response = await ctx.http.json(
            `${base}/${encodeURIComponent(String(job.id))}/detail`,
            { source: "bamboohr" },
          );
          detail = response?.result?.jobOpening || null;
        } catch {
          detail = null;
        }
      }
      const location = detail?.location || job.location || {};
      const atsLocation = detail?.atsLocation || job.atsLocation || {};
      const locationType = String(
        detail?.locationType ?? job.locationType ?? "",
      );
      const remote = job.isRemote === true || locationType === "1";
      const loc = normalizeLocation(
        [
          location.city || atsLocation.city || "",
          location.state || atsLocation.state || "",
          atsLocation.country || "",
        ].join(" "),
        remote ? "remote" : "",
      );
      const url = `${base}/${job.id}`;
      jobs.push({
        externalId: String(job.id),
        title: job.jobOpeningName || detail?.jobOpeningName || "",
        company: entry.company || slug,
        location: loc.location,
        remote: remote || loc.remote,
        url,
        applyUrl: detail?.jobOpeningShareUrl || url,
        postedAt: postedIso(detail?.datePosted),
        description: htmlToText(detail?.description || ""),
        salaryText: compensationText(detail?.compensation),
        employmentType: job.employmentType || detail?.employmentType || "",
        ats: "bamboohr",
      });
    }
    return jobs;
  },
};
