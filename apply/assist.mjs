import { isAssistSite } from "./adapters.mjs";
import { suggestAnswer, findAnswer } from "../core/answer-bank.mjs";
import { normalizeText } from "../core/answer-bank.mjs";

/**
 * Plan autofill values for the owner's own logged-in tab (assist mode).
 * Never submits; the owner presses Submit.
 */
export function planAssist({ url, fields = [], data = {} }) {
  if (!isAssistSite(url))
    return {
      allowed: false,
      error:
        "Assist mode only runs on supported job sites (Naukri, LinkedIn, Indeed, Glassdoor, Instahyre).",
      fills: [],
      unresolved: [],
    };
  const fills = [];
  const unresolved = [];
  for (const field of fields.slice(0, 80)) {
    const label = String(
      field.label || field.name || field.placeholder || "",
    ).slice(0, 200);
    if (!label) continue;
    if (field.type === "file") {
      const resume = data.structuredProfile?.resumeFileHint || null;
      const value = resume || null;
      if (value)
        fills.push({
          label,
          value,
          source: "profile.resume",
          fieldType: "file",
        });
      else unresolved.push({ label, fieldType: "file" });
      continue;
    }
    if (field.type === "checkbox" || field.type === "radio") {
      const normalized = normalizeText(label);
      const bank = findAnswer(data.answerBank || [], label);
      const value = bank.found
        ? bank.answer
        : /\b(agree|consent|terms|privacy|authorize)\b/.test(normalized)
          ? "Yes"
          : null;
      if (value)
        fills.push({
          label,
          value,
          source: bank.found ? "answer-bank" : "standard-consent",
          fieldType: field.type,
        });
      else unresolved.push({ label, fieldType: field.type });
      continue;
    }
    const suggestion = suggestAnswer(label, data);
    if (suggestion.answer !== null && suggestion.answer !== undefined)
      fills.push({
        label,
        value: String(suggestion.answer),
        source: suggestion.source,
        needsConfirm: suggestion.needsConfirm,
        fieldType: field.type || "text",
      });
    else unresolved.push({ label, fieldType: field.type || "text" });
  }
  return { allowed: true, fills, unresolved };
}
