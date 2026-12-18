// Company signals radar: computed only from the owner's own job scans and
// saved data. No external API calls, no LLM tokens.
function jobFamily(title = "") {
  const value = String(title || "").toLowerCase();
  if (/(machine learning|\bml\b|\bai\b|data scien|deep learning|\bnlp\b|computer vision|llm)/.test(value)) return "ml";
  if (/(data|analytics|business intelligence)/.test(value)) return "data";
  if (/(devops|sre|site reliability|cloud|platform|infrastructure|security)/.test(value)) return "devops";
  if (/(software|backend|back-end|frontend|front-end|full[- ]stack|developer|programmer|\bsde\b|web)/.test(value)) return "sde";
  return "other";
}

/**
 * For each company, count open roles and recent arrivals from saved jobs.
 * Returns the "hot companies" list with plain reasons.
 */
export function companySignals(jobs = [], { now = new Date(), days = 30, limit = 5 } = {}) {
  const cutoff = now.getTime() - Number(days) * 86_400_000;
  const byCompany = new Map();
  for (const job of jobs) {
    if (!job || job.demo) continue;
    if (["skipped", "rejected", "closed", "applied", "archived"].includes(String(job.status || ""))) continue;
    const company = String(job.company || "").trim();
    if (!company) continue;
    const entry = byCompany.get(company) || {
      company,
      openRoles: 0,
      recentRoles: 0,
      families: new Map(),
      topScore: null,
      updatedAt: null,
    };
    entry.openRoles += 1;
    const seen = new Date(job.firstSeenAt || job.postedAt || 0).getTime();
    if (Number.isFinite(seen) && seen >= cutoff) entry.recentRoles += 1;
    const family = jobFamily(job.title || "");
    entry.families.set(family, (entry.families.get(family) || 0) + 1);
    if (Number.isFinite(job.score)) entry.topScore = Math.max(entry.topScore ?? 0, job.score);
    if (Number.isFinite(seen) && (!entry.updatedAt || seen > entry.updatedAt)) entry.updatedAt = seen;
    byCompany.set(company, entry);
  }
  const targetFamilies = ["ml", "sde", "data", "devops"];
  const list = [...byCompany.values()].map((entry) => {
    const reasons = [];
    if (entry.recentRoles > 0)
      reasons.push(`${entry.recentRoles} new role${entry.recentRoles === 1 ? "" : "s"} in the last ${days} days`);
    const familyHit = targetFamilies
      .map((fam) => [fam, entry.families.get(fam) || 0])
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
    if (familyHit.length)
      reasons.push(`${familyHit[0][1]} role${familyHit[0][1] === 1 ? "" : "s"} in your target families (${familyHit[0][0]})`);
    if (entry.topScore != null && entry.topScore >= 70)
      reasons.push(`Top match score ${entry.topScore}`);
    if (entry.openRoles >= 3) reasons.push(`${entry.openRoles} open roles`);
    return {
      company: entry.company,
      openRoles: entry.openRoles,
      recentRoles: entry.recentRoles,
      families: Object.fromEntries(entry.families),
      topScore: entry.topScore,
      updatedAt: entry.updatedAt ? new Date(entry.updatedAt).toISOString() : null,
      reasons,
      worthContacting: entry.recentRoles > 0 || (entry.topScore ?? 0) >= 70,
    };
  });
  list.sort((a, b) => {
    if (b.recentRoles !== a.recentRoles) return b.recentRoles - a.recentRoles;
    if ((b.topScore ?? -1) !== (a.topScore ?? -1)) return (b.topScore ?? -1) - (a.topScore ?? -1);
    return b.openRoles - a.openRoles;
  });
  return list.slice(0, limit);
}
