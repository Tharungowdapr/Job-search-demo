// Oracle Cloud provider stub / opt-in. Ported (MIT) from career-ops providers/oraclecloud.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: config-required. Needs host + siteNumber + finder; not verified.
export default {
  id: "oraclecloud",
  label: "Oracle Cloud",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "config-required",
  notice: "Needs host + siteNumber + finder; not verified.",
  detect(entry) {
    if (entry.provider !== "oraclecloud") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error(
      "oraclecloud: Needs host + siteNumber + finder; not verified.",
    );
  },
};
