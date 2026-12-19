// Adapted from career-ops (https://github.com/career-ops-hq/career-ops, MIT, Copyright (c) Santiago Fernandez de Valderrama) and ai-job-search (https://github.com/ai-job-search-dev/ai-job-search, MIT, Copyright (c) Mads Lorentzen and contributors). See NOTICE.md and docs/ATTRIBUTION.md.

export function parseLinkedInCsv(csv = "") {
  const lines = String(csv || "")
    .replace(/\r/g, "")
    .split("\n");
  const headerIndex = lines.findIndex(
    (line) => /first name/i.test(line) && /company/i.test(line),
  );
  if (headerIndex < 0) return [];
  const parseLine = (line) => {
    const cells = [];
    let current = "";
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else quoted = !quoted;
      } else if (ch === "," && !quoted) {
        cells.push(current);
        current = "";
      } else current += ch;
    }
    cells.push(current);
    return cells.map((cell) => cell.trim());
  };
  const header = parseLine(lines[headerIndex]).map((cell) =>
    cell.toLowerCase(),
  );
  const index = (name) => header.findIndex((cell) => cell === name);
  const rows = [];
  for (const line of lines.slice(headerIndex + 1)) {
    if (!line.trim()) continue;
    const cells = parseLine(line);
    const get = (name) => cells[index(name)] || "";
    const row = {
      firstName: get("first name"),
      lastName: get("last name"),
      company: get("company"),
      position: get("position"),
      connectedOn: get("connected on"),
    };
    if (row.firstName || row.company) rows.push(row);
  }
  return rows;
}

function normalizeCompany(value = "") {
  return String(value)
    .toLowerCase()
    .replace(
      /\b(technologies|technology|tech|labs|solutions|services|india|pvt|private|ltd|limited|inc|llc|corp|corporation|company)\b/g,
      " ",
    )
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Match imported connections to target companies/jobs. Never messages anyone. */
export function matchConnections({
  connections = [],
  companies = [],
  jobs = [],
} = {}) {
  const targets = [
    ...new Set(
      [
        ...companies.map((item) =>
          typeof item === "string" ? item : item.company || item.name || "",
        ),
        ...jobs.map((job) => job.company || ""),
      ].filter(Boolean),
    ),
  ];
  const results = [];
  for (const target of targets) {
    const normalized = normalizeCompany(target);
    if (!normalized) continue;
    const people = connections.filter((person) => {
      const company = normalizeCompany(person.company);
      if (!company) return false;
      return (
        company === normalized ||
        company.includes(normalized) ||
        normalized.includes(company)
      );
    });
    if (people.length)
      results.push({
        company: target,
        count: people.length,
        people: people.map((person) => ({
          name: `${person.firstName} ${person.lastName}`.trim(),
          position: person.position,
          connectedOn: person.connectedOn,
        })),
        message: `You know ${people.length} ${people.length === 1 ? "person" : "people"} at ${target}`,
        autoMessage: false,
      });
  }
  return results;
}

/** Outreach drafts: draft-only, grounded in confirmed facts. */
export function draftOutreach({
  kind = "referral",
  contact = {},
  job = {},
  profile = {},
} = {}) {
  const name = contact.name || "there";
  const company = job.company || "your company";
  const role = job.title || "the role";
  const skills =
    (profile.skills || []).slice(0, 3).join(", ") || "my background";
  const templates = {
    referral: `Hi ${name},\n\nI saw the ${role} opening at ${company} and I am applying. My background in ${skills} lines up with the role. Would you be comfortable referring me or sharing a quick pointer?\n\nThanks,\n${profile.name || ""}`,
    recruiter: `Hi ${name},\n\nThanks for reaching out about the ${role} role at ${company}. I am interested and would like to learn more about the team and scope. My experience includes ${skills}.\n\nBest,\n${profile.name || ""}`,
    founder: `Hi ${name},\n\nI have been following ${company} and noticed the ${role} opening. I work with ${skills} and would love to help with the problems the role owns. Open to a short chat?\n\nBest,\n${profile.name || ""}`,
    follow_up: `Hi ${name},\n\nFollowing up on my application for the ${role} role at ${company}. I remain interested and am happy to share anything else useful.\n\nThanks,\n${profile.name || ""}`,
  };
  return {
    kind,
    draftOnly: true,
    sent: false,
    requiresApproval: true,
    subject: `${kind === "follow_up" ? "Following up" : "Interest in"} ${role} at ${company}`,
    body: templates[kind] || templates.referral,
  };
}

/** Gambit lane: evidenced need from owner-approved public pages -> draft pitch + CV + letter. */
export function gambitLane({
  company = "",
  role = "",
  publicPages = [],
  profile = {},
} = {}) {
  const evidence = publicPages
    .filter((page) => page && page.url && page.text)
    .map((page) => ({
      url: page.url,
      need:
        String(page.text)
          .split(/\r?\n/)
          .find((line) =>
            /\b(need|hiring|building|launch|scale|problem|challenge)\b/i.test(
              line,
            ),
          )
          ?.trim()
          .slice(0, 200) || String(page.text).slice(0, 160),
    }));
  const skills = (profile.skills || []).slice(0, 4).join(", ");
  return {
    company,
    role,
    draftOnly: true,
    requiresApproval: true,
    evidence,
    pitch: `I noticed ${company} is working on: ${evidence.map((item) => item.need).join("; ") || "public roadmap items"}. I can help as ${role || "an engineer"} with ${skills}.`,
    cv: {
      family: "default",
      highlights: (profile.experience || []).slice(0, 3),
    },
    coverLetter: `Hi ${company} team,\n\nI have been following your public updates${evidence.length ? ` (${evidence.map((item) => item.url).join(", ")})` : ""}. ${evidence.length ? `The need around "${evidence[0].need}" stood out to me.` : ""} My work with ${skills} could help here. I would welcome a conversation about the ${role || "role"}.\n\nBest,\n${profile.name || ""}`,
  };
}

/** Interview suite: stage prep, time-blocked plan, practice feedback, debrief, red flags. */
export function interviewPrepPlan({
  stage = "technical",
  job = {},
  profile: _profile = {},
  now = new Date(),
} = {}) {
  const blocks = {
    screen: [
      "Research the company and role (20 min)",
      "Prepare 3 grounded stories from the story bank (25 min)",
      "Practice the 'tell me about yourself' answer (15 min)",
    ],
    technical: [
      "Review core skills from the JD (40 min)",
      "Solve 2 timed problems aloud (50 min)",
      "Prepare questions about the team and codebase (15 min)",
    ],
    system_design: [
      "Review scalability basics (30 min)",
      "Walk through one project architecture from the profile (30 min)",
      "Practice trade-off explanations (30 min)",
    ],
    hr: [
      "Prepare salary expectations with the pay floor (20 min)",
      "Prepare notice period and work authorization answers (15 min)",
      "Prepare 3 questions for the recruiter (10 min)",
    ],
    manager: [
      "Prepare leadership stories with evidence (30 min)",
      "Prepare questions about team goals (20 min)",
    ],
  };
  const plan = (blocks[stage] || blocks.technical).map((task, index) => ({
    order: index + 1,
    task,
    startOffsetMinutes: index * 45,
    durationMinutes: 45,
  }));
  return {
    stage,
    jobId: job.id || null,
    company: job.company || "",
    role: job.title || "",
    plan,
    totalMinutes: plan.length * 45,
    generatedAt: now.toISOString(),
    groundedInProfile: true,
  };
}

export function evaluatePractice({
  question = "",
  answer = "",
  job = {},
  profile = {},
} = {}) {
  const text = String(answer || "");
  const feedback = [];
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < 40)
    feedback.push(
      "Add more detail: aim for 60-120 words with a concrete example.",
    );
  if (!/\b(i|my|we)\b/i.test(text))
    feedback.push("Use first person and say what you personally did.");
  if (!/\d/.test(text))
    feedback.push("Add a verified number from your story bank if one exists.");
  const jd = `${job.title || ""} ${job.description || ""}`.toLowerCase();
  const overlap = (profile.skills || []).filter(
    (skill) =>
      text.toLowerCase().includes(String(skill).toLowerCase()) &&
      jd.includes(String(skill).toLowerCase()),
  );
  if (!overlap.length && jd)
    feedback.push(
      "Mention a skill from the JD that you have confirmed in your profile.",
    );
  return {
    question,
    words,
    score: Math.max(0, 100 - feedback.length * 15),
    feedback,
    matchedSkills: overlap,
  };
}

export function interviewDebrief({ interview = {}, notes = "" } = {}) {
  const text = String(notes || "");
  return {
    interviewId: interview.id || null,
    stage: interview.stage || "unknown",
    notes: text,
    wentWell: /went well|good|strong|clear/i.test(text)
      ? "Captured positive signals in notes."
      : "Add what went well.",
    improve: /stuck|unclear|missed|nervous/i.test(text)
      ? "Review the weak area and practice one more answer."
      : "Note one area to sharpen.",
    nextStep: /next round|follow up|recruiter/i.test(text)
      ? "Send a short thank-you note (draft only)."
      : "Wait for the recruiter update and set a follow-up reminder.",
    createdAt: new Date().toISOString(),
  };
}

export function companyRedFlags({ company = "", publicSources = [] } = {}) {
  const flags = [];
  const text = publicSources
    .map((item) => (typeof item === "string" ? item : item.text || ""))
    .join("\n");
  if (/\b(layoffs?|lay off|redundanc)/i.test(text))
    flags.push({ type: "layoffs", detail: "Public sources mention layoffs." });
  if (/\b(unpaid|no salary|equity only|deferred salary)\b/i.test(text))
    flags.push({
      type: "unpaid",
      detail: "Public sources mention unpaid or deferred pay.",
    });
  if (/\b(overtime|burnout|toxic|attrition)\b/i.test(text))
    flags.push({
      type: "culture",
      detail: "Public sources mention culture concerns.",
    });
  if (/\b(lawsuit|investigation|fraud|non[- ]compliance)\b/i.test(text))
    flags.push({
      type: "legal",
      detail: "Public sources mention legal or compliance issues.",
    });
  return {
    company,
    flags,
    sourcesReviewed: publicSources.length,
    advisoryOnly: true,
  };
}

/** Offer tools: clause walk, salary gap, total comp, negotiation draft. Not legal advice. */
export function walkOfferClauses({ offerText = "" } = {}) {
  const text = String(offerText || "");
  const clauses = [
    {
      name: "base_salary",
      pattern: /\b(base salary|fixed pay|ctc|annual salary)\b/i,
    },
    {
      name: "variable_pay",
      pattern: /\b(bonus|variable|incentive|commission)\b/i,
    },
    { name: "equity", pattern: /\b(esop|equity|stock options|rsu)\b/i },
    { name: "joining_bonus", pattern: /\b(joining bonus|sign[- ]on)\b/i },
    { name: "notice_period", pattern: /\bnotice period\b/i },
    { name: "probation", pattern: /\bprobation\b/i },
    { name: "bond", pattern: /\b(bond|service agreement|minimum service)\b/i },
    { name: "non_compete", pattern: /\b(non[- ]compete|non[- ]solicit)\b/i },
    { name: "clawback", pattern: /\b(clawback|recovery|repay)\b/i },
    {
      name: "work_location",
      pattern: /\b(remote|hybrid|work from office|relocation)\b/i,
    },
  ];
  return {
    disclaimer:
      "Not legal advice. Review with a qualified professional before signing.",
    clauses: clauses.map((clause) => ({
      name: clause.name,
      present: clause.pattern.test(text),
    })),
    missing: clauses
      .filter((clause) => !clause.pattern.test(text))
      .map((clause) => clause.name),
  };
}

export function salaryGap({ offerCtc = 0, floor = 0, currency = "INR" } = {}) {
  const gap = Number(offerCtc) - Number(floor);
  return {
    currency,
    offerCtc: Number(offerCtc),
    floor: Number(floor),
    gap,
    percent: floor ? Math.round((gap / floor) * 100) : 0,
    status: gap >= 0 ? "meets_floor" : "below_floor",
  };
}

export function totalComp({
  base = 0,
  bonus = 0,
  equity = 0,
  joiningBonus = 0,
  currency = "INR",
} = {}) {
  const total =
    Number(base) + Number(bonus) + Number(equity) + Number(joiningBonus);
  return {
    currency,
    base: Number(base),
    bonus: Number(bonus),
    equity: Number(equity),
    joiningBonus: Number(joiningBonus),
    total,
  };
}

export function negotiationDraft({
  company = "",
  role = "",
  offer = {},
  target = 0,
  currency = "INR",
  profile = {},
} = {}) {
  return {
    draftOnly: true,
    sent: false,
    requiresApproval: true,
    subject: `Offer discussion: ${role} at ${company}`,
    body: `Hi,\n\nThank you for the offer for ${role} at ${company}. I am excited about the team. Based on my confirmed experience and the market range, I would like to discuss a base of ${currency} ${Number(target).toLocaleString("en-IN")} (current offer: ${currency} ${Number(offer.base || offer.ctc || 0).toLocaleString("en-IN")}). I am confident I can contribute quickly.\n\nBest,\n${profile.name || ""}`,
  };
}

/** Upskill: skill-gap heatmap from tracked/ranked jobs + study plan blocks. */
export function upskillHeatmap({ jobs = [], profile = {} } = {}) {
  const known = new Set(
    (profile.skills || []).map((skill) => String(skill).toLowerCase()),
  );
  const counts = new Map();
  for (const job of jobs) {
    const text = `${job.title || ""} ${job.description || ""}`.toLowerCase();
    for (const skill of [
      "python",
      "java",
      "javascript",
      "typescript",
      "react",
      "node",
      "sql",
      "docker",
      "kubernetes",
      "aws",
      "fastapi",
      "django",
      "spring",
      "pytorch",
      "machine learning",
      "system design",
      "dsa",
      "go",
      "rust",
      "c++",
    ]) {
      if (text.includes(skill)) counts.set(skill, (counts.get(skill) || 0) + 1);
    }
  }
  const total = jobs.length || 1;
  const heatmap = [...counts.entries()]
    .map(([skill, count]) => ({
      skill,
      jobs: count,
      demandPercent: Math.round((count / total) * 100),
      have: known.has(skill),
      gap: !known.has(skill),
      heat:
        count / total >= 0.5 ? "hot" : count / total >= 0.25 ? "warm" : "low",
    }))
    .sort((a, b) => b.jobs - a.jobs);
  const studyPlan = heatmap
    .filter(
      (item) => item.gap && item.jobs >= Math.max(2, Math.ceil(total * 0.2)),
    )
    .slice(0, 4)
    .map((item, index) => ({
      skill: item.skill,
      week: index + 1,
      blocks: [
        { day: "Mon", minutes: 45, task: `Learn ${item.skill} basics` },
        {
          day: "Wed",
          minutes: 45,
          task: `Build a small ${item.skill} exercise`,
        },
        {
          day: "Sat",
          minutes: 60,
          task: `Add ${item.skill} evidence to a project or story`,
        },
      ],
    }));
  return { heatmap, studyPlan, totalJobs: jobs.length };
}
