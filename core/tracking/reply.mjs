// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
import { randomUUID } from "node:crypto";

export const REPLY_CATEGORIES = Object.freeze([
  "received",
  "assessment",
  "interview",
  "rejection",
  "offer",
  "recruiter_outreach",
  "other",
]);

const RULES = [
  {
    category: "offer",
    patterns: [
      /\boffer letter\b/i,
      /\bpleased to offer\b/i,
      /\bjob offer\b/i,
      /\boffer of employment\b/i,
      /\bcompensation package\b/i,
    ],
  },
  {
    category: "assessment",
    patterns: [
      /\b(coding|online|technical|aptitude|hackerrank|codility|take[- ]home)\s+(test|assessment|challenge|assignment)\b/i,
      /\bassessment\b/i,
      /\bcomplete the (test|challenge)\b/i,
    ],
  },
  {
    category: "interview",
    patterns: [
      /\binterview\b/i,
      /\bschedule (a|an|your) (call|chat|interview)\b/i,
      /\btechnical round\b/i,
      /\bphone screen\b/i,
      /\bavailable for a call\b/i,
    ],
  },
  {
    category: "rejection",
    patterns: [
      /\bnot (moving|proceeding) forward\b/i,
      /\bdecided to (move|proceed) with other\b/i,
      /\bunfortunately\b/i,
      /\bregret to inform\b/i,
      /\bnot selected\b/i,
      /\bposition has been filled\b/i,
      /\bno longer under consideration\b/i,
    ],
  },
  {
    category: "recruiter_outreach",
    patterns: [
      /\b(reaching out|sourcing|talent acquisition|recruiter)\b/i,
      /\bexciting (opportunity|role)\b/i,
      /\bwould you be interested\b/i,
      /\bopen to (new|a new) (role|opportunity)\b/i,
      /\bquick chat about (a|an) (role|opportunity)\b/i,
    ],
  },
  {
    category: "received",
    patterns: [
      /\bthank you for (applying|your application)\b/i,
      /\bwe (have )?received your application\b/i,
      /\bapplication (was )?submitted\b/i,
      /\bapplication received\b/i,
      /\bthanks for applying\b/i,
    ],
  },
];

/** Rules-first reply classification; optional local LLM fallback. */
export function classifyReply({ subject = "", from = "", body = "" } = {}) {
  const text = `${subject}\n${from}\n${body}`;
  for (const rule of RULES) {
    if (rule.patterns.some((pattern) => pattern.test(text))) {
      return { category: rule.category, confidence: 0.9, method: "rules" };
    }
  }
  return { category: "other", confidence: 0.4, method: "rules" };
}

export async function classifyReplyWithFallback(
  email = {},
  { modelCall = null } = {},
) {
  const rules = classifyReply(email);
  if (rules.category !== "other" || typeof modelCall !== "function")
    return rules;
  try {
    const raw = await modelCall({
      task: "classify_reply",
      temperature: 0,
      responseFormat: "json",
      prompt: `Classify this email into one of ${REPLY_CATEGORIES.join(", ")}. Return strict JSON {"category":"...","confidence":0-1}.\nSubject: ${email.subject || ""}\nFrom: ${email.from || ""}\nBody: ${String(email.body || "").slice(0, 1500)}`,
    });
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (parsed && REPLY_CATEGORIES.includes(parsed.category))
      return {
        category: parsed.category,
        confidence: Number(parsed.confidence) || 0.6,
        method: "local_llm",
      };
  } catch {
    // fall through to rules result
  }
  return rules;
}

/** Match a reply to an application by thread, company or role; ambiguous stays unmatched. */
export function matchReplyToApplication(email = {}, applications = []) {
  const text =
    `${email.subject || ""}\n${email.from || ""}\n${email.body || ""}`.toLowerCase();
  if (email.threadId) {
    const byThread = applications.filter(
      (app) => app.threadId && app.threadId === email.threadId,
    );
    if (byThread.length === 1)
      return {
        application: byThread[0],
        matchedBy: "thread",
        ambiguous: false,
      };
    if (byThread.length > 1)
      return { application: null, matchedBy: "thread", ambiguous: true };
  }
  const matches = applications.filter((app) => {
    const company = String(app.company || "").toLowerCase();
    const role = String(app.role || app.title || "").toLowerCase();
    const companyHit = company.length >= 3 && text.includes(company);
    const roleHit = role.length >= 4 && text.includes(role);
    return companyHit || roleHit;
  });
  if (matches.length === 1)
    return {
      application: matches[0],
      matchedBy: "company_or_role",
      ambiguous: false,
    };
  if (matches.length > 1)
    return { application: null, matchedBy: "company_or_role", ambiguous: true };
  return { application: null, matchedBy: "none", ambiguous: false };
}

/**
 * Process a batch of reply emails into approval proposals. Never auto-marks
 * hired/declined; proposals need owner approval unless high-confidence
 * auto-apply is enabled (and even then only non-terminal states).
 */
export async function processReplyBatch({
  emails = [],
  applications = [],
  data = {},
  modelCall = null,
  autoApplyHighConfidence = false,
  now = new Date(),
} = {}) {
  const proposals = [];
  const unmatched = [];
  for (const email of emails) {
    const classification = await classifyReplyWithFallback(email, {
      modelCall,
    });
    const match = matchReplyToApplication(email, applications);
    if (!match.application) {
      unmatched.push({
        emailId: email.id,
        classification,
        reason: match.ambiguous ? "ambiguous" : "no_match",
      });
      continue;
    }
    const nextState = {
      received: "received",
      assessment: "assessment",
      interview: "interview",
      rejection: "rejected",
      offer: "offer",
      recruiter_outreach: "recruiter_outreach",
      other: null,
    }[classification.category];
    const proposal = {
      id: randomUUID(),
      type: "reply_classification",
      emailId: email.id,
      subject: email.subject || "",
      from: email.from || "",
      snippet: String(email.body || "").slice(0, 240),
      applicationId: match.application.id,
      company: match.application.company || "",
      category: classification.category,
      confidence: classification.confidence,
      method: classification.method,
      proposedState: nextState,
      status: "pending_approval",
      createdAt: now.toISOString(),
    };
    const autoApply =
      autoApplyHighConfidence &&
      classification.confidence >= 0.85 &&
      classification.method === "rules" &&
      !["offer", "rejection"].includes(classification.category);
    if (autoApply) {
      proposal.status = "auto_applied";
      proposal.approvedAt = now.toISOString();
      proposal.approvedBy = "auto_high_confidence_setting";
      match.application.state = nextState;
    }
    proposals.push(proposal);
  }
  data.replyProposals = [...(data.replyProposals || []), ...proposals];
  data.unmatchedReplies = [...(data.unmatchedReplies || []), ...unmatched];
  return { proposals, unmatched, total: emails.length };
}

export function approveReplyProposal({
  data = {},
  proposalId,
  approve = true,
  now = new Date(),
} = {}) {
  const proposal = (data.replyProposals || []).find(
    (item) => item.id === proposalId,
  );
  if (!proposal) return { ok: false, error: "Proposal not found." };
  if (proposal.status !== "pending_approval")
    return { ok: false, error: "Proposal already resolved." };
  proposal.status = approve ? "approved" : "rejected";
  proposal.approvedAt = now.toISOString();
  if (approve && proposal.proposedState) {
    const app = (data.applications || []).find(
      (item) => item.id === proposal.applicationId,
    );
    if (app) {
      app.state = proposal.proposedState;
      app.updatedAt = now.toISOString();
    }
  }
  return { ok: true, proposal };
}

