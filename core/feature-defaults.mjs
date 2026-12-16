// On/off settings for the suggestion & improvement features, with defaults.
// Each entry has a label and an honest status note for the Settings UI.
export const IMPROVEMENT_DEFAULTS = Object.freeze({
  freshJobPushes: {
    on: true,
    label: "Fresh-job pushes",
    note: "Two pushes per day at 08:00 and 18:00 local.",
  },
  qualityCap: {
    on: true,
    label: "Quality cap",
    note: "Score threshold plus a daily apply cap (default 15).",
  },
  duplicateCompanyGuard: {
    on: true,
    label: "Duplicate-company guard",
    note: "Block a second application to a company for 30 days unless overridden.",
  },
  filterReasons: {
    on: true,
    label: "Filter reasons",
    note: "Every held or filtered job stores machine-readable reasons.",
  },
  payNormalization: {
    on: true,
    label: "Pay normalization",
    note: "Annual INR with stored FX rates, editable.",
  },
  ghostDetection: {
    on: true,
    label: "Ghost-job detection",
    note: "Flags stale, reposted, linkless or dead-board jobs.",
  },
  watchlist: {
    on: true,
    label: "Company watchlist",
    note: "Poll pinned companies every 6h and alert on matching roles.",
  },
  resultCache: {
    on: true,
    label: "Result cache",
    note: "Score and extraction cache invalidated on profile change.",
  },
  referralEngine: {
    on: true,
    label: "Referral & outreach drafts",
    note: "Drafts only. Nothing is sent automatically.",
  },
  quickCapture: {
    on: true,
    label: "Phone/browser quick capture",
    note: "Owner-only capture from Telegram, ntfy, email-to-self or the extension.",
  },
  campusLane: {
    on: true,
    label: "Campus placement lane",
    note: "Drives, eligibility checks and deadline reminders.",
  },
  interviewPrep: {
    on: true,
    label: "Interview prep packs",
    note: "Generated from JD and confirmed projects, with printable export.",
  },
  mockInterview: {
    on: true,
    label: "Mock interview mode",
    note: "Text-first rubric scoring with spaced re-asks.",
  },
  studyPlanner: {
    on: true,
    label: "Study planner",
    note: "Daily practice blocks that rebalance when dates move.",
  },
  offerTools: {
    on: true,
    label: "Offer tools",
    note: "Offer cards, comparator and negotiation drafts.",
  },
  portfolioChecker: {
    on: true,
    label: "Project health checker",
    note: "Uses public GitHub API (optional token) and demo link checks.",
  },
  weeklyReport: {
    on: true,
    label: "Weekly report",
    note: "Funnel and response rates from your stored data.",
  },
  thresholdTuner: {
    on: true,
    label: "Threshold tuner",
    note: "Suggests changes after 30 resolved applications. Never auto-applies.",
  },
  adapterHealth: {
    on: true,
    label: "Adapter health self-test",
    note: "Fixture check plus read-only probe; red adapters auto-disable.",
  },
  costControls: {
    on: true,
    label: "Model routing & cost budgets",
    note: "Per-task model map, key pool, estimated cost CSV.",
  },
});

export const IMPROVEMENT_SETTING_KEYS = Object.freeze({
  freshJobPushes: "freshPushEnabled",
  qualityCap: "qualityCapEnabled",
  duplicateCompanyGuard: "duplicateGuardEnabled",
  filterReasons: "filterReasonsEnabled",
  payNormalization: "payNormalizationEnabled",
  ghostDetection: "ghostDetectionEnabled",
  watchlist: "watchlistEnabled",
  resultCache: "resultCacheEnabled",
  referralEngine: "outreachEnabled",
  quickCapture: "quickCaptureEnabled",
  campusLane: "campusLaneEnabled",
  interviewPrep: "interviewPrepEnabled",
  mockInterview: "mockInterviewEnabled",
  studyPlanner: "studyPlannerEnabled",
  offerTools: "offerToolsEnabled",
  portfolioChecker: "portfolioCheckerEnabled",
  weeklyReport: "weeklyReportEnabled",
  thresholdTuner: "thresholdTunerEnabled",
  adapterHealth: "adapterHealthEnabled",
  costControls: "costControlsEnabled",
});

export function improvementSettings(settings = {}) {
  return Object.fromEntries(
    Object.entries(IMPROVEMENT_DEFAULTS).map(([key, meta]) => {
      const settingKey = IMPROVEMENT_SETTING_KEYS[key];
      const enabled = settings.features?.[key] ?? true;
      return [
        key,
        {
          ...meta,
          enabled: Boolean(enabled),
          on: Boolean(enabled),
          settingKey,
          status: enabled ? "on" : "off",
          implemented: true,
        },
      ];
    }),
  );
}

export function setImprovementToggle(data, key, enabled) {
  if (!IMPROVEMENT_DEFAULTS[key]) throw new Error(`Unknown feature: ${key}`);
  if (!data.settings) data.settings = {};
  if (!data.settings.features) data.settings.features = {};
  data.settings.features[key] = Boolean(enabled);
  data.settings[IMPROVEMENT_SETTING_KEYS[key]] = Boolean(enabled);
  return improvementSettings(data.settings)[key];
}

export function featureEnabled(settings = {}, key) {
  if (settings.features?.[key] === false) return false;
  if (settings[IMPROVEMENT_SETTING_KEYS[key]] === false) return false;
  return true;
}
