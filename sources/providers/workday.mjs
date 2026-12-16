// Workday provider stub / opt-in. Ported (MIT) from career-ops providers/workday.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: config-required. Needs host/tenant/site and POST CSRF token; not verified.
export default {
  id: "workday",
  label: "Workday",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "config-required",
  notice: "Needs host/tenant/site and POST CSRF token; not verified.",
  detect(entry) {
    if (entry.provider !== "workday") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error(
      "workday: Needs host/tenant/site and POST CSRF token; not verified.",
    );
  },
};
