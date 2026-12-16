const MAX_TEXT_CHARS = 120_000;

function normalizedLines(text) {
  return String(text)
    .replace(/\u0000/g, "")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function candidate(key, label, value, evidence, confidence = "medium") {
  const clean = String(value || "").trim();
  if (!clean) return null;
  return {
    key,
    label,
    value: clean.slice(0, 2000),
    evidence: String(evidence || clean)
      .trim()
      .slice(0, 240),
    confidence,
  };
}

function firstLine(lines, pattern, mapper = (line) => line) {
  const line = lines.find((value) => pattern.test(value));
  return line ? { line, value: mapper(line) } : null;
}

function extractSection(lines, sectionPattern, nextSectionPattern) {
  const start = lines.findIndex((line) => sectionPattern.test(line));
  if (start < 0) return "";
  const entries = [];
  for (const line of lines.slice(start + 1)) {
    if (nextSectionPattern.test(line)) break;
    entries.push(line);
  }
  return entries.join("\n").slice(0, 1800).trim();
}

export function extractFactsFromText(text) {
  return extractCandidates(text);
}

function extractCandidates(text) {
  const lines = normalizedLines(text);
  const fullText = lines.join("\n");
  const facts = [];
  const first = lines.find(
    (line) =>
      line.length <= 70 &&
      !/@|https?:\/\/|\d{3}/.test(line) &&
      !/^(resume|curriculum vitae|profile|contact|summary|objective)$/i.test(
        line,
      ),
  );
  if (first) facts.push(candidate("fullname", "Name", first, first, "low"));

  const addMatch = (key, label, regex, confidence = "medium") => {
    const matchingLine = lines.find((line) => regex.test(line));
    const match = matchingLine?.match(regex);
    if (!match) return;
    const evidence = matchingLine || match[0];
    facts.push(
      candidate(
        key,
        label,
        match[0].replace(/[),.;]+$/, ""),
        evidence,
        confidence,
      ),
    );
  };
  addMatch(
    "email",
    "Email",
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
    "high",
  );
  addMatch(
    "phone",
    "Phone",
    /(?:\+\s?\d{1,3}[\s().-]?)?(?:\d[\s().-]?){8,13}\d/,
  );
  addMatch(
    "linkedin",
    "LinkedIn",
    /https?:\/\/(?:www\.)?linkedin\.com\/in\/[A-Z0-9_%./-]+/i,
    "high",
  );
  addMatch(
    "github",
    "GitHub",
    /https?:\/\/(?:www\.)?github\.com\/[A-Z0-9_-]+/i,
    "high",
  );

  const degree = firstLine(
    lines,
    /\b(B\.?\s?E\.?|B\.?\s?Tech|Bachelor(?:'s)? of|M\.?\s?Tech|M\.?\s?S\.?|MCA|BCA)\b/i,
  );
  if (degree)
    facts.push(
      candidate("degree", "Degree / program", degree.line, degree.line),
    );
  const college = firstLine(lines, /\b(college|university|institute|RVCE)\b/i);
  if (college)
    facts.push(candidate("college", "College", college.line, college.line));
  const graduation = firstLine(
    lines,
    /\b(expected|graduat(?:e|ion)|class of|passing out)\b.*\b20\d{2}\b/i,
  );
  if (graduation) {
    const year = graduation.line.match(/\b20\d{2}\b/);
    facts.push(
      candidate("grad", "Graduation year", year?.[0], graduation.line),
    );
  }
  const cgpa = firstLine(lines, /\b(CGPA|GPA|CPI)\b/i);
  if (cgpa) {
    const number = cgpa.line.match(
      /\b(?:CGPA|GPA|CPI)\s*[:=-]?\s*(\d{1,2}(?:\.\d{1,2})?\s*(?:\/\s*\d{1,2}(?:\.\d{1,2})?)?)/i,
    );
    facts.push(candidate("cgpa", "CGPA / GPA", number?.[1], cgpa.line));
  }

  const skillTerms = [
    "Python",
    "SQL",
    "Java",
    "JavaScript",
    "TypeScript",
    "C++",
    "PyTorch",
    "TensorFlow",
    "scikit-learn",
    "LightGBM",
    "Transformers",
    "LangChain",
    "LangGraph",
    "RAG",
    "FAISS",
    "ChromaDB",
    "Ollama",
    "FastAPI",
    "Next.js",
    "Docker",
    "Kubernetes",
    "GitHub Actions",
    "MLflow",
    "Linux",
    "OpenCV",
    "Computer Vision",
    "Machine Learning",
    "Generative AI",
  ];
  const detectedSkills = skillTerms.filter((skill) => {
    const escaped = skill.replace(/[.+]/g, "\\$&").replace(/\s+/g, "\\s+");
    return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "i").test(
      fullText,
    );
  });
  if (detectedSkills.length) {
    const evidence =
      lines.find((line) =>
        /\b(skills?|technologies|technical stack|tools)\b/i.test(line),
      ) || `Matched resume text: ${detectedSkills.join(", ")}`;
    facts.push(
      candidate(
        "skills",
        "Skills found in resume",
        detectedSkills.join(", "),
        evidence,
      ),
    );
  }

  const sectionHeading =
    /^(education|academic background|experience|work experience|professional experience|internship(?:s)?|projects?|personal projects|technical projects|skills?|technical skills|certifications?|achievements?|publications?|summary|objective|contact(?: information)?)\s*:?$/i;
  const experience = extractSection(
    lines,
    /^(experience|work experience|professional experience|internship(?:s)?)\s*:?$/i,
    sectionHeading,
  );
  if (experience)
    facts.push(
      candidate(
        "experience",
        "Experience and internships",
        experience,
        "Extracted from the resume experience/internship section.",
      ),
    );
  const projects = extractSection(
    lines,
    /^(projects?|personal projects|technical projects)\s*:?$/i,
    sectionHeading,
  );
  if (projects)
    facts.push(
      candidate(
        "projects",
        "Projects",
        projects,
        "Extracted from the resume projects section.",
      ),
    );

  return facts.filter(Boolean);
}

async function extractPdf(bytes) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const documentTask = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    isEvalSupported: false,
  });
  const pages = [];
  let charCount = 0;
  try {
    const pdf = await documentTask.promise;
    for (
      let pageNumber = 1;
      pageNumber <= pdf.numPages &&
      pageNumber <= 30 &&
      charCount < MAX_TEXT_CHARS;
      pageNumber += 1
    ) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) => `${item.str || ""}${item.hasEOL ? "\n" : " "}`)
        .join("");
      pages.push(pageText.slice(0, Math.max(0, MAX_TEXT_CHARS - charCount)));
      charCount += pageText.length;
      page.cleanup();
    }
  } finally {
    // pdfjs-dist 6.x exposes destroy() on the loading task, not the document.
    await documentTask.destroy();
  }
  return pages.join("\n");
}

async function extractDocx(bytes) {
  const module = await import("mammoth");
  const mammoth = module.default || module;
  const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  return result.value.slice(0, MAX_TEXT_CHARS);
}

/** Extract a short list of editable candidate facts entirely in the local Node process. */
export async function extractResumeFacts({ bytes, mediaType }) {
  const text =
    mediaType === "application/pdf"
      ? await extractPdf(bytes)
      : mediaType ===
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ? await extractDocx(bytes)
        : null;
  if (text == null)
    throw new TypeError("Only PDF and DOCX resumes can be analyzed.");
  const facts = extractCandidates(text);
  if (!facts.length)
    throw new Error(
      "No supported facts could be extracted. The file may be scanned or use an unsupported layout.",
    );
  return {
    facts,
    extractedAt: new Date().toISOString(),
    textCharacters: text.length,
  };
}
