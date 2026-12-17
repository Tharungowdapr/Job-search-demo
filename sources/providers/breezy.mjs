// Breezy HR public careers JSON provider. Ported (MIT) from career-ops providers/breezy.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Northstar: verified live 2026-12-17. GET https://{slug}.breezy.hr/json returns a bare
// array of published positions. The list has no description.
import { normalizeLocation, normalizeSalaryText } from "./_shared.mjs";

function tenantSlug(entry) {
  const fromUrl = String(entry.careersUrl || entry.url || "").match(
    /([a-z0-9-]+)\.breezy\.hr/i,
  )?.[1];
  return (
    entry.slug ||
    entry.board ||
    fromUrl ||
    entry.company?.toLowerCase().replace(/[^a-z0-9]+/g, "") ||
    ""
  );
}

export default {
  id: "breezy",
  label: "Breezy HR",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  notice:
    "Reads the public Breezy careers JSON feed. The list has no job description.",
  detect(entry) {
    if (entry.provider === "breezy" && (entry.slug || entry.board))
      return { board: entry.slug || entry.board };
    const m = String(entry.careersUrl || entry.url || "").match(
      /([a-z0-9-]+)\.breezy\.hr/i,
    );
    return m ? { board: m[1] } : null;
  },
  async fetch(entry, ctx) {
    const slug = tenantSlug(entry);
    if (!slug) throw new Error("breezy: tenant slug required");
    const data = await ctx.http.json(`https://${slug}.breezy.hr/json`, {
      source: "breezy",
    });
    if (!Array.isArray(data))
      throw new Error("breezy: unexpected schema (no job array)");
    return data.map((job) => {
      const location = job.location || {};
      const country =
        location.country?.name || location.country || job.country || "";
      const remote = location.is_remote === true;
      const loc = normalizeLocation(
        [location.name || location.city || "", country].join(" "),
        remote ? "remote" : "",
      );
      const url = job.url || "";
      return {
        externalId: String(job.id || job.friendly_id || url),
        title: job.name,
        company: job.company?.name || entry.company || slug,
        location: loc.location,
        remote: remote || loc.remote,
        url,
        applyUrl: url,
        postedAt: job.published_date || undefined,
        description: "",
        salaryText: normalizeSalaryText(job.salary || ""),
        employmentType: job.type?.name || job.type?.id || "",
        ats: "breezy",
      };
    });
  },
};
