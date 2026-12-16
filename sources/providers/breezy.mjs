// Breezy HR provider stub / opt-in. Ported (MIT) from career-ops providers/breezy.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: broken. No verified live tenant JSON endpoint.
export default {
  id: "breezy",
  label: "Breezy HR",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "broken",
  notice: "No verified live tenant JSON endpoint.",
  detect(entry) {
    if (entry.provider !== "breezy") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error("breezy: No verified live tenant JSON endpoint.");
  },
};
