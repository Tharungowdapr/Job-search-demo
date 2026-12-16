// Keka provider stub / opt-in. Ported (MIT) from career-ops providers/keka.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: config-required. Two-step careers feed id; no verified public probe yet.
export default {
  id: "keka",
  label: "Keka",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "config-required",
  notice: "Two-step careers feed id; no verified public probe yet.",
  detect(entry) {
    if (entry.provider !== "keka") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error(
      "keka: Two-step careers feed id; no verified public probe yet.",
    );
  },
};
