// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
import {
  systemPrompt,
  validateJsonSchema,
  validateModelLinks,
  wrapUntrusted,
} from "../security/prompt.mjs";
import {
  DEFAULT_APPLY_LINE,
  PROMPT_VERSION,
  createEvaluationCache,
  evaluationCacheKey,
  extractYears,
  profileYears,
  spendTierRoute,
  triageJob,
} from "./triage.mjs";

export const EVALUATION_SCHEMA = {
  fitScore: { type: "number", required: true, min: 1, max: 5 },
  score: { type: "number", required: true, min: 0, max: 100 },
  verdict: { type: "string", required: true, enum: ["apply", "maybe", "skip"] },
  requirements: { type: "array", required: true },
  workAuth: { type: "string", required: false },
  yearsGap: { type: "number", required: false },
  redFlags: { type: "array", required: false },
  resumeFamily: { type: "string", required: false },
};

export function rulesOnlyEvaluation(job = {}, profile = {}, settings = {}) {
  const triage = triageJob(job, profile, settings);
  const fitScore = Math.max(
    1,
    Math.min(5, Math.round((triage.score / 100) * 4 + 1)),
  );
  const verdict =
    triage.score >= 65 ? "apply" : triage.score >= 45 ? "maybe" : "skip";
  return {
    fitScore,
    score: triage.score,
    verdict,
    requirements: [],
    workAuth: "unknown",
    yearsGap: 0,
    redFlags: triage.reasons.filter((reason) =>
      /needs|senior|below|not/.test(reason),
    ),
    resumeFamily: triage.familyMatch?.family || "default",
    source: "rules_fallback",
    weightSource: "estimated",
  };
}

function normalizeEvaluation(raw, { job, profile, settings, model }) {
  const applyLine = Number(settings.applyLine ?? DEFAULT_APPLY_LINE);
  const requirements = Array.isArray(raw.requirements) ? raw.requirements : [];
  const allEstimated =
    requirements.length > 0 &&
    requirements.every((item) => item?.weightSource === "estimated");
  let fitScore = Math.max(1, Math.min(5, Number(raw.fitScore)));
  let score = Math.max(0, Math.min(100, Math.round(Number(raw.score))));
  let verdict = ["apply", "maybe", "skip"].includes(raw.verdict)
    ? raw.verdict
    : "maybe";
  // Estimated weights can never produce the top band.
  if (allEstimated) {
    fitScore = Math.min(fitScore, 3.9);
    score = Math.min(score, 79);
    if (verdict === "apply" && fitScore < applyLine) verdict = "maybe";
  }
  if (fitScore < applyLine && verdict === "apply") verdict = "maybe";
  if (fitScore >= applyLine && verdict === "skip") verdict = "maybe";
  return {
    fitScore,
    score,
    verdict,
    requirements: requirements.map((item) => ({
      requirement: String(item.requirement || "").slice(0, 200),
      weight: Number(item.weight) || 0,
      weightSource: ["jd-wording", "jd-structure", "estimated"].includes(
        item.weightSource,
      )
        ? item.weightSource
        : "estimated",
      evidence: String(item.evidence || "").slice(0, 300),
      met: ["yes", "partial", "no"].includes(item.met) ? item.met : "partial",
    })),
    workAuth: String(raw.workAuth || "unknown"),
    yearsGap: Number.isFinite(Number(raw.yearsGap)) ? Number(raw.yearsGap) : 0,
    redFlags: Array.isArray(raw.redFlags) ? raw.redFlags.map(String) : [],
    resumeFamily: String(raw.resumeFamily || "default"),
    source: "llm",
    model,
    weightSource: allEstimated ? "estimated" : "jd",
  };
}

/**
 * Evaluate one job with strict JSON, one repair retry, rules fallback, cache
 * and per-model invalid-output stats. Concurrency is the caller's job (1 for
 * local models).
 */
export async function evaluateJob({
  job = {},
  profile = {},
  settings = {},
  tier = "economy",
  modelCall = null,
  cache = null,
  stats = null,
  data = null,
  now = new Date(),
} = {}) {
  const route = spendTierRoute(tier, settings);
  const profileVersion = settings.profileVersion ?? 1;
  const key = evaluationCacheKey({
    job,
    profileVersion,
    model: route.model,
    promptVersion: PROMPT_VERSION,
  });
  if (cache) {
    const hit = cache.get(key);
    if (hit) return { ...hit, cached: true };
  }
  if (job.guard?.verdict === "blocked")
    return {
      verdict: "skip",
      score: 0,
      fitScore: 1,
      blocked: true,
      source: "posting_guard",
      cached: false,
    };
  if (typeof modelCall !== "function") {
    const fallback = rulesOnlyEvaluation(job, profile, settings);
    if (cache) cache.set(key, fallback);
    return { ...fallback, cached: false };
  }
  const prompt = [
    systemPrompt("evaluate"),
    `Profile: ${JSON.stringify({ skills: profile.skills || [], years: profileYears(profile), preferences: profile.preferences || {} })}`,
    `Job: ${wrapUntrusted(`${job.title || ""}\n${job.company || ""}\n${job.description || ""}`)}`,
    `Return strict JSON with fitScore 1-5, score 0-100, verdict apply|maybe|skip, requirements [{requirement,weight,weightSource,evidence,met}], workAuth, yearsGap, redFlags, resumeFamily. Default apply line is ${Number(settings.applyLine ?? DEFAULT_APPLY_LINE)}.`,
  ].join("\n");
  const modelStats = (stats = stats || { byModel: {} });
  const modelKey = `${route.provider}:${route.model}`;
  modelStats.byModel[modelKey] = modelStats.byModel[modelKey] || {
    calls: 0,
    invalid: 0,
    repaired: 0,
    fallback: 0,
  };
  const record = modelStats.byModel[modelKey];
  const callModel = async (repair) => {
    record.calls += 1;
    return modelCall({
      task: "evaluate",
      model: route.model,
      provider: route.provider,
      temperature: 0,
      responseFormat: "json",
      prompt: repair
        ? `${prompt}\nYour last reply was invalid. Reply with ONLY valid JSON matching the schema.`
        : prompt,
      repair,
    });
  };
  let raw = null;
  let parsed = null;
  let repaired = false;
  try {
    raw = await callModel(false);
    parsed = typeof raw === "string" ? safeParse(raw) : raw;
    if (!parsed || !validateJsonSchema(parsed, EVALUATION_SCHEMA).ok) {
      record.invalid += 1;
      repaired = true;
      record.repaired += 1;
      raw = await callModel(true);
      parsed = typeof raw === "string" ? safeParse(raw) : raw;
    }
  } catch {
    parsed = null;
  }
  if (!parsed || !validateJsonSchema(parsed, EVALUATION_SCHEMA).ok) {
    record.fallback += 1;
    const fallback = {
      ...rulesOnlyEvaluation(job, profile, settings),
      invalidOutput: true,
    };
    if (cache) cache.set(key, fallback);
    return { ...fallback, cached: false, repaired };
  }
  // Links/emails in output must exist in the posting or profile.
  const links = validateModelLinks(JSON.stringify(parsed), [
    job.description || "",
    job.url || "",
    JSON.stringify(profile),
  ]);
  if (!links.ok) {
    record.invalid += 1;
    const fallback = {
      ...rulesOnlyEvaluation(job, profile, settings),
      invalidOutput: true,
      linkViolations: links.violations,
    };
    if (cache) cache.set(key, fallback);
    return { ...fallback, cached: false, repaired };
  }
  const evaluation = normalizeEvaluation(parsed, {
    job,
    profile,
    settings,
    model: route.model,
  });
  if (data) {
    data.evaluationStats = modelStats;
    data.evaluationStats.invalidRate = modelStats.byModel[modelKey].calls
      ? modelStats.byModel[modelKey].invalid /
        modelStats.byModel[modelKey].calls
      : 0;
    if (data.evaluationStats.invalidRate > 0.1)
      data.evaluationStats.warning = `Model ${modelKey} invalid-output rate is above 10%.`;
  }
  if (cache) cache.set(key, evaluation);
  return {
    ...evaluation,
    cached: false,
    repaired,
    generatedAt: now.toISOString(),
  };
}

function safeParse(text) {
  const fenced = String(text).match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : String(text)).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** Batch evaluate 5-10 jobs per prompt, concurrency 1 for local models. */
export async function evaluateBatch({
  jobs = [],
  profile = {},
  settings = {},
  tier = "economy",
  modelCall = null,
  cache = createEvaluationCache(),
  batchSize = 8,
  stats = { byModel: {} },
  data = null,
  now = new Date(),
} = {}) {
  const size = Math.min(10, Math.max(5, Number(batchSize) || 8));
  const results = [];
  let llmCalls = 0;
  let cached = 0;
  const route = spendTierRoute(tier, settings);
  const pending = [];
  for (const job of jobs) {
    const key = evaluationCacheKey({
      job,
      profileVersion: settings.profileVersion ?? 1,
      model: route.model,
      promptVersion: PROMPT_VERSION,
    });
    const hit = cache.get(key);
    if (hit) {
      cached += 1;
      results.push({ jobId: job.id, ...hit, cached: true });
    } else if (job.guard?.verdict === "blocked") {
      results.push({
        jobId: job.id,
        verdict: "skip",
        score: 0,
        fitScore: 1,
        blocked: true,
        source: "posting_guard",
        cached: false,
      });
    } else {
      pending.push(job);
    }
  }
  for (let index = 0; index < pending.length; index += size) {
    const batch = pending.slice(index, index + size);
    if (typeof modelCall !== "function") {
      for (const job of batch) {
        const fallback = rulesOnlyEvaluation(job, profile, settings);
        cache.set(
          evaluationCacheKey({
            job,
            profileVersion: settings.profileVersion ?? 1,
            model: route.model,
            promptVersion: PROMPT_VERSION,
          }),
          fallback,
        );
        results.push({ jobId: job.id, ...fallback, cached: false });
      }
      continue;
    }
    llmCalls += 1;
    const prompt = [
      systemPrompt("evaluate"),
      `Profile: ${JSON.stringify({ skills: profile.skills || [], years: profileYears(profile), preferences: profile.preferences || {} })}`,
      `Evaluate each job independently. Return strict JSON {"results":[{"id":"...","fitScore":1-5,"score":0-100,"verdict":"apply|maybe|skip","requirements":[],"workAuth":"","yearsGap":0,"redFlags":[],"resumeFamily":""}]}.`,
      wrapUntrusted(
        JSON.stringify(
          batch.map((job) => ({
            id: job.id,
            title: job.title,
            company: job.company,
            description: String(job.description || "").slice(0, 1200),
          })),
        ),
      ),
    ].join("\n");
    let parsed = null;
    try {
      const raw = await modelCall({
        task: "evaluate_batch",
        model: route.model,
        provider: route.provider,
        temperature: 0,
        responseFormat: "json",
        prompt,
      });
      parsed = typeof raw === "string" ? safeParse(raw) : raw;
      if (!parsed || !Array.isArray(parsed.results)) {
        const repaired = await modelCall({
          task: "evaluate_batch",
          model: route.model,
          provider: route.provider,
          temperature: 0,
          responseFormat: "json",
          prompt: `${prompt}\nReply with ONLY valid JSON.`,
          repair: true,
        });
        parsed = typeof repaired === "string" ? safeParse(repaired) : repaired;
      }
    } catch {
      parsed = null;
    }
    const byId = new Map(
      (parsed?.results || []).map((item) => [item.id, item]),
    );
    for (const job of batch) {
      const item = byId.get(job.id);
      const check = item
        ? validateJsonSchema(item, EVALUATION_SCHEMA)
        : { ok: false };
      const evaluation = check.ok
        ? normalizeEvaluation(item, {
            job,
            profile,
            settings,
            model: route.model,
          })
        : {
            ...rulesOnlyEvaluation(job, profile, settings),
            invalidOutput: true,
          };
      cache.set(
        evaluationCacheKey({
          job,
          profileVersion: settings.profileVersion ?? 1,
          model: route.model,
          promptVersion: PROMPT_VERSION,
        }),
        evaluation,
      );
      results.push({ jobId: job.id, ...evaluation, cached: false });
    }
  }
  return {
    results,
    stats: {
      total: jobs.length,
      cached,
      llmCalls,
      batches: Math.ceil(pending.length / size),
      savedPercent: jobs.length
        ? Math.round(((jobs.length - llmCalls) / jobs.length) * 100)
        : 0,
    },
    modelStats: stats,
    route,
    generatedAt: now.toISOString(),
  };
}
