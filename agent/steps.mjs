import {
  boardsByProvider,
  mergeJobs,
  normalizeSources,
  reviewJob,
} from "../core/review.mjs";
import { appendAudit } from "../core/audit.mjs";

export const DAILY_CHAIN = Object.freeze([
  "fetch",
  "scan",
  "dedupe",
  "eligibility",
  "score",
  "digest",
  "notify",
  "prepare",
  "apply",
  "mail-sync",
  "followups",
]);

export function scoreForJob(job) {
  const decision = job.eligibilityReview?.decision;
  const base = decision === "pass" ? 80 : decision === "review" ? 55 : 15;
  const relevance = Number(job.profileRelevance?.score || 0);
  const score = Math.max(
    0,
    Math.min(100, Math.round(base * 0.6 + relevance * 0.4)),
  );
  const band = score >= 70 ? "strong" : score >= 45 ? "maybe" : "weak";
  return { score, band };
}

function isRecent(job, now, hours = 48) {
  if (!job.postedAt) return false;
  const posted = new Date(job.postedAt).getTime();
  if (!Number.isFinite(posted)) return false;
  return now.getTime() - posted <= hours * 3600_000;
}

/**
 * Builds the idempotent pipeline step handlers. Optional integrations
 * (prepare/apply/mail) are injected so tests and cloud mode can override them.
 */
export function createSteps({
  workspace,
  discoverJobs = null,
  removeDeadBoards = null,
  scanProviders = null,
  notifier = null,
  handlers = {},
  now = () => new Date(),
} = {}) {
  async function mutate(fn) {
    const data = await workspace.read();
    if (!data) return { summary: { skipped: "no-workspace" } };
    const result = await fn(data);
    if (result?.write !== false) await workspace.write(data);
    return { summary: result?.summary || {} };
  }

  const defaults = {
    scan: () =>
      mutate(async (data) => {
        if (!scanProviders || data.settings?.scanEnabled !== true)
          return { write: false, summary: { skipped: "scan-disabled" } };
        const result = await scanProviders({ data, now: now() });
        return {
          summary: {
            checkedBoards: result?.summary?.checkedBoards || 0,
            newJobs: result?.summary?.newJobs || 0,
            failed: result?.summary?.failed || 0,
            tokensUsed: 0,
          },
        };
      }),
    fetch: () =>
      mutate(async (data) => {
        const sources = normalizeSources(data.settings?.sources || []);
        if (!sources.length || !discoverJobs)
          return { write: false, summary: { skipped: "no-sources" } };
        const result = await discoverJobs(boardsByProvider(sources));
        data.jobs = mergeJobs(data.jobs, result.jobs || [], data);
        if (removeDeadBoards && Array.isArray(result.boards))
          data.settings.sources = removeDeadBoards(
            data.settings.sources,
            result.boards,
          );
        data.lastSync = now().toISOString();
        data.lastSyncErrors = (result.boards || [])
          .filter((item) => item.error)
          .map((item) => ({
            board: item.board,
            provider: item.provider,
            ...item.error,
          }));
        appendAudit(data, {
          action: "pipeline_fetch",
          details: {
            fetched: (result.jobs || []).length,
            errors: data.lastSyncErrors.length,
          },
        });
        return {
          summary: {
            fetched: (result.jobs || []).length,
            errors: data.lastSyncErrors.length,
          },
        };
      }),
    dedupe: () =>
      mutate(async (data) => {
        const seen = new Map();
        const unique = [];
        const duplicates = [];
        for (const job of data.jobs || []) {
          const key =
            job.url || `${job.company || ""}|${job.title || ""}`.toLowerCase();
          if (key && seen.has(key)) {
            duplicates.push(job);
            continue;
          }
          if (key) seen.set(key, job);
          unique.push(job);
        }
        if (duplicates.length) data.jobs = unique;
        return {
          write: duplicates.length > 0,
          summary: {
            duplicatesRemoved: duplicates.length,
            total: unique.length,
          },
        };
      }),
    eligibility: () =>
      mutate(async (data) => {
        let reviewed = 0;
        data.jobs = (data.jobs || []).map((job) => {
          if (job.demo) return job;
          reviewed += 1;
          return { ...reviewJob(job, data), status: job.status || "new" };
        });
        return { summary: { reviewed } };
      }),
    score: () =>
      mutate(async (data) => {
        let scored = 0;
        data.jobs = (data.jobs || []).map((job) => {
          if (job.demo) return job;
          scored += 1;
          return { ...job, ...scoreForJob(job) };
        });
        return { summary: { scored } };
      }),
    digest: () =>
      mutate(async (data) => {
        const current = now();
        const topN = Number(data.settings?.digestTopN || 10);
        const candidates = (data.jobs || [])
          .filter(
            (job) =>
              !job.demo &&
              ["new", "digested"].includes(job.status || "new") &&
              ["strong", "maybe"].includes(job.band),
          )
          .sort((a, b) => (b.score || 0) - (a.score || 0))
          .slice(0, topN);
        if (!candidates.length)
          return {
            write: false,
            summary: { items: 0, skipped: "no-new-jobs" },
          };
        const ids = new Set(candidates.map((job) => job.id));
        data.jobs = data.jobs.map((job) =>
          ids.has(job.id) ? { ...job, status: "digested" } : job,
        );
        const digest = {
          id: `digest-${current.toISOString().slice(0, 10)}`,
          generatedAt: current.toISOString(),
          items: candidates.map((job) => ({
            jobId: job.id,
            title: job.title,
            company: job.company,
            url: job.url,
            score: job.score,
            band: job.band,
            eligibility: job.eligibilityReview?.decision || "review",
            fitReasons: job.profileRelevance?.reasons || [],
            fast: isRecent(job, current),
            fastThresholdHours: 48,
            resumeId:
              data.resumeSelections?.[job.id] ||
              data.structuredProfile?.activeResumeId ||
              null,
            mode:
              data.settings?.autoSubmitApproved &&
              data.settings?.autoApplyEnabled
                ? "auto"
                : "manual",
          })),
        };
        data.digest = digest;
        data.digests = [digest, ...(data.digests || [])].slice(0, 30);
        appendAudit(data, {
          action: "digest_created",
          entityType: "digest",
          entityId: digest.id,
          details: { items: digest.items.length },
        });
        return { summary: { items: digest.items.length, digestId: digest.id } };
      }),
    notify: () =>
      mutate(async (data) => {
        if (!data.digest?.items?.length || !notifier)
          return { write: false, summary: { skipped: "no-digest" } };
        const top = data.digest.items
          .slice(0, 5)
          .map(
            (item, index) =>
              `${index + 1}. ${item.title} · ${item.company} (${item.band}${item.fast ? ", FAST" : ""})`,
          )
          .join("\n");
        const publicUrl =
          process.env.PUBLIC_URL ||
          `http://127.0.0.1:${process.env.PORT || 8765}`;
        const topIds = data.digest.items.slice(0, 3).map((item) => item.jobId);
        let actions = [];
        const secret = process.env.APPROVAL_LINK_SECRET;
        if (secret && topIds.length) {
          const { approvalLinks } = await import("../core/approvals.mjs");
          const links = approvalLinks({
            secret,
            jobIds: topIds,
            digestId: data.digest.id,
            publicUrl,
            now: current.getTime(),
          });
          actions = [
            { label: "Approve top 3", url: links.approveUrl },
            { label: "Skip top 3", url: links.skipUrl },
            { label: "Open digest", url: links.openUrl },
          ];
        } else {
          actions = [{ label: "Open digest", url: `${publicUrl}/#digest` }];
        }
        const results = await notifier.send({
          title: `Northstar daily digest: ${data.digest.items.length} jobs`,
          message: `Top matches:\n${top}`,
          actions,
        });
        data.digest.delivery = [
          ...(data.digest.delivery || []),
          { at: now().toISOString(), results },
        ];
        appendAudit(data, {
          action: "digest_notified",
          entityType: "digest",
          entityId: data.digest.id,
          details: { channels: results.map((r) => r.channel) },
        });
        return {
          summary: {
            sent: results.filter((r) => r.ok).length,
            results,
          },
        };
      }),
    prepare: async ({ task, payload }) =>
      handlers.prepare
        ? handlers.prepare({ task, payload })
        : { summary: { skipped: "prepare-not-configured" } },
    apply: async ({ task, payload }) =>
      handlers.apply
        ? handlers.apply({ task, payload })
        : { summary: { skipped: "apply-not-configured" } },
    "mail-sync": async ({ task, payload }) =>
      handlers.mailSync
        ? handlers.mailSync({ task, payload })
        : { summary: { skipped: "mail-sync-not-configured" } },
    followups: async ({ task, payload }) =>
      handlers.followups
        ? handlers.followups({ task, payload })
        : { summary: { skipped: "followups-not-configured" } },
  };
  return {
    ...defaults,
    ...Object.fromEntries(
      Object.entries(handlers).filter(
        ([key]) =>
          typeof handlers[key] === "function" &&
          !["prepare", "mailSync", "followups"].includes(key),
      ),
    ),
  };
}
