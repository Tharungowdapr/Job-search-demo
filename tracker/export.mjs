const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function cell(value) {
  let text = String(value ?? "");
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function filterApplications(applications = [], filters = {}) {
  const query = String(filters.search || "")
    .trim()
    .toLowerCase();
  return applications.filter((app) => {
    if (filters.status && app.state !== filters.status) return false;
    if (filters.source && app.adapter !== filters.source) return false;
    if (
      filters.company &&
      !String(app.company || "")
        .toLowerCase()
        .includes(String(filters.company).toLowerCase())
    )
      return false;
    if (filters.resumeId && app.resumeId !== filters.resumeId) return false;
    if (
      filters.minScore !== undefined &&
      Number(app.score || 0) < Number(filters.minScore)
    )
      return false;
    if (
      filters.since &&
      new Date(app.createdAt || 0).getTime() < new Date(filters.since).getTime()
    )
      return false;
    if (query) {
      const haystack =
        `${app.company || ""} ${app.jobTitle || app.title || ""} ${app.adapter || ""} ${app.notes || ""}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export function sortApplications(
  applications = [],
  sort = [{ field: "updatedAt", direction: "desc" }],
) {
  const spec = Array.isArray(sort) ? sort : [sort];
  return [...applications].sort((a, b) => {
    for (const item of spec) {
      const field = item.field || item.by;
      const direction = item.direction === "asc" ? 1 : -1;
      const left = a?.[field] ?? "";
      const right = b?.[field] ?? "";
      if (
        typeof left === "number" &&
        typeof right === "number" &&
        left !== right
      )
        return (left - right) * direction;
      if (String(left) !== String(right))
        return String(left).localeCompare(String(right)) * direction;
    }
    return 0;
  });
}

export const TRACKER_COLUMNS = Object.freeze([
  "id",
  "company",
  "title",
  "state",
  "adapter",
  "score",
  "resumeId",
  "attempts",
  "createdAt",
  "updatedAt",
  "submittedAt",
  "emailThreadId",
  "notes",
]);

export function trackerCsv(applications = []) {
  const rows = [TRACKER_COLUMNS.join(",")];
  for (const app of applications) {
    rows.push(
      TRACKER_COLUMNS.map((column) =>
        cell(app[column] === undefined ? "" : app[column]),
      ).join(","),
    );
  }
  return `\uFEFF${rows.join("\r\n")}\r\n`;
}

export function saveView(
  data,
  { name, filters = {}, sort = [] } = {},
  now = new Date(),
) {
  if (!name || !String(name).trim()) throw new Error("View name is required.");
  if (!Array.isArray(data.trackerView)) data.trackerView = [];
  const view = {
    id: `view-${Date.now().toString(36)}`,
    name: String(name).slice(0, 80),
    filters,
    sort,
    createdAt: now.toISOString(),
  };
  data.trackerView = [
    ...data.trackerView.filter((item) => item.name !== view.name),
    view,
  ].slice(-30);
  return view;
}

export function timelineForApplication(data, applicationId) {
  const events = [];
  for (const event of data.auditLog || []) {
    if (event.entityId === applicationId)
      events.push({ at: event.at, kind: event.action, details: event.details });
  }
  for (const message of data.mailMessages || []) {
    if (message.applicationId === applicationId)
      events.push({
        at: message.processedAt,
        kind: `mail:${message.category}`,
        details: { subject: message.subject },
      });
  }
  const app = (data.applications || []).find(
    (item) => item.id === applicationId,
  );
  if (app)
    events.push({
      at: app.createdAt,
      kind: "application_created",
      details: { state: app.state },
    });
  return events.sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0));
}
