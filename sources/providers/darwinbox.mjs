// Darwinbox provider stub / opt-in. Ported (MIT) from career-ops providers/darwinbox.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: config-required. Needs tenant + companyId from careers URL; no verified public probe yet.
export default {
  id: "darwinbox",
  label: "Darwinbox",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "config-required",
  notice:
    "Needs tenant + companyId from careers URL; no verified public probe yet.",
  detect(entry) {
    if (entry.provider !== "darwinbox") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error(
      "darwinbox: Needs tenant + companyId from careers URL; no verified public probe yet.",
    );
  },
};
