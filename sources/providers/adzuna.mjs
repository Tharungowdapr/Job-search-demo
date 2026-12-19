// Northstar original.
// Adzuna aggregator provider. Disabled by default until API keys are set.
import { htmlToText, normalizeLocation } from "./_shared.mjs";

const COUNTRY_PATHS = {
  IN: "in",
  US: "us",
  GB: "gb",
  CA: "ca",
  DE: "de",
  NL: "nl",
  SG: "sg",
  AU: "au",
  AE: "ae",
};

export default {
  id: "adzuna",
  label: "Adzuna",
  kind: "api",
  defaultEnabled: false,
  risk: "public-api",
  notes: "Free API key needed. Set ADZUNA_APP_ID and ADZUNA_APP_KEY.",
  detect(entry) {
    return entry.provider === "adzuna" ? { board: "adzuna" } : null;
  },
  async fetch(entry, ctx) {
    const appId = process.env.ADZUNA_APP_ID || entry.appId || "";
    const appKey = process.env.ADZUNA_APP_KEY || entry.appKey || "";
    if (!appId || !appKey)
      return { jobs: [], error: "Adzuna keys are not set." };
    const country = String(entry.country || "in").toLowerCase();
    const path = COUNTRY_PATHS[country.toUpperCase()] || country;
    const what = encodeURIComponent(entry.keywords || "software engineer");
    const where = entry.location
      ? `&where=${encodeURIComponent(entry.location)}`
      : "";
    const url = `https://api.adzuna.com/v1/api/jobs/${path}/search/1?app_id=${encodeURIComponent(appId)}&app_key=${encodeURIComponent(appKey)}&results_per_page=50&what=${what}${where}`;
    const data = await ctx.http.json(url, { source: "adzuna" });
    const jobs = (data.results || []).map((job) => ({
      externalId: String(job.id || ""),
      title: job.title || "",
      company: job.company?.display_name || "",
      location: normalizeLocation(
        [job.location?.display_name, country].filter(Boolean).join(", "),
      ).location,
      remote: /remote/i.test(`${job.title || ""} ${job.description || ""}`),
      url: job.redirect_url || "",
      applyUrl: job.redirect_url || "",
      postedAt: job.created ? new Date(job.created).toISOString() : undefined,
      description: htmlToText(job.description || ""),
      salaryText:
        job.salary_min && job.salary_max
          ? `${Math.round(job.salary_min)}-${Math.round(job.salary_max)}`
          : "",
      employmentType: job.contract_time || job.contract_type || "",
      ats: "adzuna",
    }));
    return { jobs, count: jobs.length };
  },
};
