// Consider provider stub / opt-in. Ported (MIT) from career-ops providers/consider.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: config-required. Needs tenant handshake; not verified.
export default {
  id: "consider",
  label: "Consider",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "config-required",
  notice: "Needs tenant handshake; not verified.",
  detect(entry) {
    if (entry.provider !== "consider") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error("consider: Needs tenant handshake; not verified.");
  },
};
