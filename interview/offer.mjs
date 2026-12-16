import { parsePay } from "../core/pay.mjs";

export const DEFAULT_OFFER_WEIGHTS = Object.freeze({
  pay: 40,
  growth: 25,
  location: 15,
  risk: 20,
});

export function offerDeadlineReminders(
  offers = [],
  now = new Date(),
  windowDays = 3,
) {
  const reminders = [];
  for (const offer of offers) {
    if (!offer.deadline) continue;
    const days = Math.ceil(
      (new Date(offer.deadline).getTime() - now.getTime()) / 86_400_000,
    );
    if (days < 0 || days > windowDays) continue;
    reminders.push({
      offerId: offer.id,
      company: offer.company,
      deadline: offer.deadline,
      daysLeft: days,
      message:
        days === 0
          ? `Offer deadline for ${offer.company} is today`
          : `Offer deadline for ${offer.company} is in ${days} day${days === 1 ? "" : "s"}`,
    });
  }
  return reminders;
}

function parseAmount(label, text, fxRates) {
  const match = new RegExp(`${label}[^\\n.;]{0,40}`, "i").exec(text);
  if (!match) return null;
  const parsed = parsePay(match[0], fxRates);
  return parsed ? parsed.annualInr : null;
}

/**
 * Parse an offer email into an offer card: CTC breakdown, joining date,
 * deadline and benefits. Missing fields stay null (never invented).
 */
export function parseOfferEmail({
  company = "",
  subject = "",
  body = "",
  now = new Date(),
  fxRates,
} = {}) {
  const text = `${subject}\n${body}`;
  const detectedCompany =
    company ||
    text.match(
      /\b(?:at|from|with)[ \t]+([A-Z][A-Za-z0-9&.'-]+(?:[ \t]+[A-Z][A-Za-z0-9&.'-]+)?)/,
    )?.[1] ||
    "";
  const joiningDate =
    text.match(
      /\b(?:joining|start(?:ing)?)\s*(?:date)?\s*[:\-]?\s*([A-Z][a-z]+\s+\d{1,2},?\s+20\d{2}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Z][a-z]+\s+20\d{2})/i,
    )?.[1] || null;
  const deadline =
    text.match(
      /\b(?:deadline|respond|accept(?:ance)? by|valid (?:until|till))\s*[:\-]?\s*([A-Z][a-z]+\s+\d{1,2},?\s+20\d{2}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Z][a-z]+\s+20\d{2})/i,
    )?.[1] || null;
  const ctc = parseAmount(
    "(?:ctc|total comp(?:ensation)?|package)",
    text,
    fxRates,
  );
  const base = parseAmount("(?:base|fixed)", text, fxRates);
  const bonus = parseAmount("(?:bonus|variable|joining bonus)", text, fxRates);
  const benefits = [];
  for (const word of [
    "health insurance",
    "stock options",
    "esops",
    "relocation",
    "learning budget",
    "remote",
    "provident fund",
    "gratuity",
  ]) {
    if (text.toLowerCase().includes(word)) benefits.push(word);
  }
  const annualInr = ctc || (base ? base + (bonus || 0) : null);
  const toIso = (value) => {
    if (!value) return null;
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
  };
  return {
    id: `offer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    company: detectedCompany.trim(),
    role:
      text.match(
        /\b(?:for|as)\s+(?:the\s+)?([A-Z][A-Za-z /-]{2,50}?)\s+(?:role|position)/,
      )?.[1] || "",
    ctcAnnualInr: ctc || annualInr,
    baseAnnualInr: base,
    bonusAnnualInr: bonus,
    joiningDate: toIso(joiningDate),
    deadline: toIso(deadline),
    benefits,
    growth: 3,
    locationScore: 3,
    risk: 3,
    createdAt: now.toISOString(),
    source: "offer-email",
  };
}

export function normalizeOfferScore(offer, weights = DEFAULT_OFFER_WEIGHTS) {
  const pay = Math.min(5, Math.max(0, (offer.ctcAnnualInr || 0) / 2_000_000)); // 10L=0.5 ... 1Cr=5
  const growth = Math.min(5, Math.max(0, Number(offer.growth ?? 3)));
  const locationScore = Math.min(
    5,
    Math.max(0, Number(offer.locationScore ?? 3)),
  );
  const risk = Math.min(5, Math.max(0, Number(offer.risk ?? 3))); // higher = safer
  const totalWeight =
    weights.pay + weights.growth + weights.location + weights.risk || 1;
  const weighted =
    (pay * weights.pay +
      growth * weights.growth +
      locationScore * weights.location +
      risk * weights.risk) /
    totalWeight;
  return {
    offerId: offer.id,
    company: offer.company,
    annualInr: offer.ctcAnnualInr || 0,
    normalized: { pay, growth, location: locationScore, risk },
    weightedScore: Math.round(weighted * 20), // 0-100
  };
}

/** Side-by-side comparator with owner-weighted criteria. */
export function compareOffers(offers = [], weights = DEFAULT_OFFER_WEIGHTS) {
  const ranked = offers
    .map((offer) => normalizeOfferScore(offer, weights))
    .sort(
      (a, b) => b.weightedScore - a.weightedScore || b.annualInr - a.annualInr,
    );
  return {
    weights,
    ranked,
    winner: ranked[0] || null,
    note: "Scores use owner weights and stored facts only. Check the assumptions yourself.",
  };
}

/**
 * Negotiation draft grounded only in confirmed facts and competing offers.
 */
export function negotiationDraft({
  offer = {},
  otherOffers = [],
  profile = {},
  projects = [],
} = {}) {
  const higher = otherOffers
    .filter((item) => (item.ctcAnnualInr || 0) > (offer.ctcAnnualInr || 0))
    .sort((a, b) => b.ctcAnnualInr - a.ctcAnnualInr)[0];
  const candidate = profile.fullName || profile.name || "Candidate";
  const project = projects[0]?.name || "";
  const lines = [
    `Hello ${offer.company || "team"} team,`,
    "",
    `Thank you for the offer for the ${offer.role || "role"} position. I am excited about the team.`,
  ];
  if (project)
    lines.push(`My work on ${project} aligns closely with the role.`);
  if (higher)
    lines.push(
      `I have another offer with a higher package (${Math.round(higher.ctcAnnualInr / 100_000)} LPA). Could we revisit the fixed component and joining bonus?`,
    );
  else
    lines.push(
      "Based on the scope of the role, could we revisit the fixed component or joining bonus?",
    );
  if (offer.deadline)
    lines.push(
      `I am happy to confirm by ${String(offer.deadline).slice(0, 10)}.`,
    );
  lines.push("", `Best regards,`, candidate);
  const body = lines.join("\n");
  const confirmedSkills = new Set(
    (profile.skills || []).map((s) => String(s).toLowerCase()),
  );
  const issues = [];
  if (!offer.company) issues.push("Offer company is missing.");
  if (
    project &&
    !(projects || []).some((item) => (item.name || item.title) === project)
  )
    issues.push("Project is not in the confirmed profile.");
  if (otherOffers.some((item) => !item.ctcAnnualInr))
    issues.push("A competing offer has no pay value.");
  void confirmedSkills;
  return {
    subject: `Offer discussion – ${offer.company || "role"}`,
    body,
    autoSend: false,
    issues,
  };
}
