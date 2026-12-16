import { createHash } from "node:crypto";

export function buildCalendarEvent({
  application = {},
  message = {},
  classification = {},
  now = new Date(),
} = {}) {
  const company = application.company || classification.company || "Company";
  const role = application.jobTitle || application.role || "Role";
  const kind =
    classification.category === "assessment_oa" ? "Assessment" : "Interview";
  const when = classification.date || classification.dates?.[0] || null;
  const link =
    classification.links?.find((url) =>
      /meet|zoom|teams|calendly|form|test/i.test(url),
    ) ||
    classification.links?.[0] ||
    null;
  const durationMinutes = classification.durationMinutes || null;
  const startAt = when || null;
  const endAt =
    startAt && durationMinutes
      ? new Date(
          new Date(startAt).getTime() + durationMinutes * 60_000,
        ).toISOString()
      : null;
  const dedupeKey = String(
    message.threadId || message.messageId || `${company}|${role}|${kind}`,
  );
  return {
    id: `cal-${createHash("sha1").update(dedupeKey).digest("hex").slice(0, 16)}`,
    threadId: message.threadId || null,
    messageId: message.messageId || null,
    applicationId: application.id || null,
    title: `${kind}: ${role} · ${company}`,
    startAt,
    endAt,
    durationMinutes,
    timezoneNote: classification.timezone || null,
    location: link || "Online",
    link,
    prepNotes: `Prepare for ${kind.toLowerCase()} with ${company} for ${role}. Review the role description, your resume bullets, and questions to ask. Source email: "${String(message.subject || "").slice(0, 160)}"`,
    status: "pending_confirmation",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

/**
 * Insert or update a calendar event, de-duplicated by thread/message key.
 * A new time on the same thread updates the existing event (reschedule).
 */
export function upsertCalendarEvent({ data, event, now = new Date() }) {
  if (!Array.isArray(data.calendarEvents)) data.calendarEvents = [];
  const key = event.threadId || event.messageId || event.id;
  const index = data.calendarEvents.findIndex(
    (item) => (item.threadId || item.messageId || item.id) === key,
  );
  if (index >= 0) {
    const previous = data.calendarEvents[index];
    const changedTime =
      event.startAt && previous.startAt && event.startAt !== previous.startAt;
    const updated = {
      ...previous,
      ...event,
      id: previous.id,
      rescheduled: changedTime || previous.rescheduled || false,
      updatedAt: now.toISOString(),
    };
    data.calendarEvents[index] = updated;
    return { event: updated, action: changedTime ? "updated" : "deduped" };
  }
  data.calendarEvents.push(event);
  return { event, action: "created" };
}

function icsDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function icsEscape(value = "") {
  return String(value)
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function toIcs(event) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Northstar//Job Agent//EN",
    "BEGIN:VEVENT",
    `UID:${event.id}@northstar`,
    `DTSTAMP:${icsDate(event.createdAt || new Date().toISOString())}`,
  ];
  if (event.startAt) {
    lines.push(`DTSTART:${icsDate(event.startAt)}`);
    if (event.endAt) lines.push(`DTEND:${icsDate(event.endAt)}`);
  }
  lines.push(`SUMMARY:${icsEscape(event.title)}`);
  if (event.location) lines.push(`LOCATION:${icsEscape(event.location)}`);
  lines.push(
    `DESCRIPTION:${icsEscape([event.prepNotes, event.link].filter(Boolean).join("\n"))}`,
  );
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.join("\r\n");
}

export async function createGoogleCalendarEvent({
  event,
  accessToken,
  fetchImpl = fetch,
  calendarId = "primary",
}) {
  const body = {
    summary: event.title,
    description: [event.prepNotes, event.link].filter(Boolean).join("\n"),
    ...(event.startAt
      ? {
          start: { dateTime: new Date(event.startAt).toISOString() },
          end: {
            dateTime: new Date(
              event.endAt || new Date(event.startAt).getTime() + 3600_000,
            ).toISOString(),
          },
        }
      : {}),
    ...(event.link ? { location: event.link } : {}),
  };
  const response = await fetchImpl(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(`Calendar event failed (${response.status}).`);
  return { id: payload.id, htmlLink: payload.htmlLink || null };
}
