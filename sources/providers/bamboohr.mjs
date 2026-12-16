// BambooHR provider stub / opt-in. Ported (MIT) from career-ops providers/bamboohr.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: broken. Public /careers/list returned HTML for probed tenants; not verified.
export default {
  id: "bamboohr",
  label: "BambooHR",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "broken",
  notice:
    "Public /careers/list returned HTML for probed tenants; not verified.",
  detect(entry) {
    if (entry.provider !== "bamboohr") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error(
      "bamboohr: Public /careers/list returned HTML for probed tenants; not verified.",
    );
  },
};
