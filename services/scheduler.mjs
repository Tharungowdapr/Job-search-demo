const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function zonedParts(date, timezone = "UTC") {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone || "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  const hour = Number(parts.hour) % 24;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour,
    minute: Number(parts.minute),
    weekday: parts.weekday,
    key: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: hour * 60 + Number(parts.minute),
  };
}

function parseTime(value) {
  const [hour, minute] = String(value || "08:00")
    .split(":")
    .map(Number);
  return {
    hour: Number.isInteger(hour) && hour >= 0 && hour < 24 ? hour : 8,
    minute: Number.isInteger(minute) && minute >= 0 && minute < 60 ? minute : 0,
  };
}

function eligibleDay(weekday, frequency) {
  if (frequency === "weekdays") return !["Sat", "Sun"].includes(weekday);
  if (frequency === "weekly") return weekday === "Mon";
  return true;
}

function compareWall(a, b) {
  return a.key === b.key ? a.minutes - b.minutes : a.key < b.key ? -1 : 1;
}

export function latestOccurrence({ settings = {}, now = new Date() } = {}) {
  const timezone = settings.timezone || "UTC";
  const { hour, minute } = parseTime(settings.time);
  const setMinutes = hour * 60 + minute;
  const frequency = settings.frequency || "daily";
  for (let offset = 0; offset <= 8; offset += 1) {
    const probe = zonedParts(
      new Date(now.getTime() - offset * 86_400_000),
      timezone,
    );
    if (!eligibleDay(probe.weekday, frequency)) continue;
    if (offset === 0 && probe.minutes < setMinutes) continue;
    const occurrenceWall = { key: probe.key, minutes: setMinutes };
    const nowWall = zonedParts(now, timezone);
    const lateBy =
      offset === 0
        ? nowWall.minutes - setMinutes
        : 24 * 60 - setMinutes + nowWall.minutes;
    return {
      occurrenceKey: probe.key,
      occurrenceAt: `${probe.key}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
      occurrenceWall,
      lateByMinutes: lateBy,
    };
  }
  return null;
}

/**
 * Decide whether a scheduled run is due. Missed occurrences are caught up on
 * wake/boot. `sleptMs` reports a detected sleep gap from `lastSeenAt`.
 */
export function computeDue({
  settings = {},
  now = new Date(),
  lastRunAt = null,
  lastSeenAt = null,
} = {}) {
  const timezone = settings.timezone || "UTC";
  const sleptMs =
    lastSeenAt instanceof Date
      ? Math.max(0, now.getTime() - lastSeenAt.getTime())
      : 0;
  if (!settings.scheduleEnabled)
    return { due: false, occurrenceKey: null, sleptMs, reason: "disabled" };
  const occurrence = latestOccurrence({ settings, now });
  if (!occurrence)
    return { due: false, occurrenceKey: null, sleptMs, reason: "waiting" };
  const lastWall = lastRunAt ? zonedParts(new Date(lastRunAt), timezone) : null;
  const due = !lastWall || compareWall(lastWall, occurrence.occurrenceWall) < 0;
  return {
    due,
    occurrenceKey: occurrence.occurrenceKey,
    occurrenceAt: occurrence.occurrenceAt,
    sleptMs,
    catchUp: due && occurrence.lateByMinutes > 5,
    reason: due
      ? occurrence.lateByMinutes > 5
        ? "catch-up"
        : "scheduled"
      : "done",
  };
}

export { WEEKDAYS };
