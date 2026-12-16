// Getro provider stub / opt-in. Ported (MIT) from career-ops providers/getro.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: config-required. Needs collection id/handshake; public probed path returned 404/406.
export default {
  id: "getro",
  label: "Getro",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "config-required",
  notice: "Needs collection id/handshake; public probed path returned 404/406.",
  detect(entry) {
    if (entry.provider !== "getro") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error(
      "getro: Needs collection id/handshake; public probed path returned 404/406.",
    );
  },
};
