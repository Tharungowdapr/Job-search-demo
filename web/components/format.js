// Shared plain-language formatting helpers for all pages.
import { escapeHtml } from "../api.js";

export const STAGES = [
  "Preparing",
  "Applied",
  "Replied",
  "Interview",
  "Offer",
  "Closed",
];

export function formatDate(value, { time = false } = {}) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(time ? { hour: "numeric", minute: "2-digit" } : {}),
  });
}

export function timeAgo(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days <= 14) return `${days} day${days === 1 ? "" : "s"} ago`;
  return formatDate(value);
}

export function scoreRing(score) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) {
    return `<span class="ring ring-low" style="--score: 0" title="Not scored yet"><span>?</span></span>`;
  }
  const value = Math.max(0, Math.min(100, Math.round(Number(score))));
  const tone = value >= 70 ? "" : value >= 45 ? " ring-mid" : " ring-low";
  return `<span class="ring${tone}" style="--score: ${value}" title="Match score ${value} out of 100"><span>${value}</span></span>`;
}

export function roleType(title = "") {
  const value = String(title).toLowerCase();
  if (
    /(machine learning|\bml\b|\bai\b|artificial intelligence|data scien|deep learning|\bnlp\b|computer vision|llm)/.test(
      value,
    )
  )
    return "AI / ML";
  if (
    /data (engineer|analyst|scientist)|analytics|business intelligence/.test(
      value,
    )
  )
    return "Data";
  if (
    /(devops|sre|site reliability|cloud|platform|infrastructure|security)/.test(
      value,
    )
  )
    return "DevOps / Cloud";
  if (
    /(software|backend|back-end|frontend|front-end|full[- ]stack|developer|programmer|\bsde\b|web)/.test(
      value,
    )
  )
    return "Software";
  return "Other";
}

export function locationGroup(job) {
  if (job.indiaRemote || job.remote) return "Remote";
  if (
    /(india|bengaluru|bangalore|hyderabad|pune|mumbai|chennai|delhi|noida|gurugram|gurgaon|kolkata|ahmedabad|kochi|jaipur)/i.test(
      `${job.location || ""} ${job.city || ""} ${job.country || ""}`,
    )
  )
    return "India";
  return "Outside India";
}

export function autoApplySupported(job) {
  const name = String(job.ats || job.source || "").toLowerCase();
  return ["greenhouse", "lever", "ashby"].includes(name);
}

export function stageOf(app = {}) {
  const value = String(app.stage || app.state || "").toLowerCase();
  if (value === "offer" || value === "offered") return "Offer";
  if (value === "interview" || value === "interviewing") return "Interview";
  if (
    [
      "rejected",
      "rejected_by_employer",
      "withdrawn",
      "closed",
      "declined",
      "skipped",
    ].includes(value)
  )
    return "Closed";
  if (
    [
      "replied",
      "received",
      "acknowledged",
      "assessment",
      "oa",
      "test",
    ].includes(value)
  )
    return "Replied";
  if (
    [
      "prepared",
      "needs_help",
      "needs_manual",
      "approved_to_submit",
      "awaiting_user_review",
      "awaiting_human",
      "preparing",
      "filled",
    ].includes(value)
  )
    return "Preparing";
  return "Applied";
}

export function stateForStage(stage) {
  return (
    {
      Preparing: "prepared",
      Applied: "submitted",
      Replied: "replied",
      Interview: "interview",
      Offer: "offer",
      Closed: "closed",
    }[stage] || "submitted"
  );
}

export function guessResumeFamily(name = "") {
  const value = String(name).toLowerCase();
  if (/(ml|machine|ai|data scien|dl|nlp|cv)/.test(value)) return "ML / AI";
  if (/(data|analytics|bi)/.test(value)) return "Data";
  if (/(sde|software|backend|frontend|full)/.test(value)) return "SDE";
  return "General";
}

export function nextSearchText(schedule = {}) {
  if (!schedule?.enabled) return "no daily search set";
  const next = schedule.nextRunAt;
  if (!next) return "next search time not set";
  const [datePart, timePart = "", zone = ""] = String(next).split(" ");
  const [hourText, minuteText] = timePart.split(":");
  const hour = Number(hourText);
  const minute = Number(minuteText || 0);
  const label = Number.isFinite(hour)
    ? `${((hour + 11) % 12) + 1}:${String(minute).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`
    : timePart;
  let dayLabel = datePart;
  const target = new Date(`${datePart}T00:00:00`);
  if (!Number.isNaN(target.getTime())) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = Math.round((target - today) / 86_400_000);
    if (diff === 0) dayLabel = "today";
    else if (diff === 1) dayLabel = "tomorrow";
    else
      dayLabel = target.toLocaleDateString(undefined, {
        weekday: "long",
        day: "numeric",
        month: "short",
      });
  }
  return `${dayLabel} ${label}${zone ? ` (${zone})` : ""}`;
}

export function statusLine(status, helpCount = 0) {
  if (!status) return "Connecting to the local app...";
  if (status.paused) return "Paused";
  if (helpCount > 0) return `Needs your help: ${helpCount}`;
  if (!status.schedule?.enabled) return "Running - daily search is off";
  return `Running - next search ${nextSearchText(status.schedule)}`;
}

export function listText(value) {
  return String(value || "")
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function toCsv(rows) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const text = String(cell ?? "");
          return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(","),
    )
    .join("\n");
}

export function htmlList(items) {
  return `<ul class="checklist-bullets">${items
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join("")}</ul>`;
}
