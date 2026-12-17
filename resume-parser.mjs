import { extractResumeText } from "./resume-extract.mjs";

const MAX_TEXT_CHARS = 120_000;

const SECTION_HEADINGS = [
  [
    "summary",
    /^(summary|professional summary|profile|objective|about me|career objective)$/i,
  ],
  [
    "education",
    /^(education|academic background|academics?|qualifications?)$/i,
  ],
  [
    "skills",
    /^(skills?|technical skills|core skills|key skills|technologies|skills? & tools|tools & technologies)$/i,
  ],
  [
    "experience",
    /^(experience|work experience|professional experience|internships?|work history|employment(?: history)?)$/i,
  ],
  [
    "projects",
    /^(projects?|personal projects|technical projects|academic projects|key projects|selected projects)$/i,
  ],
  [
    "achievements",
    /^(achievements?|awards?|honors?|honours?|accomplishments?)$/i,
  ],
  [
    "leadership",
    /^(leadership(?: & activities)?|leadership and activities|activities|extracurricular(?: activities)?|positions of responsibility|volunteering)$/i,
  ],
  ["certifications", /^(certifications?|licenses?|certificates?|courses?)$/i],
  ["links", /^(links?|profiles?|contact|contact information)$/i],
];

const SKILL_DICTIONARY = [
  "Python",
  "SQL",
  "Java",
  "JavaScript",
  "TypeScript",
  "C++",
  "C#",
  "C",
  "Go",
  "Rust",
  "Kotlin",
  "Swift",
  "PyTorch",
  "TensorFlow",
  "scikit-learn",
  "LightGBM",
  "XGBoost",
  "Transformers",
  "CNNs",
  "CNN",
  "NLP",
  "Computer Vision",
  "Machine Learning",
  "Deep Learning",
  "Generative AI",
  "LangChain",
  "LangGraph",
  "RAG",
  "FAISS",
  "ChromaDB",
  "Pinecone",
  "Ollama",
  "OpenAI",
  "Groq",
  "FastAPI",
  "Flask",
  "Django",
  "Next.js",
  "React",
  "Node.js",
  "Streamlit",
  "Docker",
  "Kubernetes",
  "GitHub Actions",
  "CI/CD",
  "MLflow",
  "Pandas",
  "NumPy",
  "OpenCV",
  "Matplotlib",
  "Seaborn",
  "Git",
  "Linux",
  "AWS",
  "GCP",
  "Azure",
  "PostgreSQL",
  "MySQL",
  "MongoDB",
  "Redis",
  "Kafka",
  "Spark",
  "Airflow",
  "Tableau",
  "Power BI",
  "Excel",
  "REST",
  "gRPC",
];

const DATE_RANGE_RE =
  /((?:\d{1,2}\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{4}|\b(?:19|20)\d{2}\b)\s*(?:–|—|-|to)\s*((?:\d{1,2}\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{4}|present|current|now|\b(?:19|20)\d{2}\b)/i;

const ROLE_WORDS =
  /\b(intern|internship|engineer|developer|programmer|analyst|scientist|researcher|manager|lead|associate|assistant|consultant|designer|architect|officer|fellow|trainee|specialist|coordinator|volunteer)\b/i;

const BULLET_RE = /^[•●▪◦*-]\s+/;

function normalizedLines(text) {
  return String(text)
    .replace(/\u0000/g, "")
    .replace(/\r/g, "\n")
    .split("\n")
    .flatMap((line) => line.split(/\s*\|\s*(?=\S)/))
    .map((line) =>
      line
        .replace(/[ \t]+/g, " ")
        .replace(/\u00a0/g, " ")
        .trim(),
    )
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

function headingFor(line) {
  const cleaned = String(line || "")
    .replace(/\s+/g, " ")
    .replace(/[\s:•*\-–—]+$/g, "")
    .trim();
  if (cleaned.length > 60 || /[.!?]/.test(cleaned)) return null;
  const lower = cleaned.toLowerCase();
  for (const [kind, pattern] of SECTION_HEADINGS)
    if (pattern.test(lower)) return kind;
  return null;
}

function splitSections(lines) {
  const sections = {};
  const headerLines = [];
  let current = null;
  for (const line of lines) {
    const heading = headingFor(line);
    if (heading) {
      current = heading;
      sections[current] ||= [];
      continue;
    }
    if (current) sections[current].push(line);
    else headerLines.push(line);
  }
  return { sections, headerLines };
}

function collectUrls(text) {
  const urls = [];
  const seen = new Set();
  const add = (value) => {
    const clean = String(value || "")
      .trim()
      .replace(/[.,;:)\]}'"]+$/g, "");
    if (!/^https?:\/\//i.test(clean)) return;
    const key = clean.toLowerCase().replace(/\/$/, "");
    if (seen.has(key)) return;
    seen.add(key);
    urls.push(clean);
  };
  const re = /https?:\/\/[^\s<>"')\]]+/gi;
  for (const match of String(text || "").matchAll(re)) add(match[0]);
  // Some PDFs/DOCX render link labels only ("LinkedIn", "GitHub", "Portfolio").
  const bare = String(text || "").match(
    /(?:www\.)?(?:linkedin\.com\/in\/[A-Za-z0-9_%./-]+|github\.com\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)?)/gi,
  );
  for (const match of bare || [])
    add(`https://${match.replace(/^https?:\/\//i, "")}`);
  return urls;
}

function classifyLinks(text) {
  const urls = collectUrls(text);
  const linkedin =
    urls.find((url) => /linkedin\.com\/in\//i.test(url)) ||
    urls.find((url) => /linkedin\.com/i.test(url)) ||
    "";
  const githubUrls = urls.filter((url) => /github\.com\//i.test(url));
  const github =
    githubUrls
      .map((url) => {
        const match = url.match(/github\.com\/([A-Za-z0-9_-]+)/i);
        return match ? `https://github.com/${match[1]}` : url;
      })
      .sort((a, b) => a.length - b.length)[0] || "";
  const portfolio =
    urls.find(
      (url) =>
        !/linkedin\.com|github\.com|mailto:/i.test(url) &&
        !/\.(?:png|jpe?g|gif|webp)(?:\?|$)/i.test(url),
    ) || "";
  return { urls, linkedin, github, portfolio };
}

function cleanLine(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/\s*[|•]\s*$/g, "")
    .trim();
}

function extractSkills(sections, fullText, lines) {
  const items = [];
  const seen = new Set();
  const add = (name, group = "General", quote = "") => {
    const cleaned = cleanLine(name)
      .replace(/^[-•*]\s*/, "")
      .replace(/[.;,]+$/g, "");
    if (!cleaned || cleaned.length > 60) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const safeQuote =
      quote && fullText.toLowerCase().includes(quote.toLowerCase())
        ? quote
        : cleaned;
    items.push({
      name: cleaned,
      group: group || "General",
      value: cleaned,
      quote: safeQuote.slice(0, 1000),
      confidence: 0.85,
      supported: true,
    });
  };
  const skillLines = sections.skills || [];
  for (const line of skillLines) {
    const match = line.match(/^([^:]{2,50}):\s*(.+)$/);
    const group = match ? match[1].trim() : "Skills";
    const body = match ? match[2] : line;
    for (const part of body.split(/[,;|•]/)) add(part, group, line);
  }
  for (const skill of SKILL_DICTIONARY) {
    const escaped = skill.replace(/[.+]/g, "\\$&").replace(/\s+/g, "\\s+");
    const caseSensitive = skill.length <= 2 || skill === "Go" || skill === "R";
    const re = new RegExp(
      `(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`,
      caseSensitive ? "" : "i",
    );
    if (re.test(fullText)) {
      const evidence = lines.find((line) => re.test(line)) || skill;
      add(skill, "General", evidence);
    }
  }
  return items;
}

function parseDateRange(text) {
  const match = String(text || "").match(DATE_RANGE_RE);
  if (!match) return null;
  return { raw: match[0], start: match[1], end: match[2] };
}

function stripDateRange(text) {
  return String(text || "")
    .replace(DATE_RANGE_RE, " ")
    .replace(
      /\(\s*(?:\d+\s*(?:weeks?|months?)|expected|ongoing|present)\s*\)/gi,
      " ",
    )
    .replace(/\s{2,}/g, " ")
    .replace(/[\s,;|–—-]+$/g, "")
    .trim();
}

function splitList(text) {
  return String(text || "")
    .split(/[,;|]/)
    .map((item) => cleanLine(item).replace(/^[-•*]\s*/, ""))
    .filter((item) => item && item.length <= 60);
}

function looksLikeStack(text) {
  const value = String(text || "");
  if (/[.!?]$/.test(value) && value.split(/\s+/).length > 8) return false;
  if (!/[,;|]/.test(value)) return false;
  const parts = splitList(value);
  if (parts.length < 2) return false;
  const techHits = parts.filter((part) =>
    /^(python|sql|java|javascript|typescript|pytorch|tensorflow|fastapi|next\.?js|react|docker|kubernetes|langchain|langgraph|rag|chromadb|ollama|groq|lightgbm|opencv|pandas|numpy|matplotlib|seaborn|mlflow|postgresql|redis|kafka|git|linux|streamlit|zotero api|arxiv api|transformers|cnns|nlp|aws|gcp|azure)$/i.test(
      part,
    ),
  ).length;
  return techHits >= Math.max(1, Math.floor(parts.length / 3));
}

function shouldStartNewProjectEntry(raw, lastBullet) {
  const line = cleanLine(raw);
  if (!line) return false;
  if (/[–—]\s|\s[–—]\s|\s\|\s|\s-\s/.test(line) && line.length <= 140)
    return true;
  const previous = cleanLine(lastBullet?.text || "");
  if (/[.!?)]$/.test(previous) && /^[A-Z0-9]/.test(line) && line.length <= 90)
    return true;
  return false;
}

function shouldStartNewExperienceEntry(raw, lastBullet) {
  const line = cleanLine(raw);
  if (!line) return false;
  if (parseDateRange(line) && ROLE_WORDS.test(line)) return true;
  if (ROLE_WORDS.test(line) && /[–—|@]| at /i.test(line) && line.length <= 160)
    return true;
  const previous = cleanLine(lastBullet?.text || "");
  if (
    /[.!?)]$/.test(previous) &&
    /[–—|@]| at /i.test(line) &&
    line.length <= 160
  )
    return true;
  return false;
}

function parseEntrySection(lines = [], kind = "projects") {
  const entries = [];
  let current = null;
  let lastBullet = null;
  const startEntry = (header) => {
    current = {
      header: cleanLine(header),
      metaLines: [],
      stack: [],
      summary: "",
      bullets: [],
      hasBullets: false,
    };
    entries.push(current);
    lastBullet = null;
  };
  for (const raw of lines) {
    const line = cleanLine(raw);
    if (!line) continue;
    if (BULLET_RE.test(raw) || /^[•●▪◦]/.test(line)) {
      const text = line.replace(/^[•●▪◦*-]\s*/, "").trim();
      if (!current) startEntry(text);
      current.bullets.push({ text, quote: text });
      lastBullet = current.bullets[current.bullets.length - 1];
      current.hasBullets = true;
      continue;
    }
    if (!current) {
      startEntry(line);
      continue;
    }
    if (!current.hasBullets) {
      if (
        kind === "projects" &&
        !current.stack.length &&
        looksLikeStack(line)
      ) {
        current.stack = splitList(line);
        current.metaLines.push(line);
      } else if (!current.summary) {
        current.summary = line;
        current.metaLines.push(line);
      } else {
        current.summary = `${current.summary} ${line}`.trim();
        current.metaLines.push(line);
      }
      continue;
    }
    const startsNew =
      kind === "experience"
        ? shouldStartNewExperienceEntry(line, lastBullet)
        : shouldStartNewProjectEntry(line, lastBullet);
    if (startsNew) {
      startEntry(line);
      continue;
    }
    if (lastBullet) {
      lastBullet.text = `${lastBullet.text} ${line}`
        .replace(/\s+/g, " ")
        .trim();
      lastBullet.quote = lastBullet.text;
    } else {
      current.summary = `${current.summary} ${line}`.trim();
    }
  }
  return entries.map((entry) =>
    kind === "experience" ? finalizeExperience(entry) : finalizeProject(entry),
  );
}

function finalizeExperience(entry) {
  const header = entry.header || "";
  const date = parseDateRange([header, ...entry.metaLines].join(" "));
  const withoutDates = stripDateRange(header);
  let title = withoutDates;
  let organization = "";
  const split = withoutDates.match(
    /^(.+?)\s*(?:–|—|\s-\s|\||@|\bat\b)\s*(.+)$/i,
  );
  if (split) {
    title = cleanLine(split[1]);
    organization = cleanLine(split[2]);
  }
  // Remove trailing date fragments leaked into the organization.
  organization = stripDateRange(organization);
  const summary = entry.summary || "";
  const bullets =
    entry.bullets.length > 0
      ? entry.bullets
      : summary
        ? [{ text: summary, quote: summary }]
        : [];
  const fullText = [
    [title, organization].filter(Boolean).join(" at "),
    summary,
    ...bullets.map((bullet) => bullet.text),
    date?.raw || "",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    organization: organization.slice(0, 300),
    title: (title || header).slice(0, 300),
    summary: (summary || title || header).slice(0, 1200),
    bullets: bullets.map((bullet) => ({
      text: bullet.text.slice(0, 1200),
      quote: bullet.quote.slice(0, 1000),
    })),
    links: [],
    value: fullText,
    quote: header.slice(0, 1000),
    confidence: 0.85,
    supported: true,
  };
}

function repoLinkForProject(project, githubUrls) {
  const text = `${project.name || ""} ${project.summary || ""}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!text) return "";
  const tokens = text.split(/\s+/).filter((token) => token.length >= 4);
  for (const url of githubUrls || []) {
    const path = String(url)
      .replace(/^https?:\/\/github\.com\//i, "")
      .replace(/\/+$/, "");
    if (!path || !path.includes("/")) continue;
    const repo = path.split("/")[1] || "";
    const repoText = repo
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    const repoTokens = repoText.split(/\s+/).filter(Boolean);
    if (
      tokens.some(
        (token) =>
          repoText.includes(token) ||
          repoTokens.some(
            (repoToken) =>
              repoToken.startsWith(token.slice(0, 5)) ||
              token.startsWith(repoToken.slice(0, 5)),
          ),
      )
    )
      return url;
  }
  return "";
}

function finalizeProject(entry, githubUrls = []) {
  let header = cleanLine(entry.header || "");
  header = header
    .replace(/\s*(?:code\s*:\s*)?(?:github|link|repo|repository)\s*$/i, "")
    .replace(/\s*[–—|-]\s*$/g, "")
    .trim();
  let name = header;
  let subtitle = "";
  const split = header.match(/^(.+?)\s*(?:–|—|\s-\s|\s\|\s)\s*(.+)$/);
  if (split) {
    name = cleanLine(split[1]);
    subtitle = cleanLine(split[2]);
  }
  name = name.replace(/\s*(?:code\s*:\s*)?github\s*$/i, "").trim();
  const summary = entry.summary || subtitle || name;
  const project = {
    name: (name || header).slice(0, 300),
    summary: summary.slice(0, 1200),
    stack: entry.stack || [],
    bullets: entry.bullets.map((bullet) => ({
      text: bullet.text.slice(0, 1200),
      quote: bullet.quote.slice(0, 1000),
    })),
    links: [],
    value: [
      name,
      subtitle,
      (entry.stack || []).join(", "),
      summary,
      ...entry.bullets.map((bullet) => bullet.text),
    ]
      .filter(Boolean)
      .join("\n"),
    quote: (entry.header || name).slice(0, 1000),
    confidence: 0.85,
    supported: true,
  };
  const link = repoLinkForProject(project, githubUrls);
  if (link) project.links.push(link);
  return project;
}

function parseEducation(sectionLines, fullText) {
  const lines = sectionLines || [];
  if (!lines.length) return null;
  const institutionLine = lines.find((line) =>
    /\b(college|university|institute|school|academy)\b/i.test(line),
  );
  const degreeLine = lines.find((line) =>
    /\b(B\.?\s?E\.?|B\.?\s?Tech|Bachelor(?:'s)?|M\.?\s?Tech|M\.?\s?S\.?|Master(?:'s)?|MCA|BCA|Ph\.?\s?D|Diploma)\b/i.test(
      line,
    ),
  );
  const combined = lines.join(" ");
  const range = combined.match(/\b(20\d{2})\s*(?:–|—|-|to)\s*(20\d{2})\b/);
  const gradYear =
    range?.[2] ||
    combined.match(
      /\b(?:expected|graduat(?:e|ion)|class of|passing out)[^\d]{0,20}(20\d{2})\b/i,
    )?.[1] ||
    combined.match(/\b(20\d{2})\b/)?.[1] ||
    "";
  const scoreMatch = combined.match(
    /\b(?:CGPA|GPA|CPI)\s*[:=-]?\s*(\d{1,2}(?:\.\d{1,2})?\s*(?:\/\s*\d{1,2}(?:\.\d{1,2})?)?)/i,
  );
  const university =
    combined.match(/affiliated\s+to\s+([^)]+)/i)?.[1]?.trim() || "";
  const institution = institutionLine
    ? cleanLine(
        stripDateRange(
          institutionLine
            .replace(/\([^)]*affiliated[^)]*\)/gi, " ")
            .replace(/\((?:expected|ongoing|present)\)/gi, " "),
        ).replace(/[,(]\s*$/, ""),
      )
    : "";
  const degree = degreeLine
    ? cleanLine(
        degreeLine
          .replace(/\b(?:CGPA|GPA|CPI)\b.*$/i, "")
          .replace(DATE_RANGE_RE, " ")
          .replace(/[|,;]+$/g, ""),
      )
    : "";
  const cleanInstitution = institution.replace(/[,;|]+$/g, "").trim();
  const quote = degreeLine || institutionLine || lines[0];
  const supported = String(fullText)
    .toLowerCase()
    .includes(
      String(quote || "")
        .toLowerCase()
        .slice(0, 30),
    );
  return {
    degree: degree.slice(0, 300),
    institution: cleanInstitution.slice(0, 300),
    university: university.slice(0, 300) || cleanInstitution.slice(0, 300),
    graduationYear: String(gradYear || "").slice(0, 20),
    score: String(scoreMatch?.[1] || "")
      .replace(/\s+/g, "")
      .slice(0, 40),
    value: [degree, cleanInstitution].filter(Boolean).join(" · "),
    quote: String(quote || "").slice(0, 1000),
    confidence: supported ? 0.85 : 0.5,
    supported,
  };
}

function parseAchievements(sectionLines, extraLines = []) {
  const items = [];
  const seen = new Set();
  const push = (text, sourceLine) => {
    const clean = cleanLine(text);
    if (clean.length < 3) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      name: clean.slice(0, 120),
      evidence: clean.slice(0, 1200),
      value: clean.slice(0, 1200),
      quote: String(sourceLine || clean).slice(0, 1000),
      confidence: 0.85,
      supported: true,
    });
  };
  for (const line of sectionLines || []) {
    const body = line.replace(BULLET_RE, "").trim();
    if (!body) continue;
    const parts = body
      .split(/\s*\|\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 1) for (const part of parts) push(part, line);
    else push(body, line);
  }
  for (const line of extraLines || []) {
    const body = cleanLine(line.replace(BULLET_RE, ""));
    if (body.length < 5) continue;
    push(body, line);
  }
  return items;
}

function parseCertifications(sectionLines) {
  const items = [];
  const seen = new Set();
  for (const line of sectionLines || []) {
    const body = cleanLine(line.replace(BULLET_RE, ""));
    if (!body) continue;
    const key = body.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const split = body.match(/^(.+?)\s*(?:–|—|\s-\s|\bby\b|\|)\s*(.+)$/i);
    items.push({
      name: cleanLine(split ? split[1] : body).slice(0, 300),
      issuer: cleanLine(split ? split[2] : "").slice(0, 300),
      value: body.slice(0, 300),
      quote: line.slice(0, 1000),
      confidence: 0.8,
      supported: true,
    });
  }
  return items;
}

function field(value, quote, confidence = 0.85) {
  const clean = String(value || "").trim();
  if (!clean) return null;
  return {
    value: clean.slice(0, 4000),
    quote: String(quote || clean).slice(0, 1000),
    confidence,
    supported: true,
  };
}

export function extractStructuredFallback(text) {
  const lines = normalizedLines(text);
  const fullText = lines.join("\n");
  const { sections, headerLines } = splitSections(lines);
  const allText = fullText;
  const links = classifyLinks(allText);

  const nameLine = lines.find(
    (line) =>
      line.length <= 70 &&
      !/@|https?:\/\/|\d{3}/.test(line) &&
      !/^(resume|curriculum vitae|profile|contact)$/i.test(line) &&
      !headingFor(line),
  );
  const email =
    allText.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i)?.[0] || "";
  const phone =
    allText.match(
      /(?:\+\s?\d{1,3}[\s().-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{3,5}(?:\s?\d{2,4})?/,
    )?.[0] || "";
  const summaryText = (sections.summary || []).join(" ").trim() || "";
  const skills = extractSkills(sections, allText, lines);
  const education = parseEducation(sections.education, allText);
  const githubUrls = links.urls.filter((url) => /github\.com\//i.test(url));
  const experiences = parseEntrySection(
    sections.experience || [],
    "experience",
  );
  const projects = parseEntrySection(sections.projects || [], "projects").map(
    (project) => {
      const link = repoLinkForProject(project, githubUrls);
      return link && !project.links.includes(link)
        ? { ...project, links: [...project.links, link] }
        : project;
    },
  );
  const achievements = parseAchievements(
    sections.achievements || [],
    sections.leadership || [],
  );
  const certifications = parseCertifications(sections.certifications || []);

  const experienceText = experiences
    .map((item) =>
      [
        [item.title, item.organization].filter(Boolean).join(" at "),
        item.summary,
        ...item.bullets.map((bullet) => bullet.text),
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
  const projectsText = projects
    .map((item) =>
      [
        item.name,
        item.stack?.length ? item.stack.join(", ") : "",
        item.summary,
        ...item.bullets.map((bullet) => bullet.text),
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
  const achievementsText = achievements.map((item) => item.evidence).join("\n");

  const headerQuote = nameLine || headerLines[0] || lines[0] || "";
  return {
    extractedAt: new Date().toISOString(),
    fullName: field(nameLine || "", headerQuote, 0.75),
    email: field(email, email, 0.95),
    phone: field(phone.replace(/\s+/g, " ").trim(), phone, 0.8),
    linkedin: field(links.linkedin, links.linkedin, 0.95),
    github: field(links.github, links.github, 0.95),
    portfolio: field(links.portfolio, links.portfolio, 0.9),
    summary: field(summaryText, summaryText, 0.8),
    workAuthorization: null,
    skills,
    education: education ? [education] : [],
    projects,
    experience: experiences,
    achievements,
    certifications,
    legacy: {
      degree: education?.degree || "",
      college: education?.institution || "",
      grad: education?.graduationYear || "",
      cgpa: education?.score || "",
      experience: experienceText,
      projects: projectsText,
      achievements: achievementsText,
      links: links.urls,
    },
  };
}

export function extractFactsFromText(text) {
  return extractCandidates(text);
}

function extractCandidates(text) {
  const lines = normalizedLines(text);
  const fullText = lines.join("\n");
  const facts = [];
  const structured = extractStructuredFallback(text);
  const pushField = (key, label, item, confidence) => {
    if (item?.value)
      facts.push(candidate(key, label, item.value, item.quote, confidence));
  };
  pushField("fullname", "Name", structured.fullName, "low");
  pushField("email", "Email", structured.email, "high");
  pushField("phone", "Phone", structured.phone, "medium");
  pushField("linkedin", "LinkedIn", structured.linkedin, "high");
  pushField("github", "GitHub", structured.github, "high");
  pushField("portfolio", "Portfolio", structured.portfolio, "medium");
  if (structured.summary?.value)
    facts.push(
      candidate(
        "summary",
        "Summary",
        structured.summary.value,
        structured.summary.quote,
      ),
    );
  const education = structured.education?.[0];
  if (education) {
    if (education.degree)
      facts.push(
        candidate(
          "degree",
          "Degree / program",
          education.degree,
          education.quote,
        ),
      );
    if (education.institution)
      facts.push(
        candidate("college", "College", education.institution, education.quote),
      );
    if (education.graduationYear)
      facts.push(
        candidate(
          "grad",
          "Graduation year",
          education.graduationYear,
          education.quote,
        ),
      );
    if (education.score)
      facts.push(
        candidate("cgpa", "CGPA / GPA", education.score, education.quote),
      );
  }
  if (structured.skills?.length) {
    const evidence =
      (structured.skills.find((skill) => skill.quote) || {}).quote ||
      lines.find((line) =>
        /\b(skills?|technologies|technical stack|tools)\b/i.test(line),
      ) ||
      `Matched resume text: ${structured.skills.map((skill) => skill.name).join(", ")}`;
    facts.push(
      candidate(
        "skills",
        "Skills found in resume",
        structured.skills.map((skill) => skill.name).join(", "),
        evidence,
      ),
    );
  }
  if (structured.experience?.length) {
    const value = structured.experience
      .map((item) =>
        [
          [item.title, item.organization].filter(Boolean).join(" at "),
          item.summary,
          ...(item.bullets || []).map((bullet) => bullet.text),
        ]
          .filter(Boolean)
          .join("\n"),
      )
      .join("\n\n");
    facts.push(
      candidate(
        "experience",
        "Experience and internships",
        value,
        structured.experience[0].quote,
      ),
    );
  }
  if (structured.projects?.length) {
    const value = structured.projects
      .map((item) =>
        [
          item.name,
          item.stack?.length ? item.stack.join(", ") : "",
          item.summary,
          ...(item.bullets || []).map((bullet) => bullet.text),
        ]
          .filter(Boolean)
          .join("\n"),
      )
      .join("\n\n");
    facts.push(
      candidate("projects", "Projects", value, structured.projects[0].quote),
    );
  }
  if (structured.achievements?.length) {
    facts.push(
      candidate(
        "achievements",
        "Achievements",
        structured.achievements.map((item) => item.evidence).join("\n"),
        structured.achievements[0].quote,
      ),
    );
  }
  if (structured.certifications?.length) {
    facts.push(
      candidate(
        "certifications",
        "Certifications",
        structured.certifications.map((item) => item.name).join(", "),
        structured.certifications[0].quote,
      ),
    );
  }
  // Keep a fallback for short resumes without headings.
  if (!structured.skills?.length) {
    const skillLine = lines.find((line) =>
      /\b(skills?|technologies)\b/i.test(line),
    );
    if (skillLine) {
      const value = skillLine
        .replace(/^[^:]+:\s*/, "")
        .split(/[,;|]/)
        .map((item) => item.trim())
        .filter(Boolean)
        .join(", ");
      facts.push(
        candidate("skills", "Skills found in resume", value, skillLine),
      );
    }
  }
  void fullText;
  return facts.filter(Boolean);
}

/** Extract a short list of editable candidate facts entirely in the local Node process. */
export async function extractResumeFacts({ bytes, mediaType }) {
  let text;
  try {
    const extracted = await extractResumeText({ bytes, mediaType });
    text = extracted.text;
  } catch (error) {
    if (/Unsupported resume file type/i.test(String(error?.message || "")))
      throw new TypeError("Only PDF and DOCX resumes can be analyzed.");
    throw error;
  }
  if (text == null)
    throw new TypeError("Only PDF and DOCX resumes can be analyzed.");
  text = String(text).slice(0, MAX_TEXT_CHARS);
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
