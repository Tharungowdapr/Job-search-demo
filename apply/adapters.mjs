export const ATS_ADAPTERS = Object.freeze([
  {
    name: "greenhouse",
    hosts: [
      "boards.greenhouse.io",
      "job-boards.greenhouse.io",
      "boards.eu.greenhouse.io",
    ],
    mode: "auto",
    flag: null,
  },
  {
    name: "lever",
    hosts: ["jobs.lever.co", "jobs.eu.lever.co"],
    mode: "auto",
    flag: null,
  },
  {
    name: "ashby",
    hosts: ["jobs.ashbyhq.com"],
    mode: "auto",
    flag: null,
  },
  {
    name: "smartrecruiters",
    hosts: ["jobs.smartrecruiters.com"],
    mode: "fill-review",
    flag: null,
  },
  {
    name: "workable",
    hosts: ["apply.workable.com", "jobs.workable.com"],
    mode: "fill-review",
    flag: "workable",
  },
]);

export const ASSIST_SITES = Object.freeze([
  "naukri.com",
  "www.naukri.com",
  "linkedin.com",
  "www.linkedin.com",
  "indeed.com",
  "www.indeed.com",
  "in.indeed.com",
  "glassdoor.com",
  "www.glassdoor.com",
  "instahyre.com",
  "www.instahyre.com",
]);

export function selectAdapter(urlValue, settings = {}) {
  let url;
  try {
    url = new URL(urlValue);
  } catch {
    return { name: "unsupported", supported: false, mode: "none" };
  }
  if (url.protocol !== "https:")
    return { name: "unsupported", supported: false, mode: "none" };
  const flags = settings.featureFlags || {};
  const adapter = ATS_ADAPTERS.find((item) =>
    item.hosts.includes(url.hostname),
  );
  if (adapter) {
    if (adapter.flag && flags[adapter.flag] !== true)
      return {
        name: adapter.name,
        supported: false,
        mode: adapter.mode,
        reason: `Enable feature flag ${adapter.flag} to use ${adapter.name}.`,
      };
    const validPath =
      adapter.name === "greenhouse"
        ? /\/jobs\/\d+/i.test(url.pathname + url.search)
        : adapter.name === "ashby"
          ? /^\/[^/]+\/[0-9a-f-]{36}(?:\/application)?\/?$/i.test(url.pathname)
          : adapter.name === "workable"
            ? /^\/(?:[^/]+\/j\/[A-Za-z0-9-]+|[A-Za-z0-9-]+\/?$)/.test(
                url.pathname,
              ) || /^\/view\/[A-Za-z0-9-]+/.test(url.pathname)
            : /^\/[^/]+\/[^/?#]+/.test(url.pathname);
    if (!validPath)
      return { name: "unsupported", supported: false, mode: "none" };
    return {
      name: adapter.name,
      supported: true,
      mode: adapter.mode,
      autoSubmitAllowed: adapter.mode === "auto",
    };
  }
  if (flags.genericHeuristic === true && url.protocol === "https:")
    return {
      name: "generic",
      supported: true,
      mode: "fill-review",
      autoSubmitAllowed: false,
    };
  return { name: "unsupported", supported: false, mode: "none" };
}

export function isAssistSite(urlValue) {
  try {
    const url = new URL(urlValue);
    return url.protocol === "https:" && ASSIST_SITES.includes(url.hostname);
  } catch {
    return false;
  }
}
