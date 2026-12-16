export const REMINDER_WINDOW_DAYS = 3;

export function normalizeCampusDrive(drive = {}) {
  const company = String(drive.company || "").trim();
  if (!company) throw new Error("Campus drive needs a company name.");
  const eligibility = drive.eligibility || {};
  return {
    id:
      drive.id ||
      `campus-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    company,
    role: drive.role || "Campus placement",
    date: drive.date || null,
    registrationDeadline: drive.registrationDeadline || null,
    link: drive.link || "",
    source: drive.source || "manual",
    cgpa: eligibility.cgpa ?? drive.cgpa ?? null,
    branches: eligibility.branches || drive.branches || [],
    backlogsAllowed: eligibility.backlogs ?? drive.backlogsAllowed ?? 0,
    rounds: drive.rounds || [],
    notes: drive.notes || "",
    createdAt: drive.createdAt || new Date().toISOString(),
  };
}

export function addCampusDrive(data, drive) {
  const record = normalizeCampusDrive(drive);
  if (!Array.isArray(data.campusDrives)) data.campusDrives = [];
  data.campusDrives.push(record);
  return record;
}

/**
 * Check owner eligibility from the confirmed profile (CGPA, branch, backlogs).
 */
export function checkEligibility(profile = {}, drive = {}) {
  const reasons = [];
  const cgpa =
    profile.cgpa ?? profile.education?.[0]?.cgpa ?? profile.education?.[0]?.gpa;
  const branch =
    profile.branch ||
    profile.education?.[0]?.branch ||
    profile.education?.[0]?.department;
  const backlogs = profile.backlogs ?? profile.activeBacklogs ?? 0;
  if (drive.cgpa != null) {
    if (cgpa == null)
      reasons.push({
        code: "cgpa_unknown",
        detail: `Drive needs CGPA ${drive.cgpa}; add your CGPA to profile.`,
      });
    else if (Number(cgpa) < Number(drive.cgpa))
      reasons.push({
        code: "cgpa",
        detail: `CGPA ${cgpa} is below required ${drive.cgpa}`,
      });
  }
  if (drive.branches?.length) {
    if (!branch)
      reasons.push({
        code: "branch_unknown",
        detail: `Drive needs branch ${drive.branches.join(", ")}; add your branch to profile.`,
      });
    else if (
      !drive.branches
        .map((b) => String(b).toLowerCase())
        .includes(String(branch).toLowerCase())
    )
      reasons.push({
        code: "branch",
        detail: `Branch ${branch} is not in ${drive.branches.join(", ")}`,
      });
  }
  if (
    drive.backlogsAllowed != null &&
    Number(backlogs) > Number(drive.backlogsAllowed)
  )
    reasons.push({
      code: "backlogs",
      detail: `Drive allows ${drive.backlogsAllowed} backlogs; profile has ${backlogs}`,
    });
  return { eligible: reasons.length === 0, reasons };
}

export function daysUntil(value, now = new Date()) {
  if (!value) return null;
  const diff = new Date(value).getTime() - now.getTime();
  if (!Number.isFinite(diff)) return null;
  return Math.ceil(diff / 86_400_000);
}

/** Reminder push for registration deadlines within 3 days. */
export function deadlineReminders(drives = [], now = new Date()) {
  const reminders = [];
  for (const drive of drives) {
    const days = daysUntil(drive.registrationDeadline, now);
    if (days == null || days < 0 || days > REMINDER_WINDOW_DAYS) continue;
    reminders.push({
      kind: "campus_deadline",
      driveId: drive.id,
      company: drive.company,
      deadline: drive.registrationDeadline,
      daysLeft: days,
      message:
        days === 0
          ? `${drive.company} campus registration closes today`
          : `${drive.company} campus registration closes in ${days} day${days === 1 ? "" : "s"}`,
    });
  }
  return reminders.sort((a, b) => a.daysLeft - b.daysLeft);
}

/**
 * Registration, test and interview dates as calendar events.
 */
export function campusCalendarEvents(drives = []) {
  const events = [];
  const push = (drive, date, round) => {
    if (!date) return;
    events.push({
      kind: "campus",
      driveId: drive.id,
      company: drive.company,
      round: round || "drive",
      title: `${drive.company} campus ${round || "drive"}${drive.role ? ` – ${drive.role}` : ""}`,
      date,
      url: drive.link || "",
    });
  };
  for (const drive of drives) {
    push(drive, drive.registrationDeadline, "registration deadline");
    push(drive, drive.date, "placement drive");
    for (const round of drive.rounds || [])
      push(drive, round.date, round.name || "round");
  }
  return events;
}

export function campusOverview({
  data = {},
  profile = {},
  now = new Date(),
} = {}) {
  const drives = (data.campusDrives || []).map((drive) => ({
    ...drive,
    eligibility: checkEligibility(
      profile || data.structuredProfile || {},
      drive,
    ),
    deadlineInDays: daysUntil(drive.registrationDeadline, now),
  }));
  return {
    drives,
    reminders: deadlineReminders(drives, now),
    calendarEvents: campusCalendarEvents(drives),
  };
}
