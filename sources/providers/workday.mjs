// Workday careers-site provider. Ported (MIT) from career-ops providers/workday.mjs
// Copyright (c) 2026 Santiago Fernández de Valderrama. See NOTICE.md / docs/ATTRIBUTION.md.
// Northstar: verified live 2026-12-17. The careers page loads its list from
// POST https://{host}/wday/cxs/{tenant}/{site}/jobs (max 20 per page) and each
// posting record from GET .../{externalPath}. Undocumented interface, no login.
import { htmlToText, normalizeLocation } from "./_shared.mjs";

const REQUEST_HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json",
  "user-agent": "northstar-job-search/0.1 (personal job search; local app)",
};

export function parseWorkdayUrl(value) {
  const raw = String(value || "").trim();
  const standard = raw.match(
    /^(?:https?:\/\/)?([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([^/?#]+)/i,
  );
  if (standard)
    return {
      tenant: standard[1],
      host: `${standard[1]}.${standard[2]}.myworkdayjobs.com`,
      site: standard[3],
    };
  const site = raw.match(
    /^(?:https?:\/\/)?(wd\d+)\.myworkdaysite\.com\/recruiting\/([a-z0-9-]+)\/([^/?#]+)/i,
  );
  if (site)
    return {
      tenant: site[2],
      host: `${site[1]}.myworkdaysite.com`,
      site: site[3],
    };
  return null;
}

function resolveTarget(entry) {
  const parsed = parseWorkdayUrl(entry.careersUrl || entry.url);
  const tenant =
    entry.tenant || entry.board || entry.slug || parsed?.tenant || "";
  const site = entry.site || parsed?.site || "";
  const host = entry.host || parsed?.host || "";
  if (!tenant || !site || !host) return null;
  return { tenant, site, host };
}

export default {
  id: "workday",
  label: "Workday",
  kind: "api",
  defaultEnabled: true,
  risk: "undocumented",
  notice:
    "Reads the public careers-page job list. Workday does not document this interface; it may change or block requests at any time.",
  detect(entry) {
    const parsed = parseWorkdayUrl(entry.careersUrl || entry.url);
    if (parsed) return { board: parsed.tenant, ...parsed };
    if (entry.provider !== "workday") return null;
    const target = resolveTarget(entry);
    return target ? { board: target.tenant, ...target } : null;
  },
  async fetch(entry, ctx) {
    const target = resolveTarget(entry);
    if (!target) throw new Error("workday: host, tenant and site are required");
    const { tenant, site, host } = target;
    const base = `https://${host}/wday/cxs/${encodeURIComponent(tenant)}/${encodeURIComponent(site)}`;
    const pageSize = 20;
    const limitRaw = Number(entry.limit);
    const maxJobs = Number.isFinite(limitRaw)
      ? Math.min(100, Math.max(1, limitRaw))
      : 20;
    const maxDetailsRaw = Number(entry.maxDetails);
    const maxDetails = Number.isFinite(maxDetailsRaw)
      ? Math.max(0, maxDetailsRaw)
      : maxJobs;
    const postings = [];
    let offset = 0;
    let total = Infinity;
    while (postings.length < maxJobs && offset < total) {
      const page = await ctx.http.json(`${base}/jobs`, {
        source: "workday",
        method: "POST",
        headers: REQUEST_HEADERS,
        body: JSON.stringify({
          appliedFacets: {},
          limit: pageSize,
          offset,
          searchText: "",
        }),
        useCache: false,
      });
      const batch = Array.isArray(page.jobPostings) ? page.jobPostings : [];
      if (!batch.length) break;
      postings.push(...batch);
      const reported = Number(page.total);
      total =
        Number.isFinite(reported) && reported > 0 ? reported : postings.length;
      offset += batch.length;
    }
    const jobs = [];
    for (const [index, posting] of postings.slice(0, maxJobs).entries()) {
      let info = null;
      if (index < maxDetails && posting.externalPath) {
        try {
          const detail = await ctx.http.json(`${base}${posting.externalPath}`, {
            source: "workday",
            headers: REQUEST_HEADERS,
          });
          info = detail?.jobPostingInfo || null;
        } catch {
          info = null;
        }
      }
      const remoteText = [posting.remoteType, info?.timeType]
        .filter((value) => value && /remote|hybrid/i.test(String(value)))
        .join(" ");
      const loc = normalizeLocation(
        posting.locationsText ||
          info?.location ||
          info?.jobRequisitionLocation?.descriptor ||
          "",
        remoteText,
      );
      const path = posting.externalPath || "";
      const fallbackUrl = path
        ? `https://${host}/${encodeURIComponent(site)}${path}`
        : `https://${host}`;
      jobs.push({
        externalId: String(
          info?.jobReqId || info?.id || posting.bulletFields?.[0] || path,
        ),
        title: posting.title || info?.title || "",
        company: entry.company || tenant,
        location: loc.location,
        remote: loc.remote,
        url: info?.externalUrl || fallbackUrl,
        applyUrl: info?.externalUrl || fallbackUrl,
        postedAt: info?.startDate || undefined,
        description: htmlToText(info?.jobDescription || ""),
        salaryText: "",
        employmentType: info?.timeType || "",
        ats: "workday",
      });
    }
    return jobs;
  },
};
