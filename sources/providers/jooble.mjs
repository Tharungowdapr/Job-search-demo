// Northstar original.
// Jooble aggregator provider. Disabled by default until an API key is set.
import { htmlToText, normalizeLocation } from "./_shared.mjs";

export default {
  id: "jooble",
  label: "Jooble",
  kind: "api",
  defaultEnabled: false,
  risk: "public-api",
  notes: "Free API key needed. Set JOOBLE_API_KEY.",
  detect(entry) {
    return entry.provider === "jooble" ? { board: "jooble" } : null;
  },
  async fetch(entry, ctx) {
    const key = process.env.JOOBLE_API_KEY || entry.apiKey || "";
    if (!key) return { jobs: [], error: "Jooble API key is not set." };
    const data = await ctx.http.json(
      `https://jooble.org/api/${encodeURIComponent(key)}`,
      {
        source: "jooble",
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          keywords: entry.keywords || "software engineer",
          location: entry.location || "",
        }),
      },
    );
    const jobs = (data.jobs || []).map((job) => ({
      externalId: String(job.id || ""),
      title: job.title || "",
      company: job.company || "",
      location: normalizeLocation(job.location || "").location,
      remote: /remote/i.test(`${job.title || ""} ${job.location || ""}`),
      url: job.link || "",
      applyUrl: job.link || "",
      postedAt: job.updated ? new Date(job.updated).toISOString() : undefined,
      description: htmlToText(job.snippet || ""),
      salaryText: job.salary || "",
      employmentType: job.type || "",
      ats: "jooble",
    }));
    return { jobs, count: jobs.length };
  },
};
