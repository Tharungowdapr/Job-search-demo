// Hacker News "Who is hiring" public Algolia API provider.
// Ported (MIT) from career-ops providers/hackernews.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
import { htmlToText, normalizeLocation } from "./_shared.mjs";

export default {
  id: "hackernews",
  label: "Hacker News Who is Hiring",
  kind: "api",
  defaultEnabled: true,
  risk: "public-api",
  detect(entry) {
    return entry.provider === "hackernews" || !entry.provider
      ? { board: "hackernews" }
      : null;
  },
  async fetch(entry, ctx) {
    const search = await ctx.http.json(
      "https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=1",
      { source: "hackernews" },
    );
    const story = search.hits?.[0];
    if (!story) throw new Error("hackernews: no who-is-hiring thread found");
    const thread = await ctx.http.json(
      `https://hn.algolia.com/api/v1/items/${story.objectID}`,
      { source: "hackernews" },
    );
    const comments = (thread.children || []).slice(0, 120);
    const isUrl = (value) => /^https?:\/\//i.test(value || "");
    const looksLikePlace = (value) =>
      /^(remote|onsite|on-site|hybrid|full[- ]?time|part[- ]?time|contract|internship|permanent)$/i.test(
        value || "",
      ) ||
      /^[A-Za-z .'-]+,\s*[A-Za-z .'-]+(?:,\s*[A-Za-z .'-]+)?$/.test(
        value || "",
      );
    return comments
      .filter((comment) => comment.text)
      .map((comment) => {
        const text = htmlToText(comment.text);
        const firstLine = text.split("\n")[0] || text.slice(0, 120);
        // Hacker News "Who is hiring" posts start with "Company | Role | Location | ...".
        const pieces = firstLine
          .split("|")
          .map((part) => part.trim())
          .filter(Boolean);
        const company = pieces[0] || "Hacker News";
        const title =
          pieces
            .slice(1)
            .find((part) => !isUrl(part) && !looksLikePlace(part)) || "";
        if (!title) return null;
        const loc = normalizeLocation(
          pieces.slice(2).join(" "),
          /remote/i.test(text) ? "remote" : "",
        );
        return {
          externalId: String(comment.id),
          title,
          company,
          hnFieldsFixed: true,
          location: loc.location,
          remote: loc.remote,
          url: `https://news.ycombinator.com/item?id=${comment.id}`,
          applyUrl: `https://news.ycombinator.com/item?id=${comment.id}`,
          postedAt: comment.created_at || undefined,
          description: text,
          salaryText: "",
          employmentType: /intern/i.test(title) ? "internship" : "",
          ats: "hackernews",
        };
      })
      .filter(Boolean);
  },
};
