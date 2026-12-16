// Wellfound provider — OFF BY DEFAULT. Owner approval required before enabling.
// Ported (MIT) from career-ops providers/wellfound.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Uses undocumented public endpoints; terms not verified; personal use; may break.
import { normalizeLocation } from "./_shared.mjs";

export default {
  id: "wellfound",
  label: "Wellfound",
  kind: "api",
  defaultEnabled: false,
  risk: "undocumented",
  status: "unverified",
  notice:
    "Uses undocumented public endpoints; terms not verified; personal use; may break.",
  detect(entry) {
    return entry.provider === "wellfound"
      ? { board: entry.board || entry.slug || entry.company }
      : null;
  },
  async fetch(entry, ctx) {
    const url = `https://wellfound.com/role/r/${encodeURIComponent(entry.role || "software-engineer")}`;
    const html = await ctx.http.text(url, {
      source: "wellfound",
      kind: "html",
    });
    const jobs = [];
    for (const match of html.matchAll(
      /href="(\/jobs\/[^"]+)"[^>]*>([^<]{3,120})</g,
    )) {
      jobs.push({
        externalId: match[1],
        title: match[2].trim(),
        company: entry.company || "Wellfound startup",
        location: normalizeLocation(entry.location || "Remote").location,
        remote: true,
        url: `https://wellfound.com${match[1]}`,
        applyUrl: `https://wellfound.com${match[1]}`,
        description: "",
        ats: "wellfound",
      });
    }
    if (!jobs.length) throw new Error("wellfound: no parseable public results");
    return jobs.slice(0, 30);
  },
};
