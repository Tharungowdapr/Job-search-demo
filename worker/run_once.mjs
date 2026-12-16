import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { discoverJobs, removeDeadBoards } from "../sources.mjs";
import {
  boardsByProvider,
  eligibilityForJob,
  reviewJob,
} from "../core/review.mjs";
import { createWorkspaceStore } from "../storage/index.mjs";

async function withLock(lockPath, fn) {
  await fs.mkdir(path.dirname(lockPath), { recursive: true });
  const lock = await fs.open(lockPath, "wx", 0o600);
  try {
    return await fn();
  } finally {
    await lock.close();
    await fs.rm(lockPath, { force: true });
  }
}

export async function runOnce({
  statePath = path.resolve("data/workspace.json"),
  store,
  discover = discoverJobs,
} = {}) {
  const lockPath = `${statePath}.worker.lock`;
  return withLock(lockPath, async () => {
    const data = store
      ? await store.load()
      : JSON.parse(await fs.readFile(statePath, "utf8"));
    if (!data) throw new Error("Workspace data is missing.");
    const boards = boardsByProvider(data.settings?.sources);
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
      const base = { ...raw, compensation: raw.compensation || "" };
      const { eligibilityReview, eligibility } = eligibilityForJob(base, data);
      const job = {
        ...base,
        status: "new",
        demo: false,
        eligibility,
        eligibilityReview,
        updatedAt: new Date().toISOString(),
      };
      const prior = byUrl.get(job.url);
      if (prior)
        Object.assign(prior, {
          description: job.description || prior.description,
          location: job.location || prior.location,
          compensation: job.compensation || prior.compensation,
          postedAt: job.postedAt,
          eligibility: job.eligibility,
          eligibilityReview: job.eligibilityReview,
          profileRelevance: reviewJob(job, data).profileRelevance,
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
    if (store) await store.save(data);
    else {
      const temporary = `${statePath}.tmp`;
      await fs.writeFile(temporary, JSON.stringify(data, null, 2), {
        encoding: "utf8",
        mode: 0o600,
      });
      await fs.rename(temporary, statePath);
    }
    return {
      fetched: (result.jobs || []).length,
      added: additions.length,
      errors: data.lastSyncErrors.length,
    };
  });
}

export async function runOnceWithStore({
  dataDir = path.resolve("data"),
  databaseUrl = process.env.DATABASE_URL,
} = {}) {
  const store = createWorkspaceStore({ dataDir, databaseUrl });
  try {
    return await runOnce({
      statePath: path.join(dataDir, "workspace.json"),
      store,
    });
  } finally {
    await store.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  runOnceWithStore().then(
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
