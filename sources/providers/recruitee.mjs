// Recruitee public careers-site API provider. Ported (MIT) from career-ops providers/recruitee.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Northstar change: normalize HTML descriptions, salary, company name and support the
// optional X-Careers-Sites-Token header Recruitee requires from 10 February 2027.
import {
  htmlToText,
  normalizeLocation,
  normalizeSalaryText,
} from "./_shared.mjs";

function salaryText(salary) {
  if (!salary) return "";
  if (typeof salary === "string") return normalizeSalaryText(salary);
  const min = salary.min ?? salary.from ?? null;
  const max = salary.max ?? salary.to ?? null;
  if (min == null && max == null) return "";
  return normalizeSalaryText(
    [
      salary.currency,
      [min, max].filter((v) => v != null).join(" - "),
      salary.period,
    ]
      .filter(Boolean)
      .join(" "),
  );
}

export default {
  id: "recruitee",
  label: "Recruitee",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  notice:
    "Reads the public careers-site offers API. Recruitee requires a company careers API token from 10 February 2027.",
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
    const token = entry.token || entry.careersToken || entry.apiToken;
    const data = await ctx.http.json(
      `https://${slug}.recruitee.com/api/offers/`,
      {
        source: "recruitee",
        headers: token ? { "X-Careers-Sites-Token": String(token) } : {},
      },
    );
    if (!Array.isArray(data.offers))
      throw new Error("recruitee: unexpected schema");
    return data.offers.map((job) => {
      const loc = normalizeLocation(
        `${job.city || ""} ${job.country || job.country_code || ""}`,
        job.remote ? "remote" : "",
      );
      return {
        externalId: String(job.id),
        title: job.title,
        company: entry.company || job.company_name || slug,
        location: loc.location,
        remote: Boolean(job.remote) || loc.remote,
        url: job.careers_url || job.url,
        applyUrl: job.careers_apply_url || job.careers_url || job.url,
        postedAt: job.published_at || undefined,
        description: htmlToText(
          `${job.description || ""}\n${job.requirements || ""}`,
        ),
        salaryText: salaryText(job.salary),
        employmentType: job.employment_type_code || job.employment_type || "",
        ats: "recruitee",
      };
    });
  },
};
