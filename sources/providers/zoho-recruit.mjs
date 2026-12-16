// Zoho Recruit provider stub / opt-in. Ported (MIT) from career-ops providers/zoho-recruit.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: config-required. Needs tenant zohorecruit host; no verified public probe yet.
export default {
  id: "zoho-recruit",
  label: "Zoho Recruit",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  status: "config-required",
  notice: "Needs tenant zohorecruit host; no verified public probe yet.",
  detect(entry) {
    if (entry.provider !== "zoho-recruit") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error(
      "zoho-recruit: Needs tenant zohorecruit host; no verified public probe yet.",
    );
  },
};
