export const PORTFOLIO_CHECKS = [
  { key: "readme", points: 15, label: "README present" },
  {
    key: "readmeSections",
    points: 15,
    label: "README has problem, stack and run steps",
  },
  {
    key: "screenshots",
    points: 5,
    label: "README includes screenshots or demo images",
  },
  {
    key: "demoLink",
    points: 10,
    label: "README/profile includes a live demo link",
  },
  { key: "demoUp", points: 15, label: "Live demo URL returns 200" },
  { key: "recent", points: 10, label: "Commit in the last 90 days" },
  { key: "license", points: 5, label: "License present" },
  { key: "metadata", points: 10, label: "Description and topics set" },
  { key: "testsBadge", points: 15, label: "Tests or CI badge in README" },
];

export function parseRepoRef(project = {}) {
  const raw =
    `${project.repo || ""} ${project.link || ""} ${project.url || ""} ${project.github || ""}`.trim();
  const match = raw.match(
    /github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/,
  );
  if (!match) return null;
  return {
    owner: match[1],
    repo: match[2].replace(/\.git$/, "").replace(/[).,]+$/, ""),
  };
}

async function fetchJson(fetchImpl, url, headers = {}) {
  try {
    const response = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, status: response.status, data: await response.json() };
  } catch (error) {
    return { ok: false, status: 0, error: error.message };
  }
}

async function fetchText(fetchImpl, url, headers = {}) {
  try {
    const response = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    return {
      ok: response.ok,
      status: response.status,
      text: response.ok ? await response.text() : "",
    };
  } catch (error) {
    return { ok: false, status: 0, error: error.message };
  }
}

function buildReadmeDiff({ readme, missing }) {
  if (!missing.length) return null;
  const additions = [];
  if (missing.includes("readmeSections"))
    additions.push(
      "## Problem\nWhat problem does this solve, and for whom?\n\n## Stack\nLanguages, frameworks and infrastructure used.\n\n## Run locally\n```bash\ngit clone <repo>\nnpm install\nnpm start\n```",
    );
  if (missing.includes("screenshots"))
    additions.push("## Screenshots\n![Demo screenshot](docs/screenshot.png)");
  if (missing.includes("demoLink"))
    additions.push(
      "## Live demo\n[Open the live app](https://your-demo-url.example)",
    );
  if (missing.includes("testsBadge"))
    additions.push(
      "## Tests\n[![CI](https://github.com/OWNER/REPO/actions/workflows/ci.yml/badge.svg)](https://github.com/OWNER/REPO/actions/workflows/ci.yml)\n\nRun tests with `npm test`.",
    );
  const proposed = additions.join("\n\n");
  return {
    file: "README.md",
    approved: false,
    autoPush: false,
    note: "Review this diff and paste the sections you want. Northstar never pushes automatically.",
    diff: readme
      ? `--- README.md\n+++ README.md (proposed)\n@@ end of file @@\n+${proposed.replace(/\n/g, "\n+")}`
      : `--- /dev/null\n+++ README.md (proposed)\n+${proposed.replace(/\n/g, "\n+")}`,
    additions: proposed,
  };
}

function demoUrlOf(project = {}) {
  return project.demoUrl || project.demo || project.liveUrl || null;
}

/**
 * Check one project's health (0-100) using public GitHub API and a demo URL
 * check. Requires no token; an optional token raises rate limits.
 */
export async function checkProjectHealth(
  project = {},
  { fetchImpl = fetch, now = new Date(), token = "" } = {},
) {
  const ref = parseRepoRef(project);
  const demoUrl = demoUrlOf(project);
  const checks = {};
  const fixList = [];
  const notes = [];
  let readme = "";
  const headers = token
    ? { authorization: `Bearer ${token}`, "user-agent": "NorthstarHealth/1.0" }
    : { "user-agent": "NorthstarHealth/1.0" };

  if (ref) {
    const repo = await fetchJson(
      fetchImpl,
      `https://api.github.com/repos/${ref.owner}/${ref.repo}`,
      headers,
    );
    if (repo.ok) {
      const meta = repo.data || {};
      const readmeFile = await fetchText(
        fetchImpl,
        `https://raw.githubusercontent.com/${ref.owner}/${ref.repo}/${meta.default_branch || "main"}/README.md`,
        headers,
      );
      readme = readmeFile.ok ? readmeFile.text : "";
      checks.readme = Boolean(readme.trim());
      const lower = readme.toLowerCase();
      checks.readmeSections =
        /##\s*(problem|overview|about)/.test(lower) &&
        /(stack|tech|built with)/.test(lower) &&
        /(run|install|setup|usage)/.test(lower);
      checks.screenshots = /!\[[^\]]*\]\([^)]+\)|<img\s/i.test(readme);
      checks.demoLink =
        Boolean(demoUrl) ||
        /https?:\/\//i.test(readme.replace(/github\.com\/[^\s)]+/gi, ""));
      const pushed = new Date(meta.pushed_at || meta.updated_at || 0).getTime();
      checks.recent =
        Number.isFinite(pushed) && now.getTime() - pushed <= 90 * 86_400_000;
      checks.license = Boolean(meta.license?.spdx_id || meta.license?.name);
      checks.metadata =
        Boolean(meta.description) &&
        Array.isArray(meta.topics) &&
        meta.topics.length > 0;
      checks.testsBadge =
        /(actions\/workflows\/.*badge|coveralls|codecov|test(s)?\s*passing|!\[.*tests?)/i.test(
          readme,
        );
    } else {
      notes.push(
        `GitHub API returned ${repo.status || "error"} for ${ref.owner}/${ref.repo}.`,
      );
    }
  } else if (project.link || project.url) {
    // Non-GitHub link: still check the demo URL.
    checks.demoLink = Boolean(demoUrl || project.link || project.url);
    notes.push("No GitHub repo URL found; only the demo link was checked.");
  }

  let demoStatus = null;
  if (demoUrl) {
    try {
      const response = await fetchImpl(demoUrl, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(8000),
        headers: { "user-agent": "NorthstarHealth/1.0" },
      });
      demoStatus = response.status;
      checks.demoUp = response.status >= 200 && response.status < 400;
    } catch (error) {
      demoStatus = 0;
      checks.demoUp = false;
      notes.push(`Demo URL request failed: ${error.message}`);
    }
  } else {
    checks.demoUp = false;
    checks.demoLink = Boolean(checks.demoLink);
  }

  let score = 0;
  const missing = [];
  for (const item of PORTFOLIO_CHECKS) {
    const passed = Boolean(checks[item.key]);
    if (passed) score += item.points;
    else if (item.key !== "demoLink" || demoUrl || ref) missing.push(item.key);
  }
  // Only apply section/metadata checks when a GitHub repo exists.
  if (!ref) {
    for (const key of [
      "readme",
      "readmeSections",
      "screenshots",
      "recent",
      "license",
      "metadata",
      "testsBadge",
    ]) {
      const item = PORTFOLIO_CHECKS.find((check) => check.key === key);
      if (!checks[key]) score -= 0;
      if (item && !missing.includes(key) && !checks[key]) missing.push(key);
    }
    score = Math.max(0, score);
  }
  for (const item of PORTFOLIO_CHECKS) {
    if (!checks[item.key]) fixList.push(`Add: ${item.label}`);
  }
  if (demoUrl && checks.demoUp === false)
    fixList.unshift(
      `Fix or redirect the demo link (${demoUrl}) — it is down (status ${demoStatus ?? "error"}).`,
    );

  return {
    project: project.name || project.title || ref?.repo || "project",
    repo: ref ? `${ref.owner}/${ref.repo}` : null,
    demoUrl,
    demoStatus,
    demoDown: Boolean(demoUrl) && checks.demoUp === false,
    checks,
    missing,
    score: Math.max(0, Math.min(100, score)),
    fixList,
    readmeDiff: buildReadmeDiff({ readme, missing }),
    notes,
    checkedAt: now.toISOString(),
    mode: token ? "github-token" : "public-github-api",
  };
}

/** Daily check across all profile projects; emits alerts when a demo goes down. */
export async function checkAllProjects(
  projects = [],
  { fetchImpl = fetch, now = new Date(), token = "", previous = {} } = {},
) {
  const results = [];
  const alerts = [];
  for (const project of projects) {
    const health = await checkProjectHealth(project, { fetchImpl, now, token });
    results.push(health);
    const key = health.project;
    const wasDown = previous[key]?.demoDown;
    if (health.demoDown && !wasDown)
      alerts.push({
        kind: "demo_down",
        project: health.project,
        demoUrl: health.demoUrl,
        status: health.demoStatus,
        message: `Demo link for ${health.project} is down (${health.demoUrl}). Recruiters may click it.`,
      });
  }
  return {
    results,
    alerts,
    averageScore: results.length
      ? Math.round(
          results.reduce((sum, item) => sum + item.score, 0) / results.length,
        )
      : 0,
    checkedAt: now.toISOString(),
  };
}

/** Surface the best 2-3 tagged projects for a job (resume and outreach). */
export function projectsForJob(projects = [], job = {}, limit = 3) {
  const jd =
    `${job.title || ""} ${job.description || ""} ${(job.tags || []).join(" ")}`.toLowerCase();
  return projects
    .map((project) => {
      const tags = [...(project.tags || []), ...(project.stack || [])].map(
        (tag) => String(tag).toLowerCase(),
      );
      const matched = tags.filter((tag) => tag && jd.includes(tag));
      return {
        project,
        matched,
        score: matched.length * 2 + (project.featured ? 1 : 0),
      };
    })
    .filter((item) => item.score > 0 || projects.length <= limit)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => ({ ...item.project, matchedTags: item.matched }));
}
