import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { discoverJobs, removeDeadBoards } from "../sources.mjs";
import { evaluateEligibility } from "../eligibility.mjs";

const SUPPORTED = ["greenhouse", "lever", "ashby", "smartrecruiters"];

function asBoards(sources) {
  return Object.fromEntries(
    SUPPORTED.map((provider) => [
      provider,
      (Array.isArray(sources) ? sources : [])
        .filter(
          (item) =>
            item.provider === provider &&
            /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(item.board || ""),
        )
        .map((item) => ({
          slug: item.board,
          ...(item.company ? { company: item.company } : {}),
        })),
    ]),
  );
}

function review(job, data) {
  const settings = data.settings || {};
  const decision = evaluateEligibility(job, data.profile || {}, {
    entryLevelOnly: true,
    indiaAuthorized: true,
    openToOverseasRelocation: settings.relocation !== false,
    requiresVisaSponsorshipForRelocation: true,
    remoteFromIndiaAllowed: settings.remoteIndia !== false,
    minimumIndiaTotalCompensationINR:
      Number(settings.indiaTotal || 20) * 100_000,
    minimumIndiaBaseCompensationINR: Number(settings.indiaBase || 15) * 100_000,
    preferredIndiaBaseCompensationINR:
      Number(settings.indiaBaseTarget || 18) * 100_000,
    minimumOverseasAnnualUSD: Number(settings.usd || 90_000),
    minimumOverseasAnnualEUR: Number(settings.eur || 90_000),
  });
  const gate = decision.gates.location;
  const eligibility =
    decision.decision === "fail"
      ? "blocked"
      : decision.decision === "review"
        ? "unknown"
        : /india/i.test(`${job.location || ""} ${gate.evidence}`)
          ? "india"
          : /worldwide/i.test(gate.evidence)
            ? "remote"
            : "sponsor";
  return {
    ...job,
    status: "new",
    demo: false,
    eligibility,
    eligibilityReview: decision,
    updatedAt: new Date().toISOString(),
  };
}

export async function runOnce({
  statePath = path.resolve("data/workspace.json"),
  discover = discoverJobs,
} = {}) {
  const lockPath = `${statePath}.worker.lock`;
  await fs.mkdir(path.dirname(statePath), { recursive: true });
  const lock = await fs.open(lockPath, "wx", 0o600);
  try {
    const data = JSON.parse(await fs.readFile(statePath, "utf8"));
    const boards = asBoards(data.settings?.sources);
    if (!Object.values(boards).some((items) => items.length))
      throw new Error(
        "Configure at least one public ATS board in Settings before running the source worker.",
      );
    const result = await discover(boards);
    data.settings.sources = removeDeadBoards(
      data.settings.sources,
      result.boards,
    );
    const byUrl = new Map(
      (data.jobs || []).filter((job) => job.url).map((job) => [job.url, job]),
    );
    const additions = [];
    for (const raw of result.jobs || []) {
      const job = review(
        { ...raw, compensation: raw.compensation || "" },
        data,
      );
      const prior = byUrl.get(job.url);
      if (prior)
        Object.assign(prior, {
          description: job.description || prior.description,
          location: job.location || prior.location,
          compensation: job.compensation || prior.compensation,
          postedAt: job.postedAt,
          eligibility: job.eligibility,
          eligibilityReview: job.eligibilityReview,
          source: job.source,
          sourceName: job.sourceName || prior.sourceName,
          sourceUrl: job.sourceUrl || prior.sourceUrl,
          sourceId: job.sourceId,
        });
      else {
        additions.push(job);
        byUrl.set(job.url, job);
      }
    }
    data.jobs = [...additions, ...(data.jobs || [])];
    data.lastSync = new Date().toISOString();
    data.lastSyncErrors = (result.boards || [])
      .filter((item) => item.error)
      .map((item) => ({
        board: item.board,
        provider: item.provider,
        ...item.error,
      }));
    const temporary = `${statePath}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(data, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    await fs.rename(temporary, statePath);
    return {
      fetched: (result.jobs || []).length,
      added: additions.length,
      errors: data.lastSyncErrors.length,
    };
  } finally {
    await lock.close();
    await fs.rm(lockPath, { force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  runOnce().then(
    (result) =>
      process.stdout.write(
        `${JSON.stringify({ time: new Date().toISOString(), level: "info", event: "source_worker_complete", ...result })}\n`,
      ),
    (error) => {
      process.stderr.write(
        `${JSON.stringify({ time: new Date().toISOString(), level: "error", event: "source_worker_failed", message: error.message })}\n`,
      );
      process.exitCode = 1;
    },
  );
}
