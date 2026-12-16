// Eightfold provider stub / opt-in. Ported (MIT) from career-ops providers/eightfold.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: blocked. Probed tenant returned 403 'Not authorized for PCSX'.
export default {
  id: "eightfold",
  label: "Eightfold",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "blocked",
  notice: "Probed tenant returned 403 'Not authorized for PCSX'.",
  detect(entry) {
    if (entry.provider !== "eightfold") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error(
      "eightfold: Probed tenant returned 403 'Not authorized for PCSX'.",
    );
  },
};
