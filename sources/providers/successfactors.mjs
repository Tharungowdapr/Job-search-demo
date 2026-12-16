// SAP SuccessFactors provider stub / opt-in. Ported (MIT) from career-ops providers/successfactors.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: config-required. Needs tenant host + locale; not verified.
export default {
  id: "successfactors",
  label: "SAP SuccessFactors",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "config-required",
  notice: "Needs tenant host + locale; not verified.",
  detect(entry) {
    if (entry.provider !== "successfactors") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error(
      "successfactors: Needs tenant host + locale; not verified.",
    );
  },
};
