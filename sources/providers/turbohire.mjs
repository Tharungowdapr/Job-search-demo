// TurboHire provider stub / opt-in. Ported (MIT) from career-ops providers/turbohire.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: config-required. Needs tenant; public API not verified.
export default {
  id: "turbohire",
  label: "TurboHire",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "config-required",
  notice: "Needs tenant; public API not verified.",
  detect(entry) {
    if (entry.provider !== "turbohire") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error("turbohire: Needs tenant; public API not verified.");
  },
};
