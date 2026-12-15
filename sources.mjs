/**
 * Public job discovery adapters for Greenhouse, Lever, Remotive and Arbeitnow.
 *
 * These adapters only read employer-hosted public job-board endpoints. They do
 * not sign in, scrape credentialed pages, or submit applications.
 */

const DEFAULT_TIMEOUT_MS = 12_000;
const USER_AGENT = "LocalJobSearchAgent/0.1 (public job-board discovery)";

function requireSlug(value, provider) {
  const slug = String(value ?? "").trim();
  if (!slug || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug)) {
    throw new TypeError(`${provider} board slug must be a non-empty URL-safe slug`);
  }
  return slug;
}

function safeText(value) {
  if (value == null) return "";
  return String(value).replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ").trim();
}

function resolveDate(value) {
  if (value == null || value === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}

function normalizeJob({ provider, boardSlug, company, raw, fetchedAt }) {
  const title = safeText(raw.title);
  const locationValue = provider === "greenhouse"
    ? raw.location?.name
    : raw.categories?.location;
  const descriptionValue = provider === "greenhouse"
    ? raw.content
    : raw.descriptionPlain || raw.description;
  const url = raw.absolute_url || raw.hostedUrl || raw.applyUrl || raw.url || "";

  return {
    id: `${provider}:${boardSlug}:${String(raw.id ?? raw.requisitionId ?? url)}`,
    title,
    company: safeText(company || raw.company || boardSlug),
    location: safeText(locationValue),
    description: safeText(descriptionValue),
    url: String(url),
    postedAt: resolveDate(raw.updated_at ?? raw.createdAt ?? raw.created_at),
    source: provider === "greenhouse" ? "Greenhouse" : "Lever",
    sourceName: provider === "greenhouse" ? "Greenhouse" : "Lever",
    sourceUrl: String(url),
    sourceId: `${provider}:${boardSlug}`,
    fetchedAt,
  };
}

async function fetchJson(url, { timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = fetch } = {}) {
  if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl must be a function");
  const timeout = Number(timeoutMs);
  if (!Number.isFinite(timeout) || timeout < 1) throw new TypeError("timeoutMs must be a positive number");

  const response = await fetchImpl(url, {
    method: "GET",
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    const error = new Error(`Public job source returned HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

/** Fetch and normalize jobs from one public Greenhouse board. */
export async function fetchGreenhouseBoard(boardSlug, options = {}) {
  const slug = requireSlug(boardSlug, "Greenhouse");
  const endpoint = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`;
  const fetchedAt = new Date().toISOString();
  const payload = await fetchJson(endpoint, options);
  if (!payload || !Array.isArray(payload.jobs)) {
    throw new Error(`Greenhouse board ${slug} returned an unexpected response`);
  }
  const company = options.company || payload.name || slug;
  return payload.jobs.map((raw) => normalizeJob({
    provider: "greenhouse", boardSlug: slug, company, raw, fetchedAt,
  })).filter((job) => job.title && job.url);
}

/** Fetch and normalize jobs from one public Lever postings site. */
export async function fetchLeverBoard(boardSlug, options = {}) {
  const slug = requireSlug(boardSlug, "Lever");
  const endpoint = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;
  const fetchedAt = new Date().toISOString();
  const payload = await fetchJson(endpoint, options);
  if (!Array.isArray(payload)) {
    throw new Error(`Lever board ${slug} returned an unexpected response`);
  }
  const company = options.company || slug;
  return payload.map((raw) => normalizeJob({
    provider: "lever", boardSlug: slug, company, raw, fetchedAt,
  })).filter((job) => job.title && job.url);
}

function inferredRole(text = '') {
  const value=String(text).toLowerCase();
  if(/devops|site reliability|\bsre\b|platform engineer/.test(value))return 'DevOps / SRE';
  if(/generative ai|\bgenai\b|\bllm\b|large language model/.test(value))return 'GenAI / LLM';
  if(/machine learning|\bml engineer|\bai engineer|artificial intelligence/.test(value))return 'AI / ML';
  if(/software engineer|backend|back-end|\bswe\b/.test(value))return 'Software Engineering';
  return 'Other';
}
function normalizeRemotive(raw) {
  const title=safeText(raw.title),company=safeText(raw.company_name),description=safeText(raw.description);
  return {id:`remotive:${raw.id}`,title,company,role:inferredRole(`${title} ${raw.category} ${raw.tags?.join(' ')}`),location:safeText(raw.candidate_required_location||'Remote — hiring locations not stated'),description,url:String(raw.url||''),compensation:safeText(raw.salary||''),postedAt:resolveDate(raw.publication_date),skills:Array.isArray(raw.tags)?raw.tags.join(', '):'',source:'Remotive',sourceName:'Remotive',sourceUrl:String(raw.url||''),employmentType:safeText(raw.job_type||''),remote:true,demo:false,status:'new',updatedAt:new Date().toISOString()};
}
function normalizeArbeitnow(raw) {
  const title=safeText(raw.title),company=safeText(raw.company_name),description=safeText(raw.description);
  return {id:`arbeitnow:${raw.slug||raw.url}`,title,company,role:inferredRole(`${title} ${raw.tags?.join(' ')}`),location:safeText(raw.location|| (raw.remote?'Remote — hiring locations not stated':'Location not stated')),description,url:String(raw.url||''),compensation:'',postedAt:resolveDate(raw.created_at?Number(raw.created_at)*1000:null),skills:Array.isArray(raw.tags)?raw.tags.join(', '):'',source:'Arbeitnow',sourceName:'Arbeitnow',sourceUrl:String(raw.url||''),employmentType:Array.isArray(raw.job_types)?raw.job_types.join(', '):'',remote:!!raw.remote,demo:false,status:'new',updatedAt:new Date().toISOString()};
}
const SEARCH_STOP_WORDS=new Set('find search look for me some a an the in on at to from that which who roles role jobs job opening openings position positions work working remote hybrid onsite in india india-based based anywhere worldwide global entry level graduate junior senior salary pay paying paid over above more than with and or'.split(' '));
function promptTerms(prompt='') { return String(prompt).toLowerCase().replace(/india-based/g,' ').match(/[a-z0-9+#.-]{2,}/g)?.filter(x=>!SEARCH_STOP_WORDS.has(x)&&!/^\d/.test(x)).slice(0,12)||[]; }
function rankForPrompt(job,terms) {
  const title=String(job.title||'').toLowerCase(), text=`${title} ${job.role||''} ${job.skills||''} ${job.description||''} ${job.location||''}`.toLowerCase();
  const individual=terms.reduce((score,term)=>score+(title.includes(term)?3:text.includes(term)?1:0),0);
  const phrase=terms.join(' '), role=String(job.role||'').toLowerCase();
  return individual+(phrase.length>7&&(title.includes(phrase)||role.includes(phrase))?5:0);
}
/** Search public no-key feeds, merge selected first-party boards, rank against a free-text user request. */
export async function searchPublicJobs({prompt,providers=['remotive','arbeitnow'],boards=[]}={},options={}) {
  const terms=promptTerms(prompt);if(!terms.length)throw new TypeError('Describe a role, skill, or location to search.');
  const remotiveQuery=terms.slice(0,3).join(' ');
  const tasks=[];
  if(providers.includes('remotive'))tasks.push((async()=>{const url=`https://remotive.com/api/remote-jobs?limit=100&search=${encodeURIComponent(remotiveQuery)}`;const payload=await fetchJson(url,options);return {source:'Remotive',jobs:(payload.jobs||[]).map(normalizeRemotive),error:null};})().catch(error=>({source:'Remotive',jobs:[],error:error.message})));
  if(providers.includes('arbeitnow'))tasks.push((async()=>{const pages=[];let url='https://www.arbeitnow.com/api/job-board-api';for(let i=0;i<3&&url;i++){const payload=await fetchJson(url,options);pages.push(...(payload.data||[]));url=payload.links?.next||'';}return {source:'Arbeitnow',jobs:pages.map(normalizeArbeitnow),error:null};})().catch(error=>({source:'Arbeitnow',jobs:[],error:error.message})));
  const firstParty=boards.filter(x=>['greenhouse','lever'].includes(x.provider));
  if(firstParty.length)tasks.push(discoverJobs({greenhouse:firstParty.filter(x=>x.provider==='greenhouse').map(x=>({slug:x.board})),lever:firstParty.filter(x=>x.provider==='lever').map(x=>({slug:x.board}))},options).then(result=>({source:'Configured company boards',jobs:result.jobs,error:result.boards.filter(x=>x.error).map(x=>`${x.provider}:${x.board} ${x.error.message}`).join('; ')||null})));
  const results=await Promise.all(tasks);const byUrl=new Map();
  for(const result of results)for(const job of result.jobs){if(!job.url)continue;const rank=rankForPrompt(job,terms);if(rank<=0)continue;const prior=byUrl.get(job.url);if(!prior||rank>prior.searchRank)byUrl.set(job.url,{...job,searchRank:rank});}
  return {jobs:[...byUrl.values()].sort((a,b)=>b.searchRank-a.searchRank).slice(0,100),sources:results.map(({source,error,jobs})=>({source,error,count:jobs.length})),terms};
}

/**
 * Fetch configured boards concurrently. Per-board errors are returned instead
 * of failing the entire run. Config shape:
 * { greenhouse: [{ slug, company? }], lever: [{ slug, company? }] }
 */
export async function discoverJobs(config = {}, options = {}) {
  const boards = [
    ...(config.greenhouse ?? []).map((board) => ({ provider: "greenhouse", ...board })),
    ...(config.lever ?? []).map((board) => ({ provider: "lever", ...board })),
  ];
  const results = await Promise.all(boards.map(async (board) => {
    try {
      const fetchBoard = board.provider === "greenhouse"
        ? fetchGreenhouseBoard
        : board.provider === "lever" ? fetchLeverBoard : null;
      if (!fetchBoard) throw new TypeError(`Unsupported public source: ${board.provider}`);
      const jobs = await fetchBoard(board.slug, { ...options, company: board.company });
      return { board: board.slug, provider: board.provider, jobs, error: null };
    } catch (cause) {
      return {
        board: board.slug ?? null,
        provider: board.provider ?? null,
        jobs: [],
        error: {
          name: cause?.name || "Error",
          message: cause?.message || "Job source request failed",
          status: cause?.status ?? null,
        },
      };
    }
  }));

  const jobs = results.flatMap((result) => result.jobs);
  const seen = new Set();
  const uniqueJobs = jobs.filter((job) => {
    const key = job.url.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { jobs: uniqueJobs, boards: results, fetchedAt: new Date().toISOString() };
}

export default { fetchGreenhouseBoard, fetchLeverBoard, discoverJobs, searchPublicJobs };
