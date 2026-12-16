// Built In provider stub / opt-in. Ported (MIT) from career-ops providers/builtin.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Status: broken. RSS URL returned HTML instead of XML feed.
export default {
  id: "builtin",
  label: "Built In",
  kind: "rss",
  defaultEnabled: true,
  risk: "undocumented",
  status: "broken",
  notice: "RSS URL returned HTML instead of XML feed.",
  detect(entry) {
    if (entry.provider !== "builtin") return null;
    return { board: entry.board || entry.slug || entry.company || null };
  },
  async fetch() {
    throw new Error("builtin: RSS URL returned HTML instead of XML feed.");
  },
};
