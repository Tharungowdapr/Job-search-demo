import { extractResumeText } from "./resume-extract.mjs";
import {
  extractStructuredWithLlm,
  mergeExtraction,
  detectMissingFacts,
} from "./resume-extract.mjs";
import { extractFactsFromText } from "./resume-parser.mjs";
import { extractStructuredDraft } from "./resume-sections.mjs";
import { validateStructuredProfile } from "./profile.mjs";
import { RESUME_LIMITS } from "./resume-store.mjs";

/** Plain-language resume errors. Never expose raw parser internals to the user. */
export class ResumeIntakeError extends Error {
  constructor(message, { code = "resume_unreadable", status = 422 } = {}) {
    super(message);
    this.name = "ResumeIntakeError";
    this.code = code;
    this.status = status;
    this.canPaste = true;
  }
}

const MESSAGES = {
  file_too_large:
    "This file is larger than 10 MB. Upload a smaller PDF or DOCX, or paste your resume text below.",
  pdf_password:
    "This PDF is locked. Unlock it first (remove the password) and upload it again, or paste your resume text below.",
  pdf_corrupt:
    "This PDF could not be opened. It may be damaged or is not a real PDF. Save a fresh copy, or paste your resume text below.",
  no_text:
    "No readable text was found in this file. If it is a scanned image, paste your resume text below.",
  unsupported_type:
    "Upload a PDF or DOCX file, or paste your resume text below.",
  resume_unreadable:
    "Northstar could not read this resume. Paste your resume text below instead.",
};

function friendlyError(code, status = 422) {
  return new ResumeIntakeError(MESSAGES[code] || MESSAGES.resume_unreadable, {
    code,
    status,
  });
}

/** Map parser exceptions to a plain-language, paste-friendly error. */
export function mapResumeError(error) {
  if (error instanceof ResumeIntakeError) return error;
  const name = String(error?.name || "");
  const raw = `${name} ${error?.code || ""} ${error?.message || ""}`;
  if (/password/i.test(raw) || name === "PasswordException")
    return friendlyError("pdf_password");
  if (/InvalidPDF|FormatError|InvalidPDFException|bad XRef|corrupt/i.test(raw))
    return friendlyError("pdf_corrupt");
  if (/too large|exceeds the .*MB|maxBytes/i.test(raw))
    return friendlyError("file_too_large", 413);
  if (/Unsupported resume file type/i.test(raw))
    return friendlyError("unsupported_type");
  return friendlyError("resume_unreadable");
}

/**
 * Extract readable text from an uploaded resume file, with OCR fallback for
 * scanned PDFs and image files. Throws plain-language ResumeIntakeError.
 */
export async function readResumeText({
  bytes,
  mediaType = "",
  filename = "",
  ocr,
} = {}) {
  if (!bytes || !bytes.length)
    throw new ResumeIntakeError(
      "This file is empty. Choose a PDF or DOCX resume, or paste your resume text below.",
      { code: "empty_file" },
    );
  if (bytes.length > RESUME_LIMITS.maxBytes)
    throw friendlyError("file_too_large", 413);
  let result;
  try {
    result = await extractResumeText({
      bytes,
      mediaType,
      filename,
      ...(ocr ? { ocr } : {}),
    });
  } catch (error) {
    throw mapResumeError(error);
  }
  const text = String(result?.text || "")
    .replace(/\u0000/g, "")
    .slice(0, 120_000)
    .trim();
  if (text.length < 20) throw friendlyError("no_text");
  return { text, ocrUsed: Boolean(result?.ocrUsed), warning: result?.warning };
}

/** Build a structured fallback extraction from resume text when no model is usable. */
export function fallbackExtractionFromFacts(_facts = [], text = "") {
  if (!String(text || "").trim()) {
    return {
      fullName: null,
      email: null,
      phone: null,
      linkedin: null,
      github: null,
      portfolio: null,
      summary: null,
      workAuthorization: null,
      skills: [],
      education: [],
      projects: [],
      experience: [],
      achievements: [],
      certifications: [],
    };
  }
  return extractStructuredDraft(text);
}

/** Fill sections the AI missed with the local structured parser's results. */
export function mergeFallbackExtraction(primary, fallback) {
  if (!primary) return fallback;
  if (!fallback) return primary;
  const merged = { ...primary };
  for (const key of [
    "fullName",
    "email",
    "phone",
    "linkedin",
    "github",
    "portfolio",
    "summary",
    "workAuthorization",
  ]) {
    if (!merged[key]?.value || !merged[key]?.supported)
      merged[key] = fallback[key] || merged[key] || null;
  }
  const mergeList = (key, identity) => {
    const current = Array.isArray(merged[key]) ? merged[key] : [];
    const extra = Array.isArray(fallback[key]) ? fallback[key] : [];
    if (!current.length) {
      merged[key] = extra;
      return;
    }
    const seen = new Set(current.map(identity).filter(Boolean));
    for (const item of extra) {
      const id = identity(item);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      current.push(item);
    }
    merged[key] = current;
  };
  mergeList("skills", (item) =>
    String(item?.name || "")
      .toLowerCase()
      .trim(),
  );
  mergeList("education", (item) =>
    [item?.degree, item?.institution].filter(Boolean).join("|").toLowerCase(),
  );
  mergeList("projects", (item) =>
    String(item?.name || "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim(),
  );
  mergeList("experience", (item) =>
    [item?.title, item?.organization].filter(Boolean).join("|").toLowerCase(),
  );
  mergeList("achievements", (item) =>
    String(item?.evidence || item?.name || "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim(),
  );
  mergeList("certifications", (item) =>
    String(item?.name || "")
      .toLowerCase()
      .trim(),
  );
  mergeList("publications", (item) =>
    String(item?.title || item?.name || "")
      .toLowerCase()
      .trim(),
  );
  mergeList("links", (item) =>
    String(item?.url || "")
      .toLowerCase()
      .trim(),
  );
  return merged;
}

/** True when a quote appears in the resume text after whitespace/case folding. */
export function quoteSupported(quote, sourceText) {
  const fold = (value) =>
    String(value || "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  const q = fold(quote);
  return Boolean(q) && fold(sourceText).includes(q);
}

/**
 * Full intake: file or pasted text -> text (OCR fallback) -> LLM extraction
 * (local first, handled by the caller's callModel) -> regex sanity fallback.
 */
export async function extractResumeIntake({
  bytes,
  mediaType = "",
  filename = "",
  text: pastedText = "",
  callModel = null,
  ocr,
  now = () => new Date(),
} = {}) {
  let text;
  let ocrUsed = false;
  const warnings = [];
  if (typeof pastedText === "string" && pastedText.trim()) {
    text = pastedText
      .replace(/\u0000/g, "")
      .slice(0, 120_000)
      .trim();
    if (text.length < 20)
      throw new ResumeIntakeError(
        "The pasted text is too short. Paste your full resume text and try again.",
        { code: "no_text" },
      );
  } else {
    const read = await readResumeText({ bytes, mediaType, filename, ocr });
    text = read.text;
    ocrUsed = read.ocrUsed;
    if (read.warning) warnings.push(read.warning);
  }

  // Local regex facts are always computed as a cheap sanity check / fallback.
  let regexFacts = [];
  try {
    regexFacts = extractFactsFromText(text);
  } catch {
    regexFacts = [];
  }

  let extraction = null;
  let source = "regex";
  if (typeof callModel === "function") {
    try {
      extraction = await extractStructuredWithLlm({ text, callModel, now });
      source = "llm";
    } catch (error) {
      warnings.push(
        `AI extraction was not available (${error?.message || "model error"}). Northstar used basic text matching instead; check each field.`,
      );
    }
  } else {
    warnings.push(
      "No AI model is set up, so Northstar used basic text matching. Check each field before saving.",
    );
  }
  if (!extraction) {
    extraction = fallbackExtractionFromFacts(regexFacts, text);
    source = "regex";
  } else {
    const fallback = fallbackExtractionFromFacts(regexFacts, text);
    const before = JSON.stringify(extraction);
    extraction = mergeFallbackExtraction(extraction, fallback);
    if (JSON.stringify(extraction) !== before) source = "llm+local";
  }
  extraction.extractedAt = now().toISOString();
  return {
    text,
    ocrUsed,
    warnings,
    source,
    extraction,
    regexFactCount: regexFacts.length,
    textCharacters: text.length,
  };
}

const SIGNAL = Object.freeze({ good: 0.7 });

function scalarReviewItem({
  id,
  group,
  label,
  field,
  existing = "",
  sourceText,
}) {
  if (!field) return null;
  const supported = quoteSupported(field.quote, sourceText);
  const confidence = supported
    ? field.confidence
    : Math.min(field.confidence, 0.3);
  const normalizedExisting = String(existing || "").trim();
  const conflict =
    normalizedExisting &&
    normalizedExisting.toLowerCase() !== String(field.value || "").toLowerCase()
      ? normalizedExisting
      : null;
  return {
    id,
    group,
    label,
    value: field.value,
    quote: field.quote,
    confidence,
    supported,
    conflict,
    existing: normalizedExisting || null,
    defaultSelected: supported && confidence >= SIGNAL.good && !conflict,
  };
}

function projectReviewValue(item = {}) {
  const lines = [];
  if (item.summary && item.summary !== item.name) lines.push(item.summary);
  if (Array.isArray(item.stack) && item.stack.length)
    lines.push(`Stack: ${item.stack.join(", ")}`);
  for (const bullet of item.bullets || [])
    if (bullet?.text) lines.push(`- ${bullet.text}`);
  if (Array.isArray(item.links) && item.links.length)
    lines.push(`Links: ${item.links.join(", ")}`);
  return lines.join("\n") || item.summary || item.name || "";
}

function experienceReviewValue(item = {}) {
  const lines = [];
  if (item.summary && item.summary !== item.title) lines.push(item.summary);
  for (const bullet of item.bullets || [])
    if (bullet?.text) lines.push(`- ${bullet.text}`);
  return lines.join("\n") || item.summary || item.title || "";
}

/**
 * Turn an extraction into grouped, reviewable items. Fields that are unsupported
 * (quote missing from the text) or conflict with confirmed facts are never
 * pre-ticked. Nothing is written until the owner saves the review.
 */
export function buildReviewGroups({
  extraction,
  sourceText = "",
  existingProfile,
} = {}) {
  const profile = existingProfile || {};
  const groups = {
    Basics: [],
    Education: [],
    Skills: [],
    Projects: [],
    Experience: [],
    Links: [],
    Achievements: [],
    Certifications: [],
    Publications: [],
  };
  const push = (group, item) => {
    if (item) groups[group].push(item);
  };
  const basics = [
    ["identity.fullName", "Full name", "fullName", profile.identity?.fullName],
    ["identity.email", "Email", "email", profile.identity?.email],
    ["identity.phone", "Phone", "phone", profile.identity?.phone],
    [
      "identity.workAuthorization",
      "Work authorization",
      "workAuthorization",
      profile.identity?.workAuthorization,
    ],
    ["summary", "Summary", "summary", profile.summary],
  ];
  for (const [id, label, key, existing] of basics)
    push(
      "Basics",
      scalarReviewItem({
        id,
        group: "Basics",
        label,
        field: extraction?.[key],
        existing,
        sourceText,
      }),
    );
  (extraction?.education || []).forEach((item, index) => {
    const supported = quoteSupported(item.quote, sourceText);
    const existing = (profile.education || []).find(
      (entry) =>
        entry.degree?.toLowerCase() === item.degree?.toLowerCase() &&
        entry.institution?.toLowerCase() === item.institution?.toLowerCase(),
    );
    push("Education", {
      id: `education:${index}`,
      group: "Education",
      label: [item.degree, item.institution].filter(Boolean).join(" · "),
      value: [item.degree, item.institution, item.graduationYear, item.score]
        .filter(Boolean)
        .join(" · "),
      quote: item.quote,
      confidence: supported ? item.confidence : Math.min(item.confidence, 0.3),
      supported,
      conflict: existing ? "Already in your profile" : null,
      existing: existing ? "Already saved" : null,
      defaultSelected: supported && item.confidence >= SIGNAL.good && !existing,
    });
  });
  (extraction?.skills || []).forEach((item, index) => {
    const supported = quoteSupported(item.quote, sourceText);
    const existing = (profile.skills || []).some(
      (skill) => skill.name?.toLowerCase() === item.name?.toLowerCase(),
    );
    push("Skills", {
      id: `skill:${index}:${item.name}`,
      group: "Skills",
      label: item.name,
      value: item.group ? `${item.name} (${item.group})` : item.name,
      quote: item.quote,
      confidence: supported ? item.confidence : Math.min(item.confidence, 0.3),
      supported,
      conflict: existing ? "Already in your profile" : null,
      existing: existing ? "Already saved" : null,
      defaultSelected: supported && item.confidence >= SIGNAL.good && !existing,
    });
  });
  (extraction?.projects || []).forEach((item, index) => {
    const supported = quoteSupported(item.quote, sourceText);
    const existing = (profile.projects || []).some(
      (entry) => entry.name?.toLowerCase() === item.name?.toLowerCase(),
    );
    push("Projects", {
      id: `project:${index}`,
      group: "Projects",
      label: item.name,
      value: projectReviewValue(item),
      quote: item.quote,
      confidence: supported ? item.confidence : Math.min(item.confidence, 0.3),
      supported,
      conflict: existing ? "Already in your profile" : null,
      existing: existing ? "Already saved" : null,
      defaultSelected: supported && item.confidence >= SIGNAL.good && !existing,
    });
  });
  (extraction?.experience || []).forEach((item, index) => {
    const supported = quoteSupported(item.quote, sourceText);
    const existing = (profile.experience || []).some(
      (entry) =>
        entry.title?.toLowerCase() === item.title?.toLowerCase() &&
        (entry.name || entry.organization)?.toLowerCase() ===
          item.organization?.toLowerCase(),
    );
    push("Experience", {
      id: `experience:${index}`,
      group: "Experience",
      label: [item.title, item.organization].filter(Boolean).join(" at "),
      value: experienceReviewValue(item),
      quote: item.quote,
      confidence: supported ? item.confidence : Math.min(item.confidence, 0.3),
      supported,
      conflict: existing ? "Already in your profile" : null,
      existing: existing ? "Already saved" : null,
      defaultSelected: supported && item.confidence >= SIGNAL.good && !existing,
    });
  });
  const links = [
    ["links.linkedin", "LinkedIn", "linkedin", profile.links?.linkedin],
    ["links.github", "GitHub", "github", profile.links?.github],
    ["links.portfolio", "Portfolio", "portfolio", profile.links?.portfolio],
  ];
  for (const [id, label, key, existing] of links)
    push(
      "Links",
      scalarReviewItem({
        id,
        group: "Links",
        label,
        field: extraction?.[key],
        existing,
        sourceText,
      }),
    );
  (extraction?.achievements || []).forEach((item, index) => {
    const supported = quoteSupported(item.quote, sourceText);
    push("Achievements", {
      id: `achievement:${index}`,
      group: "Achievements",
      label: item.name || "Achievement",
      value: item.evidence,
      quote: item.quote,
      confidence: supported ? item.confidence : Math.min(item.confidence, 0.3),
      supported,
      conflict: null,
      existing: null,
      defaultSelected: supported && item.confidence >= SIGNAL.good,
    });
  });
  (extraction?.certifications || []).forEach((item, index) => {
    const supported = quoteSupported(item.quote, sourceText);
    push("Certifications", {
      id: `certification:${index}`,
      group: "Certifications",
      label: item.name || "Certification",
      value: item.issuer ? `${item.name} · ${item.issuer}` : item.name,
      quote: item.quote,
      confidence: supported ? item.confidence : Math.min(item.confidence, 0.3),
      supported,
      conflict: null,
      existing: null,
      defaultSelected: supported && item.confidence >= SIGNAL.good,
    });
  });
  (extraction?.publications || []).forEach((item, index) => {
    const supported = quoteSupported(item.quote, sourceText);
    push("Publications", {
      id: `publication:${index}`,
      group: "Publications",
      label: item.title || "Publication",
      value: item.title || item.value || "",
      quote: item.quote,
      confidence: supported ? item.confidence : Math.min(item.confidence, 0.3),
      supported,
      conflict: null,
      existing: null,
      defaultSelected: supported && item.confidence >= SIGNAL.good,
    });
  });
  return Object.entries(groups)
    .filter(([, items]) => items.length)
    .map(([group, items]) => ({ group, items }));
}

/** Build an extraction that only keeps the items the owner ticked. */
export function filterExtractionBySelection(extraction, selectedIds = []) {
  const selected = new Set(selectedIds);
  const keepList = (prefix, list = []) =>
    (list || []).filter((_, index) => selected.has(`${prefix}:${index}`));
  const skills = (extraction?.skills || []).filter((item, index) =>
    selected.has(`skill:${index}:${item.name}`),
  );
  return {
    fullName: selected.has("identity.fullName") ? extraction?.fullName : null,
    email: selected.has("identity.email") ? extraction?.email : null,
    phone: selected.has("identity.phone") ? extraction?.phone : null,
    workAuthorization: selected.has("identity.workAuthorization")
      ? extraction?.workAuthorization
      : null,
    summary: selected.has("summary") ? extraction?.summary : null,
    linkedin: selected.has("links.linkedin") ? extraction?.linkedin : null,
    github: selected.has("links.github") ? extraction?.github : null,
    portfolio: selected.has("links.portfolio") ? extraction?.portfolio : null,
    skills,
    education: keepList("education", extraction?.education),
    projects: keepList("project", extraction?.projects),
    experience: keepList("experience", extraction?.experience),
    achievements: keepList("achievement", extraction?.achievements),
    certifications: keepList("certification", extraction?.certifications),
    publications: keepList("publication", extraction?.publications),
  };
}

/** Merge only selected review items into the profile. Confirmed facts are never overwritten. */
export function applySelectedExtraction({
  extraction,
  selectedIds = [],
  structuredProfile,
  now = () => new Date(),
}) {
  const filtered = filterExtractionBySelection(extraction, selectedIds);
  const merged = mergeExtraction({
    structuredProfile,
    extraction: filtered,
    now,
  });
  validateStructuredProfile(merged.profile);
  return merged;
}

/** Plain questions for facts a resume usually does not contain; asked once. */
export function missingFactQuestions({ structuredProfile, profile = {} } = {}) {
  return detectMissingFacts({ structuredProfile, profile });
}
