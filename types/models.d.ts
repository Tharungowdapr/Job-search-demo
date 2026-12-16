// Shared JSDoc/TypeScript declarations for Northstar's no-build runtime.
// Checked with `npm run typecheck` (tsc --noEmit). Runtime stays plain ESM.

export interface Job {
  id: string;
  title: string;
  company: string;
  url?: string;
  description?: string;
  compensation?: string;
  location?: string;
  source?: string;
  lane?:
    "internship" | "new-grad" | "startup" | "campus" | "freelance" | "standard";
  score?: number;
  postedAt?: string;
  firstSeenAt?: string;
  posted_at?: string;
  status?: string;
  eligibilityReview?: {
    gates?: Record<string, { status: string; reason?: string }>;
  };
}

export interface FilterReason {
  code:
    | "visa"
    | "experience"
    | "pay_floor"
    | "pay_unknown"
    | "location"
    | "batch_year"
    | "blacklist"
    | "stale"
    | "ghost"
    | "low_score"
    | "duplicate_company"
    | "daily_cap";
  gate?: string | null;
  detail: string;
}

export interface Contact {
  id: string;
  name: string;
  role?: string;
  company?: string;
  link?: string;
  howConnected?: string;
  category?: string;
  status: "new" | "drafted" | "sent" | "replied" | "referred" | "declined";
  channel?: string;
  jobId?: string | null;
  lane?: string;
  template?: string;
  addedAt: string;
  lastContactedAt?: string | null;
  reminders?: Array<{ days: number; dueAt: string; done: boolean }>;
}

export interface OutreachDraft {
  kind: "referral" | "recruiter" | "founder" | "thank_you" | "follow_up";
  variant: "A" | "B";
  subject: string;
  body: string;
  words: number;
  maxWords: number;
  projects: string[];
  confirmation: { ok: boolean; issues: string[] };
  autoSend: false;
  status: "draft";
}

export interface OfferCard {
  id: string;
  company: string;
  role?: string;
  ctcAnnualInr: number | null;
  baseAnnualInr: number | null;
  bonusAnnualInr: number | null;
  joiningDate: string | null;
  deadline: string | null;
  benefits: string[];
  growth?: number;
  locationScore?: number;
  risk?: number;
  createdAt: string;
  source?: string;
}

export interface PrepPack {
  company: string;
  role: string;
  generatedAt: string;
  topics: string[];
  rounds: Record<string, string[]>;
  questionsToAsk: string[];
  starStories: Array<{
    title: string;
    situation: string;
    task: string;
    action: string;
    result: string;
    sourceProject: string;
  }>;
  publicPages: Array<{ url: string; excerpt: string }>;
  cheatSheet: string;
}

export interface ProjectHealth {
  project: string;
  repo: string | null;
  demoUrl: string | null;
  demoStatus: number | null;
  demoDown: boolean;
  checks: Record<string, boolean>;
  missing: string[];
  score: number;
  fixList: string[];
  readmeDiff: {
    file: string;
    approved: boolean;
    autoPush: false;
    diff: string;
  } | null;
  checkedAt: string;
}

export interface AdapterHealth {
  adapter: string;
  status: "green" | "amber" | "red";
  checks: Array<{ name: string; ok: boolean; detail: string }>;
  reasons: string[];
  disabled: boolean;
  checkedAt: string;
}

export interface DoctorCheck {
  name: string;
  status: "ok" | "warn" | "fail";
  detail: string;
}

export interface DoctorReport {
  ok: boolean;
  checks: DoctorCheck[];
  generatedAt: string;
}
