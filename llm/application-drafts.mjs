const OMIT_QUESTION =
  /\b(email|e mail|phone|mobile|telephone|first name|last name|full name|legal name|address|city|state|province|country|postal|zip code|linkedin url|github url|portfolio url|website url|salary|compensation|pay expectation|notice period|work authorization|authorized to work|visa|sponsorship|gender|race|ethnicity|disability|veteran|date of birth|\bdob\b|social security|\bssn\b|passport|national id|tax id|password|captcha|security code|consent|agree|terms and conditions)\b/i;

function confirmed(source) {
  return Boolean(
    source?.confirmedAt && !Number.isNaN(Date.parse(source.confirmedAt)),
  );
}

function addFact(facts, { id, label, text, source }) {
  const value = String(text || "").trim();
  if (!value || !confirmed(source)) return;
  facts.push({
    id: String(id),
    label: String(label),
    text: value.slice(0, 2400),
    sourceType: source.type || source.sourceType || "user",
    confirmedAt: source.confirmedAt,
  });
}

export function confirmedApplicationFacts({
  legacyProfile = {},
  profile = {},
}) {
  const facts = [];
  const sources = profile.factSources || {};
  const mappings = [];
  for (const [id, label, text] of mappings)
    addFact(facts, { id, label, text, source: sources[id] });
  for (const [index, item] of (profile.education || []).entries()) {
    const source = sources[`education.${item.id || index}`] || sources[item.id];
    addFact(facts, {
      id: item.id || `education-${index}`,
      label: "Education",
      text: [
        item.degree,
        item.institution,
        item.university,
        item.graduationYear,
        item.score,
      ]
        .filter(Boolean)
        .join(" · "),
      source,
    });
  }
  for (const section of ["skills", "projects", "experience", "achievements"]) {
    for (const [index, item] of (profile[section] || []).entries()) {
      const id = item.id || `${section}-${index}`;
      const source = sources[id];
      const text =
        section === "skills"
          ? `${item.name}${item.group ? ` (${item.group})` : ""}`
          : [
              item.name,
              item.organization,
              item.title,
              item.oneLiner,
              ...(item.stack || []),
              ...(item.metrics || []),
              ...(item.bullets || []).map((bullet) => bullet.text),
            ]
              .filter(Boolean)
              .join(" · ");
      addFact(facts, { id, label: section, text, source });
    }
  }
  const legacySources = legacyProfile.factProvenance || {};
  for (const [key, label] of [
    ["skills", "Skills"],
    ["experience", "Experience"],
    ["projects", "Projects"],
    ["roles", "Target role families"],
  ]) {
    addFact(facts, {
      id: `legacy:${key}`,
      label,
      text: legacyProfile[key],
      source: legacySources[key],
    });
  }
  for (const [key, label, structuredKey] of [
    ["degree", "Degree", "education.degree"],
    ["college", "College", "education.institution"],
    ["grad", "Graduation year", "education.graduationYear"],
    ["cgpa", "CGPA", "education.score"],
  ]) {
    const source = legacySources[key];
    const value = legacyProfile[key];
    if (value && !facts.some((fact) => fact.id === structuredKey))
      addFact(facts, { id: structuredKey, label, text: value, source });
  }
  return [...new Map(facts.map((fact) => [fact.id, fact])).values()].slice(
    0,
    100,
  );
}

export function selectDraftableQuestions(fields = []) {
  return fields
    .filter((field) => {
      const label = String(
        `${field.group || ""} ${field.label || ""} ${field.name || ""}`,
      ).trim();
      const type = String(field.type || "").toLowerCase();
      const freeText =
        type === "textarea" ||
        (type === "text" &&
          /why|tell us|describe|explain|interest|motivation|experience|challenge|achievement|project|strength|contribution|about you|cover letter|additional information|question/i.test(
            label,
          ));
      const likelyYesNo =
        /^\s*(do you|are you|have you|can you|will you|would you|is there|has there)\b/i.test(
          label,
        );
      return (
        freeText &&
        !likelyYesNo &&
        label.length > 2 &&
        !field.sensitive &&
        !field.value &&
        !field.disabled &&
        !field.readOnly &&
        !OMIT_QUESTION.test(label)
      );
    })
    .slice(0, 12)
    .map((field) => ({
      id: `${field.frameIndex}:${field.index}`,
      label: String(
        field.group ? `${field.group} · ${field.label}` : field.label,
      ).slice(0, 300),
      required: Boolean(field.required),
      maxCharacters: 1200,
      frameIndex: field.frameIndex,
      index: field.index,
    }));
}

export function validateApplicationDrafts(value, { questions, facts }) {
  if (
    !value ||
    !Array.isArray(value.drafts) ||
    value.drafts.length !== questions.length
  )
    throw new TypeError(
      "Model response must contain one draft entry for each question.",
    );
  const questionIds = new Set(questions.map((question) => question.id));
  const factIds = new Set(facts.map((fact) => fact.id));
  const returned = new Set();
  for (const draft of value.drafts) {
    if (
      !draft ||
      !questionIds.has(draft.questionId) ||
      returned.has(draft.questionId)
    )
      throw new TypeError(
        "Model returned a missing, duplicate, or unknown question ID.",
      );
    if (typeof draft.answer !== "string" || draft.answer.length > 1200)
      throw new TypeError(
        "Each draft answer must be plain text under 1,200 characters.",
      );
    if (
      !Array.isArray(draft.factIds) ||
      draft.factIds.some((id) => !factIds.has(id))
    )
      throw new TypeError(
        "Draft answer citations must refer only to confirmed profile facts.",
      );
    if (draft.answer.trim() && !draft.factIds.length)
      throw new TypeError(
        "Non-empty draft answers must cite at least one confirmed profile fact.",
      );
    returned.add(draft.questionId);
  }
  if (returned.size !== questionIds.size)
    throw new TypeError("Model omitted one or more application questions.");
  return value.drafts;
}
