import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  discoverJobs,
  removeDeadBoards,
  searchPublicJobs,
} from "../sources.mjs";
let discoveryInProgress = false;
export async function handleDiscovery(ctx, req, res, url) {
  const {
    send,
    readJson,
    readState,
    writeState,
    reviewJob,
    mergeJobs,
    normalizeSources,
  } = ctx;
  if (url.pathname === "/api/discover" && req.method === "POST") {
    if (discoveryInProgress)
      return send(res, 409, {
        error: "A discovery run is already in progress.",
      });
    const input = await readJson(req, 40_000);
    const sources = normalizeSources(input.sources);
    if (!sources.length)
      return send(res, 400, {
        error:
          "Add a valid Greenhouse, Lever, Ashby, or SmartRecruiters board identifier in Settings.",
      });
    discoveryInProgress = true;
    try {
      const result = await discoverJobs({
        greenhouse: sources
          .filter((x) => x.provider === "greenhouse")
          .map((x) => ({ slug: x.board, company: x.company })),
        lever: sources
          .filter((x) => x.provider === "lever")
          .map((x) => ({ slug: x.board, company: x.company })),
        ashby: sources
          .filter((x) => x.provider === "ashby")
          .map((x) => ({ slug: x.board, company: x.company })),
        smartrecruiters: sources
          .filter((x) => x.provider === "smartrecruiters")
          .map((x) => ({ slug: x.board, company: x.company })),
      });
      const data = await readState();
      if (data) {
        data.jobs = mergeJobs(data.jobs, result.jobs, data);
        data.settings.sources = removeDeadBoards(
          data.settings?.sources,
          result.boards,
        );
        data.lastSync = new Date().toISOString();
        data.lastSyncErrors = result.boards
          .filter((item) => item.error)
          .map((item) => ({
            board: item.board,
            provider: item.provider,
            ...item.error,
          }));
        await writeState(data);
      }
      return send(res, 200, {
        jobs: result.jobs,
        errors: result.boards
          .filter((x) => x.error)
          .map((x) => ({ board: x.board, provider: x.provider, ...x.error })),
        syncedAt: new Date().toISOString(),
      });
    } finally {
      discoveryInProgress = false;
    }
  }
  if (url.pathname === "/api/jobs/search" && req.method === "POST") {
    if (discoveryInProgress)
      return send(res, 409, {
        error: "Another job search is already running.",
      });
    const input = await readJson(req, 8_000),
      prompt = String(input.prompt || "")
        .trim()
        .slice(0, 1000);
    if (prompt.length < 3)
      return send(res, 400, {
        error: "Describe a role, skill, or location to search.",
      });
    const data = await readState();
    if (!data)
      return send(res, 404, {
        error: "Save your local profile first by refreshing Northstar.",
      });
    const providers = [
      "remotive",
      "arbeitnow",
      "weworkremotely",
      "hackernews",
    ].filter(
      (provider) =>
        Array.isArray(input.providers) && input.providers.includes(provider),
    );
    const boards = normalizeSources(data.settings?.sources || []);
    if (!providers.length && !boards.length)
      return send(res, 400, {
        error:
          "Enable a public no-key source in Settings before using the search agent.",
      });
    discoveryInProgress = true;
    try {
      const result = await searchPublicJobs({ prompt, providers, boards });
      if (!result.jobs.length && result.sources.every((source) => source.error))
        return send(res, 502, {
          error: `All enabled sources failed: ${result.sources.map((source) => `${source.source}: ${source.error}`).join(" · ")}`,
          sources: result.sources,
        });
      data.jobs = mergeJobs(
        (data.jobs || []).filter((job) => !job.demo),
        result.jobs,
        data,
      );
      const searches = new Map(result.jobs.map((job) => [job.url, job]));
      for (const job of data.jobs) {
        const searched = searches.get(job.url);
        if (searched) {
          job.searchRank = searched.searchRank;
          job.searchMatchReasons = searched.searchMatchReasons || [];
        }
      }
      data.lastAgentSearch = {
        prompt,
        at: new Date().toISOString(),
        sources: result.sources,
      };
      data.lastSync = new Date().toISOString();
      await writeState(data);
      return send(res, 200, {
        jobs: data.jobs,
        matches: result.jobs.length,
        sources: result.sources,
        terms: result.terms,
        search: data.lastAgentSearch,
      });
    } finally {
      discoveryInProgress = false;
    }
  }
  return false;
}
