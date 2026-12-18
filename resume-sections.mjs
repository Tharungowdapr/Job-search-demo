// Pure, deterministic resume section parser. No model, no I/O.
// Used as the rule-based fallback and as a hint for model extraction.

const BULLET_CHARS = /[•●▪◦]/g;

export function normalizeResumeText(text = "") {
  return String(text || "")
    .replace(/\u0000/g, "")
    .replace(/\r/g, "\n")
    .replace(/(\w)-\n(\w)/g, "$1$2")
    .split("\n")
    .map((line) =>
      line
        .replace(/\u00a0/g, " ")
        .replace(/[ \t]+/g, " ")
        .replace(BULLET_CHARS, "•")
        .trim(),
    )
    .join("\n");
}

const HEADING_SYNONYMS = [
  [
    "summary",
    /^(summary|professional summary|profile|objective|about me|career objective|overview)$/i,
  ],
  [
    "education",
    /^(education|academic background|academics?|qualifications?)$/i,
  ],
  [
    "skills",
    /^(skills?|technical skills|core skills|key skills|technologies|skills? & tools|tools & technologies|tech stack)$/i,
  ],
  [
    "experience",
    /^(experience|work experience|professional experience|internships?|work history|employment(?: history)?|training)$/i,
  ],
  [
    "projects",
    /^(projects?|personal projects|technical projects|academic projects|key projects|selected projects)$/i,
  ],
  [
    "achievements",
    /^(achievements?|awards?|honors?|honours?|accomplishments?|extracurricular(?: activities)?|positions of responsibility|leadership(?: & activities)?)$/i,
  ],
  ["certifications", /^(certifications?|licenses?|certificates?|courses?)$/i],
  ["publications", /^(publications?|research)$/i],
  ["links", /^(links?|profiles?|contact|contact information)$/i],
];

export function detectHeading(line = "") {
  const cleaned = String(line || "")
    .replace(/^[#*_\s]+/, "")
    .replace(/[#*_\s]+$/, "")
    .replace(/[:\-–—]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length > 70 || /[.!?]/.test(cleaned)) return null;
  const lower = cleaned.toLowerCase();
  // ALL-CAPS headings.
  const upperCandidate =
    cleaned === cleaned.toUpperCase() && /[A-Z]/.test(cleaned);
  for (const [kind, pattern] of HEADING_SYNONYMS) {
    if (pattern.test(lower)) return kind;
    if (upperCandidate && pattern.test(lower)) return kind;
  }
  // "Title:" form.
  const colonMatch = cleaned.match(/^([A-Za-z &]+):$/);
  if (colonMatch) {
    const inner = colonMatch[1].trim().toLowerCase();
    for (const [kind, pattern] of HEADING_SYNONYMS)
      if (pattern.test(inner)) return kind;
  }
  return null;
}

export function splitSections(text = "") {
  const normalized = normalizeResumeText(text);
  const lines = normalized.split("\n");
  const sections = {};
  const headerLines = [];
  let current = null;
  let previousWasUnderline = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^[-=]{3,}$/.test(line.trim())) {
      // Underlined heading: previous line was the heading.
      previousWasUnderline = true;
      continue;
    }
    if (previousWasUnderline && headerLines.length === 0 && current === null) {
      // treat previous non-empty as heading already handled below? fallback
    }
    const heading = detectHeading(line);
    if (heading) {
      if (sections[heading]) {
        // Repeated section heading (e.g. Projects then Academic Projects):
        // insert a blank separator so items do not merge.
        sections[heading].push("");
      }
      current = heading;
      sections[current] ||= [];
      previousWasUnderline = false;
      continue;
    }
    if (previousWasUnderline) {
      // The previous line might be an underlined heading not caught; try it.
      const prev = i > 0 ? lines[i - 1] : "";
      const h2 = detectHeading(prev);
      if (h2) {
        current = h2;
        sections[current] ||= [];
        previousWasUnderline = false;
        // do not push the underline line
        continue;
      }
    }
    previousWasUnderline = false;
    if (current) sections[current].push(line);
    else headerLines.push(line);
  }
  // Keep all lines (including blank separators) for item splitting.
  return { sections, headerLines };
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const BARE_URL_PATTERNS = [
  /(?:www\.)?(?:linkedin\.com\/in\/[A-Za-z0-9_%./-]+)/gi,
  /(?:www\.)?(?:github\.com\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)?)/gi,
  /(?:www\.)?(?:leetcode\.com\/[A-Za-z0-9_-]+)/gi,
  /(?:www\.)?(?:kaggle\.com\/[A-Za-z0-9_-]+)/gi,
  /(?:www\.)?(?:medium\.com\/@[A-Za-z0-9_.-]+)/gi,
  /(?:www\.)?(?:huggingface\.co\/[A-Za-z0-9_.-]+)/gi,
  /\b[A-Za-z0-9-]+\.(?:dev|vercel\.app|netlify\.app)\b/gi,
];

export function extractLinks(text = "") {
  const urls = [];
  const seen = new Set();
  const add = (value, source = "") => {
    let clean = String(value || "")
      .trim()
      .replace(/[.,;:)\]}'"]+$/g, "");
    if (!clean) return;
    if (!/^https?:\/\//i.test(clean)) clean = `https://${clean}`;
    const key = clean.toLowerCase().replace(/\/$/, "");
    if (seen.has(key)) return;
    seen.add(key);
    urls.push({ url: clean, source });
  };
  for (const match of String(text).matchAll(URL_RE)) add(match[0]);
  for (const pattern of BARE_URL_PATTERNS)
    for (const match of String(text).matchAll(pattern)) add(match[0]);
  // Emails excluded.
  const typed = urls
    .filter((item) => !/^mailto:/i.test(item.url))
    .map((item) => {
      const url = item.url;
      let type = "other";
      if (/linkedin\.com/i.test(url)) type = "linkedin";
      else if (/github\.com/i.test(url)) type = "github";
      else if (/leetcode\.com/i.test(url)) type = "leetcode";
      else if (/kaggle\.com/i.test(url)) type = "kaggle";
      else if (/scholar\.google/i.test(url)) type = "google-scholar";
      else if (
        /\.(dev|vercel\.app|netlify\.app)$/i.test(url) ||
        /portfolio/i.test(url)
      )
        type = "portfolio";
      return { type, url, label: type };
    });
  // Classify portfolio: first non-linkedin/github/leetcode/kaggle typed as portfolio if not already.
  const known = new Set([
    "linkedin",
    "github",
    "leetcode",
    "kaggle",
    "google-scholar",
  ]);
  let portfolioAssigned = false;
  for (const item of typed) {
    if (!known.has(item.type) && !portfolioAssigned) {
      item.type = "portfolio";
      portfolioAssigned = true;
    }
  }
  const deduped = [];
  const seenUrls = new Set();
  for (const item of typed) {
    const key = item.url.toLowerCase().replace(/\/$/, "");
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    deduped.push(item);
  }
  const linkedin =
    deduped.find(
      (x) => x.type === "linkedin" && /linkedin\.com\/in\//i.test(x.url),
    )?.url ||
    deduped.find((x) => x.type === "linkedin")?.url ||
    "";
  const githubCandidates = deduped.filter((x) => x.type === "github");
  const github =
    githubCandidates.find((x) =>
      /^https?:\/\/github\.com\/[^/]+\/?$/i.test(x.url),
    )?.url ||
    githubCandidates.sort((a, b) => a.url.length - b.url.length)[0]?.url ||
    "";
  const portfolio = deduped.find((x) => x.type === "portfolio")?.url || "";
  return {
    links: deduped,
    linkedin,
    github,
    portfolio,
    urls: deduped.map((x) => x.url),
  };
}

function scalarField(value, quote, confidence = 0.85) {
  const clean = String(value || "").trim();
  if (!clean) return null;
  return {
    value: clean.slice(0, 4000),
    quote: String(quote || clean).slice(0, 1000),
    sourceQuote: String(quote || clean).slice(0, 1000),
    confidence,
    confidenceLevel:
      confidence >= 0.8 ? "high" : confidence >= 0.6 ? "medium" : "low",
    supported: true,
  };
}

function quoteSupported(quote, sourceText) {
  const fold = (value) =>
    String(value || "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  const q = fold(quote);
  return Boolean(q) && fold(sourceText).includes(q);
}

export { quoteSupported };

const TECH_DICTIONARY = [
  "Python",
  "SQL",
  "Java",
  "JavaScript",
  "TypeScript",
  "C++",
  "C#",
  "Go",
  "Rust",
  "PyTorch",
  "TensorFlow",
  "FastAPI",
  "Flask",
  "Django",
  "React",
  "Next.js",
  "Node.js",
  "Docker",
  "Kubernetes",
  "LangChain",
  "LangGraph",
  "RAG",
  "FAISS",
  "ChromaDB",
  "Ollama",
  "Groq",
  "OpenAI",
  "Pandas",
  "NumPy",
  "OpenCV",
  "MLflow",
  "PostgreSQL",
  "Redis",
  "Kafka",
  "Streamlit",
  "AWS",
  "GCP",
  "Azure",
  "Git",
  "Linux",
];

function detectStack(text = "") {
  const found = [];
  const lower = text.toLowerCase();
  for (const tech of TECH_DICTIONARY) {
    const escaped = tech.replace(/[.+]/g, "\\$&").replace(/\s+/g, "\\s+");
    const re = new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "i");
    if (re.test(lower) && !found.includes(tech)) found.push(tech);
  }
  // Tech: / Stack: / Built with: lines
  const inline = String(text).match(
    /(?:tech|stack|built with|tools)\s*[:\-]\s*(.+)/i,
  );
  if (inline) {
    for (const part of inline[1].split(/[,;|]/)) {
      const clean = part.trim();
      if (clean && clean.length <= 40 && !found.includes(clean))
        found.push(clean);
    }
  }
  return found;
}

function inferExperienceType(title = "") {
  const lower = String(title).toLowerCase();
  if (/intern/.test(lower)) return "internship";
  if (/research/.test(lower)) return "research";
  if (/trainee|training/.test(lower)) return "training";
  return "job";
}

const DATE_RANGE_RE =
  /((?:\d{1,2}\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{4}|\b(?:19|20)\d{2}\b)\s*(?:–|—|-|to)\s*((?:\d{1,2}\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{4}|present|current|now|\b(?:19|20)\d{2}\b)/i;

function parseDateRange(text = "") {
  const match = String(text).match(DATE_RANGE_RE);
  if (!match) return null;
  return { raw: match[0], start: match[1].trim(), end: match[2].trim() };
}

function shouldStartNewEntry(line, current, lastWasBlank, kind) {
  const clean = line.trim();
  if (!clean) return false;
  if (lastWasBlank && current) return true;
  if (
    DATE_RANGE_RE.test(clean) &&
    (kind === "experience"
      ? /intern|engineer|developer|analyst|scientist|researcher|manager|lead|associate|assistant|consultant|designer|architect|officer|fellow|trainee|specialist|coordinator|volunteer/i.test(
          clean,
        )
      : true)
  )
    return Boolean(current);
  if (
    /[–—]\s|\s[–—]\s|\s\|\s|\s-\s/.test(clean) &&
    clean.length <= 140 &&
    current &&
    !/^[•]/.test(clean)
  )
    return true;
  return false;
}

function parseProjectBlock(lines = []) {
  const nonEmpty = lines.map((l) => String(l).trim()).filter(Boolean);
  if (!nonEmpty.length) return null;
  const header = nonEmpty[0];
  const split = header.match(/^(.+?)\s*(?:–|—|\s-\s|\s\|\s)\s*(.+)$/);
  const name = split ? split[1].trim() : header;
  const subtitle = split ? split[2].trim() : "";
  const bodyLines = nonEmpty.slice(1);
  const stack = detectStack([header, ...bodyLines].join("\n"));
  // remove tech lines from bullets
  const bulletCandidates = bodyLines.filter(
    (l) => !/^(tech|stack|built with|tools)\s*[:\-]/i.test(l),
  );
  const bullets = bulletCandidates
    .filter((l) => !/^https?:\/\//i.test(l))
    .map((l) => l.replace(/^[•●▪◦*\-]\s*/, "").trim())
    .filter(Boolean);
  const links = extractLinks([header, ...bodyLines].join("\n")).links;
  const urlLinks = links.map((l) => l.url);
  const project = {
    name: name.slice(0, 300),
    summary: (subtitle || bullets[0] || name).slice(0, 1200),
    stack,
    bullets: bullets.map((text) => ({
      text: text.slice(0, 1200),
      quote: text.slice(0, 1000),
    })),
    links: urlLinks,
    dates: null,
    value: [name, subtitle, stack.join(", "), ...bullets]
      .filter(Boolean)
      .join("\n"),
    quote: header.slice(0, 1000),
    sourceQuote: header.slice(0, 1000),
    confidence: 0.85,
    confidenceLevel: "high",
    supported: true,
  };
  return project;
}

function parseExperienceBlock(lines = []) {
  const nonEmpty = lines.map((l) => String(l).trim()).filter(Boolean);
  if (!nonEmpty.length) return null;
  const header = nonEmpty[0];
  const date = parseDateRange(nonEmpty.join(" "));
  let withoutDates = header;
  if (date) withoutDates = header.replace(date.raw, "").trim();
  let title = withoutDates;
  let organization = "";
  const atMatch = withoutDates.match(/^(.+?)\s+at\s+(.+)$/i);
  if (atMatch) {
    title = atMatch[1].trim();
    organization = atMatch[2].trim();
  } else {
    const pipeMatch = withoutDates.match(/^(.+?)\s*[|]\s*(.+)$/);
    if (pipeMatch) {
      title = pipeMatch[1].trim();
      organization = pipeMatch[2].trim();
    } else {
      const dashMatch = withoutDates.match(/^(.+?)\s*(?:–|—|\s-\s)\s*(.+)$/);
      if (dashMatch) {
        title = dashMatch[1].trim();
        organization = dashMatch[2].trim();
      }
    }
  }
  organization = organization
    .replace(DATE_RANGE_RE, "")
    .replace(/[|]/g, "")
    .trim();
  const bodyLines = nonEmpty.slice(1);
  const bullets = bodyLines
    .map((l) => l.replace(/^[•●▪◦*\-]\s*/, "").trim())
    .filter(Boolean)
    .filter((l) => !/^https?:\/\//i.test(l));
  const stack = detectStack(nonEmpty.join("\n"));
  const type = inferExperienceType(title || header);
  const item = {
    organization: organization.slice(0, 300),
    title: (title || header).slice(0, 300),
    location: null,
    startDate: date?.start || "",
    endDate: date?.end || "",
    dates: date?.raw || null,
    type,
    summary: (bullets[0] || title || header).slice(0, 1200),
    bullets: bullets.map((text) => ({
      text: text.slice(0, 1200),
      quote: text.slice(0, 1000),
    })),
    stack,
    links: extractLinks(nonEmpty.join("\n")).links.map((l) => l.url),
    value: [title, organization, date?.raw, ...bullets]
      .filter(Boolean)
      .join("\n"),
    quote: header.slice(0, 1000),
    sourceQuote: header.slice(0, 1000),
    confidence: 0.85,
    confidenceLevel: "high",
    supported: true,
  };
  return item;
}

function blocksFromLines(lines = [], kind = "projects") {
  const blocks = [];
  let current = [];
  let lastWasBlank = false;
  for (const raw of lines) {
    const line = String(raw || "").trim();
    if (!line) {
      if (current.length) {
        blocks.push(current);
        current = [];
      }
      lastWasBlank = true;
      continue;
    }
    if (
      current.length &&
      shouldStartNewEntry(line, current, lastWasBlank, kind)
    ) {
      blocks.push(current);
      current = [];
    }
    current.push(raw);
    lastWasBlank = false;
  }
  if (current.length) blocks.push(current);
  // If no splitting happened but multiple distinct headers, fallback: split on blank only already done.
  return blocks;
}

function parseEducationBlock(lines = []) {
  const combined = lines.join(" ");
  const institutionLine = lines.find((l) =>
    /college|university|institute|school|academy/i.test(l),
  );
  const degreeLine = lines.find((l) =>
    /B\.?\s?E\.?|B\.?\s?Tech|Bachelor|M\.?\s?Tech|M\.?\s?S\.?|Master|MCA|BCA|Ph\.?\s?D|Diploma/i.test(
      l,
    ),
  );
  const range = combined.match(/\b(20\d{2})\s*(?:–|—|-|to)\s*(20\d{2})\b/);
  const gradYear = range?.[2] || combined.match(/\b(20\d{2})\b/)?.[1] || "";
  const scoreMatch = combined.match(
    /\b(?:CGPA|GPA|CPI)\s*[:=-]?\s*(\d{1,2}(?:\.\d{1,2})?\s*(?:\/\s*\d{1,2}(?:\.\d{1,2})?)?)/i,
  );
  const degree = degreeLine
    ? degreeLine
        .replace(/\b(?:CGPA|GPA|CPI)\b.*$/i, "")
        .replace(DATE_RANGE_RE, " ")
        .trim()
    : "";
  const institution = institutionLine
    ? institutionLine.replace(/\((?:expected|ongoing|present)\)/gi, " ").trim()
    : "";
  return {
    degree: degree.slice(0, 300),
    institution: institution.slice(0, 300),
    university: institution.slice(0, 300),
    graduationYear: String(gradYear || "").slice(0, 20),
    score: String(scoreMatch?.[1] || "")
      .replace(/\s+/g, "")
      .slice(0, 40),
    value: [degree, institution].filter(Boolean).join(" · "),
    quote: (degreeLine || institutionLine || lines[0] || "").slice(0, 1000),
    sourceQuote: (degreeLine || institutionLine || lines[0] || "").slice(
      0,
      1000,
    ),
    confidence: 0.85,
    confidenceLevel: "high",
    supported: true,
  };
}

export function extractStructuredDraft(text = "") {
  const normalized = normalizeResumeText(text);
  const fullText = normalized;
  const { sections, headerLines } = splitSections(normalized);
  const linksInfo = extractLinks(fullText);
  // keep all lines for blank handling
  const allLines = normalized.split("\n");

  const nameLine = allLines.find(
    (line) =>
      line.trim().length > 0 &&
      line.trim().length <= 70 &&
      !/@|https?:\/\/|\d{3}/.test(line) &&
      !/^(resume|curriculum vitae|profile|contact)$/i.test(line.trim()) &&
      !detectHeading(line.trim()),
  );
  const email =
    fullText.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i)?.[0] || "";
  const phone =
    fullText.match(
      /(?:\+\s?\d{1,3}[\s().-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{3,5}(?:\s?\d{2,4})?/,
    )?.[0] || "";
  const summaryText = (sections.summary || []).filter(Boolean).join(" ").trim();

  const skills = [];
  const seenSkills = new Set();
  const addSkill = (name, group = "General", quote = "") => {
    const clean = name.trim().replace(/[.;,]+$/g, "");
    if (!clean || clean.length > 60) return;
    const key = clean.toLowerCase();
    if (seenSkills.has(key)) return;
    seenSkills.add(key);
    skills.push({
      name: clean,
      group: group || "General",
      value: clean,
      quote: (quote || clean).slice(0, 1000),
      sourceQuote: (quote || clean).slice(0, 1000),
      confidence: 0.85,
      confidenceLevel: "high",
      supported: true,
    });
  };
  for (const line of sections.skills || []) {
    const match = line.match(/^([^:]{2,50}):\s*(.+)$/);
    const group = match ? match[1].trim() : "Skills";
    const body = match ? match[2] : line;
    for (const part of body.split(/[,;|•]/)) addSkill(part, group, line);
  }
  for (const tech of TECH_DICTIONARY) {
    const escaped = tech.replace(/[.+]/g, "\\$&").replace(/\s+/g, "\\s+");
    const re = new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "i");
    if (re.test(fullText)) {
      const evidence = allLines.find((l) => re.test(l)) || tech;
      addSkill(tech, "General", evidence);
    }
  }

  const education = sections.education?.length
    ? parseEducationBlock(sections.education.filter(Boolean), fullText)
    : null;

  const githubUrls = linksInfo.links
    .filter((l) => /github\.com\//i.test(l.url))
    .map((l) => l.url);

  const projectBlocks = sections.projects?.length
    ? blocksFromLines(sections.projects, "projects")
    : [];
  const projects = projectBlocks
    .map((block) => parseProjectBlock(block, fullText))
    .filter(Boolean)
    .map((p) => {
      const link = githubUrls.find((url) => {
        const repo = url.split("/").pop() || "";
        return (
          repo && p.name.toLowerCase().includes(repo.toLowerCase().slice(0, 5))
        );
      });
      if (link && !p.links.includes(link)) p.links = [...p.links, link];
      // attach any url present in block
      return p;
    });

  const experienceBlocks = sections.experience?.length
    ? blocksFromLines(sections.experience, "experience")
    : [];
  const experience = experienceBlocks.map(parseExperienceBlock).filter(Boolean);

  const achievementLines = [
    ...(sections.achievements || []),
    ...(sections.leadership || []),
  ].filter(Boolean);
  const achievements = [];
  const seenAch = new Set();
  for (const line of achievementLines) {
    const body = line.replace(/^[•●▪◦*\-]\s*/, "").trim();
    if (!body) continue;
    for (const part of body.split(/\s*\|\s*/)) {
      const clean = part.trim();
      if (clean.length < 3) continue;
      const key = clean.toLowerCase();
      if (seenAch.has(key)) continue;
      seenAch.add(key);
      achievements.push({
        name: clean.slice(0, 120),
        evidence: clean.slice(0, 1200),
        text: clean.slice(0, 1200),
        value: clean.slice(0, 1200),
        quote: line.slice(0, 1000),
        sourceQuote: line.slice(0, 1000),
        confidence: 0.85,
        confidenceLevel: "high",
        supported: true,
      });
    }
  }

  const certifications = [];
  const seenCert = new Set();
  for (const line of sections.certifications || []) {
    const body = line.replace(/^[•●▪◦*\-]\s*/, "").trim();
    if (!body) continue;
    const key = body.toLowerCase();
    if (seenCert.has(key)) continue;
    seenCert.add(key);
    const split = body.match(/^(.+?)\s*(?:–|—|\s-\s|\bby\b|\|)\s*(.+)$/i);
    certifications.push({
      name: (split ? split[1] : body).trim().slice(0, 300),
      issuer: (split ? split[2] : "").trim().slice(0, 300),
      value: body.slice(0, 300),
      quote: line.slice(0, 1000),
      sourceQuote: line.slice(0, 1000),
      confidence: 0.8,
      confidenceLevel: "medium",
      supported: true,
    });
  }

  const publications = [];
  const seenPub = new Set();
  for (const line of sections.publications || []) {
    const body = line.replace(/^[•●▪◦*\-]\s*/, "").trim();
    if (!body) continue;
    const key = body.toLowerCase();
    if (seenPub.has(key)) continue;
    seenPub.add(key);
    publications.push({
      title: body.slice(0, 300),
      value: body.slice(0, 1200),
      quote: line.slice(0, 1000),
      sourceQuote: line.slice(0, 1000),
      confidence: 0.8,
      confidenceLevel: "medium",
      supported: true,
    });
  }

  // typed links list
  const typedLinks = linksInfo.links;

  // attach urls that appear within a project's source text already handled by parseProjectBlock via extractLinks of its lines.

  const headerQuote = nameLine || headerLines[0] || allLines[0] || "";
  return {
    extractedAt: new Date().toISOString(),
    fullName: scalarField(nameLine?.trim(), headerQuote, 0.75),
    email: scalarField(email, email, 0.95),
    phone: scalarField(phone.replace(/\s+/g, " ").trim(), phone, 0.8),
    linkedin: scalarField(
      linksInfo.linkedin,
      linksInfo.linkedin.replace(/^https?:\/\//i, ""),
      0.95,
    ),
    github: scalarField(
      linksInfo.github,
      linksInfo.github.replace(/^https?:\/\//i, ""),
      0.95,
    ),
    portfolio: scalarField(
      linksInfo.portfolio,
      linksInfo.portfolio.replace(/^https?:\/\//i, ""),
      0.9,
    ),
    links: typedLinks,
    summary: scalarField(summaryText, summaryText, 0.8),
    workAuthorization: null,
    skills,
    education: education ? [education] : [],
    projects,
    experience,
    achievements,
    certifications,
    publications,
    languages: [],
    interests: [],
    legacy: {
      degree: education?.degree || "",
      college: education?.institution || "",
      grad: education?.graduationYear || "",
      cgpa: education?.score || "",
      experience: experience
        .map((e) => [e.title, e.organization].filter(Boolean).join(" at "))
        .join("\n"),
      projects: projects.map((p) => p.name).join("\n"),
      achievements: achievements.map((a) => a.evidence).join("\n"),
      links: linksInfo.urls,
    },
  };
}

// Alias expected by some callers.
export function parseResumeSections(text = "") {
  const { sections, headerLines } = splitSections(normalizeResumeText(text));
  return { sections, headerLines, normalized: normalizeResumeText(text) };
}

export function normalizeText(text = "") {
  return normalizeResumeText(text);
}
