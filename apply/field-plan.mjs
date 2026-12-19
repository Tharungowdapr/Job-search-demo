// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.
import { selectAdapter } from "./adapters.mjs";
import { suggestAnswer } from "../core/answer-bank.mjs";

export function buildFieldPlan(data, job, fields = []) {
  const adapter = selectAdapter(job?.url || "", data.settings || {});
  return fields.map((field) => {
    const label = String(field.label || field.name || "").slice(0, 200);
    const answer = suggestAnswer(label, data, {
      company: job?.company || null,
      ats: adapter.name,
    });
    return {
      label,
      name: field.name || null,
      type: field.type || "text",
      required: field.required !== false,
      value: answer.answer ?? "",
      source: answer.source || "unanswered",
      needsConfirm: Boolean(answer.needsConfirm),
    };
  });
}
