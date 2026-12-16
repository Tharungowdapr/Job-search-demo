#!/usr/bin/env node
// Golden evaluation: 20 sample JDs with expected verdict bands.
// Default uses the deterministic mock model (CI-safe, no network).
// Use --local to call a local Ollama model (OLLAMA_URL / OLLAMA_MODEL).
import fs from "node:fs";
import { evaluateBatch } from "../sources/evaluator.mjs";
import { createEvaluationCache, triageJob } from "../sources/triage.mjs";

const profile = {
  skills: ["Python", "FastAPI", "SQL", "React", "PyTorch"],
  yearsExperience: 0,
  preferences: {
    roleFamilies: ["sde-backend", "ml-engineer", "data-analytics"],
    locations: ["Bengaluru", "Remote India"],
    batchYear: "2027",
  },
};

export function loadGoldenJobs() {
  return JSON.parse(
    fs.readFileSync("tests/fixtures/golden-jds.json", "utf8"),
  ).map((item) => ({
    ...item,
    id: item.id,
    url: `https://jobs.test/${item.id}`,
    applyUrl: `https://jobs.test/${item.id}`,
    location: /remote/i.test(item.description)
      ? "Remote - India"
      : "Bengaluru, India",
    remote: /remote/i.test(item.description),
    compensation: (item.description.match(/₹[\d,]+(?:\s*LPA)?/) || [""])[0],
    guard: { verdict: "clean", findings: [] },
  }));
}

function mockModel() {
  return async (request) => {
    const batch = JSON.parse(
      request.prompt.match(
        /<<<UNTRUSTED_JOB_POSTING_DATA>>>\n([\s\S]*?)\n<<<END_UNTRUSTED_JOB_POSTING_DATA>>>/,
      )?.[1] || "[]",
    );
    return JSON.stringify({
      results: batch.map((job) => {
        const triage = triageJob(
          {
            ...job,
            location: /remote/i.test(job.description)
              ? "Remote - India"
              : "Bengaluru, India",
            remote: /remote/i.test(job.description),
            compensation: (job.description.match(/₹[\d,]+(?:\s*LPA)?/) || [
              "",
            ])[0],
          },
          profile,
          { indiaBase: 15 },
        );
        return {
          id: job.id,
          fitScore: triage.score >= 60 ? 4.2 : triage.score >= 20 ? 3.2 : 1.5,
          score: triage.score,
          verdict:
            triage.score >= 60
              ? "apply"
              : triage.score >= 20
                ? "maybe"
                : "skip",
          requirements: [],
          workAuth: "unknown",
          yearsGap: 0,
          redFlags: [],
          resumeFamily: "sde-backend",
        };
      }),
    });
  };
}

function localOllamaModel() {
  const base = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
  const model = process.env.OLLAMA_MODEL || "llama3.2:3b";
  return async (request) => {
    const response = await fetch(`${base}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        prompt: request.prompt,
        stream: false,
        format: "json",
        options: { temperature: 0 },
      }),
    });
    if (!response.ok) throw new Error(`Ollama HTTP ${response.status}`);
    const data = await response.json();
    return data.response;
  };
}

export async function runGolden({
  modelCall = mockModel(),
  tier = "economy",
} = {}) {
  const jobs = loadGoldenJobs();
  const out = await evaluateBatch({
    jobs,
    profile,
    settings: { indiaBase: 15 },
    tier,
    modelCall,
    cache: createEvaluationCache(),
  });
  const rows = out.results.map((item) => {
    const expected = jobs.find((job) => job.id === item.jobId).expected;
    return {
      id: item.jobId,
      expected,
      got: item.verdict,
      score: item.score,
      ok: item.verdict === expected,
      source: item.source,
    };
  });
  const matched = rows.filter((row) => row.ok).length;
  return {
    rows,
    matched,
    total: rows.length,
    percent: Math.round((matched / rows.length) * 100),
    stats: out.stats,
  };
}

const isCli =
  process.argv[1] &&
  process.argv[1].replace(/\\/g, "/").endsWith("scripts/eval-golden.mjs");
if (isCli) {
  const useLocal = process.argv.includes("--local");
  const result = await runGolden({
    modelCall: useLocal ? localOllamaModel() : mockModel(),
  });
  for (const row of result.rows)
    console.log(
      `${row.ok ? "OK  " : "MISS"} ${row.id} expected=${row.expected} got=${row.got} score=${row.score}`,
    );
  console.log(
    `Golden eval: ${result.matched}/${result.total} (${result.percent}%) using ${useLocal ? "local Ollama" : "mock model"}.`,
  );
  if (result.percent < 80) process.exit(1);
}
