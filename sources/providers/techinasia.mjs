// Tech in Asia provider stub / opt-in. Ported (MIT) from career-ops providers/techinasia.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: broken. No verified public API endpoint.
export default {
  id: "techinasia",
  label: "Tech in Asia",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "broken",
  notice: "No verified public API endpoint.",
  detect(entry) {
    if (entry.provider !== "techinasia") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error("techinasia: No verified public API endpoint.");
  },
};
