// RippleHire provider stub / opt-in. Ported (MIT) from career-ops providers/ripplehire.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: config-required. Needs tenant; public API not verified.
export default {
  id: "ripplehire",
  label: "RippleHire",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "config-required",
  notice: "Needs tenant; public API not verified.",
  detect(entry) {
    if (entry.provider !== "ripplehire") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error("ripplehire: Needs tenant; public API not verified.");
  },
};
