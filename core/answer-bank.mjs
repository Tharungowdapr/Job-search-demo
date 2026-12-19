import { createHash, randomUUID } from "node:crypto";
import { createSemanticIndex } from "./semantic.mjs";

const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "is",
  "are",
  "do",
  "does",
  "did",
  "you",
  "your",
  "have",
  "has",
  "had",
  "to",
  "of",
  "in",
  "on",
  "for",
  "and",
  "or",
  "please",
  "what",
  "enter",
  "provide",
  "if",
  "any",
  "this",
  "that",
  "with",
  "as",
  "by",
  "be",
  "will",
  "we",
  "i",
  "it",
]);

export function normalizeText(value = "") {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function questionTokens(value = "") {
  return [
    ...new Set(
      normalizeText(value)
        .split(" ")
        .filter((token) => token.length > 1 && !STOPWORDS.has(token)),
    ),
  ];
}

export function questionFingerprint(question) {
  return createHash("sha256")
    .update(normalizeText(question))
    .digest("hex")
    .slice(0, 32);
}

export function similarity(a, b) {
  const left = new Set(questionTokens(a));
  const right = new Set(questionTokens(b));
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  return shared / (left.size + right.size - shared);
}

export function addAnswer(
  data,
  {
    question,
    answer,
    scope = "global",
    company = null,
    ats = null,
    source = "owner",
    confirmed = true,
    now = new Date(),
  },
) {
  const cleanQuestion = String(question || "")
    .trim()
    .slice(0, 500);
  const cleanAnswer = String(answer || "")
    .trim()
    .slice(0, 4000);
  if (!cleanQuestion || !cleanAnswer)
    throw new Error("Both question and answer are required.");
  if (!["global", "company", "ats"].includes(scope))
    throw new Error("scope must be global, company, or ats.");
  if (!Array.isArray(data.answerBank)) data.answerBank = [];
  const fingerprint = questionFingerprint(cleanQuestion);
  const existingIndex = data.answerBank.findIndex(
    (entry) =>
      entry.fingerprint === fingerprint &&
      entry.scope === scope &&
      (entry.company || null) === (company || null) &&
      (entry.ats || null) === (ats || null),
  );
  const entry = {
    id: existingIndex >= 0 ? data.answerBank[existingIndex].id : randomUUID(),
    fingerprint,
    label: cleanQuestion,
    normalizedLabel: normalizeText(cleanQuestion),
    answer: cleanAnswer,
    scope,
    company: company || null,
    ats: ats || null,
    source,
    confirmedAt: confirmed ? now.toISOString() : null,
    createdAt:
      existingIndex >= 0
        ? data.answerBank[existingIndex].createdAt
        : now.toISOString(),
    updatedAt: now.toISOString(),
  };
  if (existingIndex >= 0) data.answerBank[existingIndex] = entry;
  else data.answerBank.push(entry);
  return entry;
}

export function findAnswer(
  answers = [],
  question,
  { company = null, ats = null, threshold = 0.35 } = {},
) {
  const normalized = normalizeText(question);
  const fingerprint = questionFingerprint(question);
  const scoped = answers.filter((entry) => {
    if (!entry || entry.confirmedAt === null) return false;
    if (entry.scope === "global") return true;
    if (entry.scope === "company")
      return company && normalizeText(entry.company) === normalizeText(company);
    if (entry.scope === "ats")
      return ats && normalizeText(entry.ats) === normalizeText(ats);
    return false;
  });
  const exact = scoped.find(
    (entry) =>
      entry.fingerprint === fingerprint || entry.normalizedLabel === normalized,
  );
  if (exact)
    return {
      found: true,
      match: "exact",
      needsConfirm: false,
      score: 1,
      entry: exact,
      answer: exact.answer,
    };
  // Map common application-question phrasings to shared concept tags so
  // paraphrases match even when their surface words differ.
  function conceptTags(value) {
    const text = normalizeText(value);
    const tags = [];
    if (/notice period|how soon|start date|availability|\bjoin\b/.test(text))
      tags.push("conceptstartdate");
    if (/work authori|right to work|legally authorized|authorized to work/.test(text))
      tags.push("conceptworkauth");
    if (/salary|ctc|compensation|\bpay\b/.test(text)) tags.push("conceptsalary");
    if (/sponsorship|visa/.test(text)) tags.push("conceptsponsorship");
    if (/relocat/.test(text)) tags.push("conceptrelocation");
    if (/full name|legal name/.test(text)) tags.push("conceptfullname");
    if (/\bemail\b/.test(text)) tags.push("conceptemail");
    if (/phone|mobile/.test(text)) tags.push("conceptphone");
    if (/linkedin/.test(text)) tags.push("conceptlinkedin");
    if (/github/.test(text)) tags.push("conceptgithub");
    if (/degree|education|pursuing/.test(text)) tags.push("conceptdegree");
    if (/experience|\byears\b/.test(text)) tags.push("conceptexperience");
    return tags.join(" ");
  }
  function enriched(value) {
    const base = String(value || "");
    const tags = conceptTags(base);
    return tags ? `${base} ${tags}` : base;
  }
  // Tune the TF-IDF weights with the corpus of saved questions so common
  // question words carry less weight and distinctive words carry more.
  const corpus = scoped
    .map((entry) => enriched(entry.label || entry.question || ""))
    .filter(Boolean);
  corpus.push(enriched(question));
  const index = createSemanticIndex();
  if (corpus.length) index.setCorpus(corpus);
  const questionConcepts = new Set(conceptTags(question).split(/\s+/).filter(Boolean));
  let best = null;
  let bestScore = 0;
  for (const entry of scoped) {
    const entryConcepts = new Set(
      conceptTags(entry.label || entry.question || "").split(/\s+/).filter(Boolean),
    );
    const sharedConcept = [...questionConcepts].some((tag) =>
      entryConcepts.has(tag),
    );
    let score = index.cosine(
      enriched(question),
      enriched(entry.label || entry.question || ""),
    );
    if (sharedConcept) score = Math.max(score, 0.9);
    if (score > bestScore) {
      best = entry;
      bestScore = score;
    }
  }
  if (best && bestScore >= threshold)
    return {
      found: true,
      match: "fuzzy",
      needsConfirm: true,
      score: Math.round(bestScore * 100) / 100,
      entry: best,
      answer: best.answer,
    };
  return {
    found: false,
    match: null,
    needsConfirm: false,
    score: bestScore,
    entry: null,
    answer: null,
  };
}

/** Best-effort suggested answer from the Answer Bank or confirmed profile facts. */
export function suggestAnswer(question, data = {}, context = {}) {
  const bank = findAnswer(data.answerBank || [], question, context);
  if (bank.found)
    return {
      answer: bank.answer,
      source: `answer-bank:${bank.match}`,
      needsConfirm: bank.needsConfirm,
    };
  const text = normalizeText(question);
  const profile = data.profile || {};
  const structured = data.structuredProfile || {};
  const country = String(
    profile.country || structured.identity?.country || "",
  ).trim();
  const euCountry = /\b(austria|belgium|bulgaria|croatia|cyprus|czech|denmark|estonia|finland|france|germany|greece|hungary|ireland|italy|latvia|lithuania|luxembourg|malta|netherlands|poland|portugal|romania|slovakia|slovenia|spain|sweden)\b/i.test(
    country,
  );
  const gradYear =
    profile.grad || structured.education?.[0]?.graduationYear || "";
  const relocation =
    profile.relocation === true ||
    structured.preferences?.relocation === true;
  const rules = [
    [
      /\bnotice period\b|how soon|start date/,
      profile.noticePeriod || structured.preferences?.noticePeriod,
      "profile.noticePeriod",
    ],
    [
      /\bwork authori[sz]ation|legally authorized|right to work/,
      profile.workAuthorization || profile.authorized,
      "profile.workAuthorization",
    ],
    [/\bsponsorship\b/, profile.sponsorship, "profile.sponsorship"],
    [
      /\bexpected (ctc|salary|compensation)|salary expectation/,
      profile.expectedCtc || profile.expectedSalary,
      "profile.expectedCtc",
    ],
    [
      /\brelocat/,
      profile.relocation || structured.preferences?.relocation,
      "profile.relocation",
    ],
    [/\bemail\b/, profile.email || structured.identity?.email, "profile.email"],
    [
      /\bphone|mobile\b/,
      profile.phone || structured.identity?.phone,
      "profile.phone",
    ],
    [
      /\bfull name\b|legal name/,
      profile.fullname || structured.identity?.fullName,
      "profile.fullname",
    ],
    [
      /\blinkedin\b/,
      profile.linkedin || structured.links?.linkedin,
      "profile.linkedin",
    ],
    [
      /\bgithub\b/,
      profile.github || structured.links?.github,
      "profile.github",
    ],
    [
      /permission to work in (portugal|the european union|the eu)|european union citizen/,
      euCountry ? "Yes" : "No",
      "profile.country",
    ],
    [
      /currently located in the european union|located in the eu\b/,
      euCountry ? "Yes" : "No",
      "profile.country",
    ],
    [/require (immigration )?sponsorship|sponsorship to work/, profile.sponsorship, "profile.sponsorship"],
    [
      /currently enrolled in a university|return to the program upon completion/,
      gradYear ? "Yes" : null,
      "profile.grad",
    ],
    [
      /expect to graduate|complete your program/,
      gradYear,
      "profile.grad",
    ],
    [
      /degree are you currently pursuing|degree.*pursuing/,
      profile.degree || structured.education?.[0]?.degree,
      "profile.degree",
    ],
    [
      /available to start|full-time offer/,
      profile.availableFrom ||
        (gradYear ? `After completing my degree in ${gradYear}` : "Immediately"),
      "profile.grad",
    ],
    [/work in our .* office .* days a week|lisbon office/, relocation ? "Yes" : "No", "profile.relocation"],
    [/area of interest in software engineering/, profile.roles || (structured.preferences?.roleFamilies || []).join(", "), "profile.roles"],
  ];
  for (const [pattern, value, source] of rules) {
    if (
      pattern.test(text) &&
      value !== undefined &&
      value !== null &&
      value !== ""
    )
      return { answer: String(value), source, needsConfirm: false };
  }
  return { answer: null, source: null, needsConfirm: false };
}

export async function storeAnswer(
  data,
  { question, answer, context = {}, source = "owner", now },
) {
  return addAnswer(data, {
    question,
    answer,
    scope: context.scope || "global",
    company: context.company || null,
    ats: context.ats || null,
    source,
    confirmed: true,
    now: now || new Date(),
  });
}
