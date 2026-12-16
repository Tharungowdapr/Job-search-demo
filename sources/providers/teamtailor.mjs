// Teamtailor public RSS provider. Ported (MIT) from career-ops providers/teamtailor.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { normalizeLocation, parseRss } from "./_shared.mjs";

export default {
  id: "teamtailor",
  label: "Teamtailor",
  kind: "rss",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    if (entry.provider === "teamtailor" && (entry.slug || entry.board))
      return { slug: entry.slug || entry.board };
    const m = String(entry.careersUrl || entry.url || "").match(
      /teamtailor\.com\/([a-z0-9_-]+)/i,
    );
    return m ? { slug: m[1] } : null;
  },
  async fetch(entry, ctx) {
    const slug =
      entry.slug ||
      entry.board ||
      entry.company?.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const xml = await ctx.http.text(`https://${slug}.teamtailor.com/jobs.rss`, {
      source: "teamtailor",
    });
    return parseRss(xml, {
      source: "teamtailor",
      sourceName: entry.company || slug,
    }).map((job) => {
      const loc = normalizeLocation(job.location || "", job.description);
      return {
        ...job,
        company: entry.company || slug,
        location: loc.location,
        remote: loc.remote,
      };
    });
  },
};
