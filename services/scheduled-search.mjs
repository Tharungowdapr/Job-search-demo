import path from "node:path";
import { randomUUID } from "node:crypto";
import { latestOccurrence, zonedParts } from "./scheduler.mjs";
import { defaultScanProviders } from "./provider-scan.mjs";
import { boardsByProvider, mergeJobs, normalizeSources } from "../core/review.mjs";
import { discoverJobs } from "../sources.mjs";

function times(settings) {
  return [...new Set([settings.time || "08:00", settings.secondTime || "18:00"])].sort();
}

export function nextSearch(settings, now) {
  if (!settings.scheduleEnabled || settings.paused) return null;
  const zone = settings.timezone || "Asia/Kolkata";
  for (let offset = 0; offset <= 8; offset++) {
    const day = zonedParts(new Date(+now + offset * 86400000), zone);
    if (settings.frequency === "weekly" && day.weekday !== "Mon") continue;
    if (settings.frequency === "weekdays" && ["Sat", "Sun"].includes(day.weekday)) continue;
    for (const time of times(settings)) {
      const [hour, minute] = time.split(":").map(Number);
      if (offset || hour * 60 + minute > day.minutes)
        return `${day.key} ${time} ${zone}`;
    }
  }
  return null;
}

function dueSlot(data, now) {
  const settings = data?.settings;
  if (!settings?.scheduleEnabled || settings.paused) return null;
  const timezone = settings.timezone || "Asia/Kolkata";
  const latest = times(settings).map(time =>
    latestOccurrence({ settings: { ...settings, timezone, time }, now }).occurrenceAt
  ).sort().at(-1);
  if (data.searchCompletedThrough && data.searchCompletedThrough >= latest) return null;
  const last = data.lastScheduledRunAt;
  if (!data.searchCompletedThrough && last && data.lastScheduledRunStatus !== "completed_with_errors") {
    const local = zonedParts(new Date(last), timezone);
    const [date, time] = latest.split("T");
    const [hour, minute] = time.split(":").map(Number);
    if (local.key > date || (local.key === date && local.minutes >= hour * 60 + minute))
      return null;
  }
  return latest;
}

export async function scheduledSearch(workspace, {
  now = new Date(), dataDir = "data", scan = defaultScanProviders, discover = discoverJobs,
} = {}) {
  if (!dueSlot(await workspace.read(), now)) return null;
  const lease = { name: "desktop-search", owner: randomUUID(), now, ttlMs: 15 * 60_000 };
  if (!await workspace.acquireLease(lease)) return null;
  try {
    const data = await workspace.read();
    const slot = dueSlot(data, now);
    if (!slot || Date.parse(data.searchRetryAt) > +now) return null;
    const gap = +now - Date.parse(data.lastScheduledRunAt);
    const sinceDays = Number.isFinite(gap) ? Math.max(7, Math.ceil(gap / 86400000) + 1) : 14;
    const sources = normalizeSources(data.settings.sources);
    const previous = data.scheduledCheckpoint;
    let boardsOk = previous?.boardsOk || 0;
    try {
      if (sources.length && !previous) {
        const result = await discover(boardsByProvider(sources));
        boardsOk = result.boards.filter(board => !board.error).length;
        data.jobs = mergeJobs(data.jobs, result.jobs, data);
      }
      const { summary, checkpoint } = await scan({
        data, now, scheduled: true, sinceDays, checkpoint: previous?.checkpoint,
        healthPath: path.join(dataDir, "provider-health.db"),
      });
      const successes = (previous?.successes || 0) + summary.providersOk;
      data.scheduledCheckpoint = summary.interrupted ? { checkpoint, successes, boardsOk } : null;
      if (summary.interrupted || !(successes + boardsOk))
        throw new Error(summary.interrupted ? "Search interrupted. Resuming shortly." : "No source responded successfully.");
      data.lastScheduledRunAt = now.toISOString();
      data.lastScheduledRunKey = slot;
      data.searchCompletedThrough = slot;
      data.lastScheduledRunStatus = "completed";
      data.lastScheduledRunError = null;
      data.searchRetryAt = null;
    } catch (error) {
      data.lastScheduledRunStatus = "retrying";
      data.lastScheduledRunError = error.message;
      data.searchRetryAt = new Date(+now + 120000).toISOString();
    }
    await workspace.write(data);
    return { slot, status: data.lastScheduledRunStatus, sinceDays };
  } finally {
    await workspace.releaseLease(lease);
  }
}
