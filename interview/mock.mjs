export const MOCK_DIFFICULTIES = ["easy", "medium", "hard"];
export const RUBRIC = [
  { key: "clarity", label: "Clear structure and communication" },
  { key: "correctness", label: "Technical correctness" },
  { key: "depth", label: "Depth and trade-offs" },
  { key: "examples", label: "Concrete examples" },
];

const ROUND_BANK = {
  recruiter: [
    "Tell me about yourself and why this role.",
    "What are you looking for in your next team?",
  ],
  coding: [
    "Given an array of integers, return indices of two numbers that add to a target. Explain complexity.",
    "Design a function to validate and normalize incoming records. What edge cases do you test?",
  ],
  system_ml: [
    "Design a job-matching service. Explain data flow, storage and failure handling.",
    "How would you evaluate a ranking model online and offline?",
  ],
  hr: [
    "Describe a time you received hard feedback.",
    "How do you prioritise when two deadlines collide?",
  ],
};

const WEAK_TOPIC_HINTS = {
  complexity: /complexity|o\(|time|space|big-o/i,
  testing: /test|edge case|assert/i,
  "trade-off": /trade-?off|versus|instead|cost|latency/i,
  example: /\bfor example|\bi built|\bproject\b|\bi led|\bi built\b/i,
};

export function mockQuestions({
  round = "coding",
  difficulty = "medium",
  count = 3,
  model = null,
} = {}) {
  if (typeof model === "function") {
    return Promise.resolve(
      model({ task: "mock_question", round, difficulty }),
    ).then((result) =>
      Array.isArray(result?.questions) && result.questions.length
        ? result.questions.map(String).slice(0, count)
        : (ROUND_BANK[round] || ROUND_BANK.coding).slice(0, count),
    );
  }
  return Promise.resolve(
    (ROUND_BANK[round] || ROUND_BANK.coding).slice(0, count),
  );
}

export function startMockInterview({
  data = {},
  role = "Backend Engineer",
  round = "coding",
  difficulty = "medium",
  question = null,
  now = new Date(),
} = {}) {
  if (!data.mockInterviews) data.mockInterviews = [];
  const session = {
    id: `mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    role,
    round,
    difficulty: MOCK_DIFFICULTIES.includes(difficulty) ? difficulty : "medium",
    createdAt: now.toISOString(),
    answers: [],
    weakTopics: [],
    nextReaskAt: null,
  };
  if (question) session.question = question;
  data.mockInterviews.push(session);
  return session;
}

/**
 * Heuristic scoring helper used when no model grader is supplied.
 * Returns scores 0-5 per rubric dimension, total 0-100 and feedback.
 */
export function heuristicScoreAnswer({
  answer = "",
  question = "",
  round = "coding",
} = {}) {
  const text = String(answer || "");
  const words = text.trim().split(/\s+/).filter(Boolean);
  const scores = {
    clarity: words.length >= 25 ? 4 : words.length >= 12 ? 3 : 1,
    correctness:
      round === "coding"
        ? /o\(|complexity|edge case|loop|hash|array/i.test(text)
          ? 4
          : 2
        : /because|therefore|first|then/i.test(text)
          ? 4
          : 2,
    depth: /trade-?off|instead|however|latency|memory|fail/i.test(text) ? 4 : 2,
    examples: /\bfor example|\bi built|\bproject\b|\bwhen\b/i.test(text)
      ? 4
      : 2,
  };
  const total = Math.round(
    (Object.values(scores).reduce((sum, value) => sum + value, 0) /
      (RUBRIC.length * 5)) *
      100,
  );
  const feedback = [];
  if (scores.clarity < 3)
    feedback.push("Structure the answer as situation, action, result.");
  if (scores.correctness < 3)
    feedback.push("Add the exact reasoning and edge cases.");
  if (scores.depth < 3)
    feedback.push("Mention one trade-off and why you chose it.");
  if (scores.examples < 3)
    feedback.push("Add a concrete project example from your profile.");
  const weakTopics = [];
  for (const [topic, pattern] of Object.entries(WEAK_TOPIC_HINTS)) {
    if (!pattern.test(`${text} ${question}`)) weakTopics.push(topic);
  }
  return { scores, total, feedback, weakTopics };
}

export async function scoreMockAnswer({
  session,
  answer = "",
  model = null,
  rubric = RUBRIC,
  now = new Date(),
} = {}) {
  let result = heuristicScoreAnswer({
    answer,
    question: session.question || "",
    round: session.round || "coding",
  });
  if (typeof model === "function") {
    try {
      const graded = await model({
        task: "mock_grade",
        prompt:
          "Score the interview answer against the rubric. Return JSON scores (0-5 per key), feedback array, weakTopics array. Do not invent facts about the candidate.",
        rubric,
        question: session.question,
        answer,
      });
      if (graded && graded.scores) {
        const scores = {};
        for (const item of rubric) {
          const value = Number(graded.scores[item.key]);
          scores[item.key] = Number.isFinite(value)
            ? Math.max(0, Math.min(5, value))
            : result.scores[item.key];
        }
        const total = Math.round(
          (Object.values(scores).reduce((sum, value) => sum + value, 0) /
            (rubric.length * 5)) *
            100,
        );
        result = {
          scores,
          total,
          feedback: Array.isArray(graded.feedback)
            ? graded.feedback.map(String)
            : result.feedback,
          weakTopics: Array.isArray(graded.weakTopics)
            ? graded.weakTopics.map(String)
            : result.weakTopics,
        };
      }
    } catch {
      // Keep heuristic score.
    }
  }
  const record = {
    question: session.question || "",
    answer,
    ...result,
    answeredAt: now.toISOString(),
  };
  session.answers = [...(session.answers || []), record];
  session.weakTopics = [
    ...new Set([...(session.weakTopics || []), ...result.weakTopics]),
  ];
  // Spaced repetition: re-ask in 1, 3 and then 7 days.
  const askCount = session.answers.length;
  const nextDays = askCount <= 1 ? 1 : askCount === 2 ? 3 : 7;
  session.nextReaskAt = new Date(
    now.getTime() + nextDays * 86_400_000,
  ).toISOString();
  session.lastScore = result.total;
  return record;
}

export function mockSummary(data = {}) {
  const sessions = data.mockInterviews || [];
  const weakTopicCounts = {};
  const scores = [];
  for (const session of sessions) {
    for (const topic of session.weakTopics || [])
      weakTopicCounts[topic] = (weakTopicCounts[topic] || 0) + 1;
    for (const answer of session.answers || []) scores.push(answer.total);
  }
  const weakTopics = Object.entries(weakTopicCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([topic]) => topic);
  const due = sessions.filter(
    (session) =>
      session.nextReaskAt && new Date(session.nextReaskAt) <= new Date(),
  );
  return {
    sessions: sessions.length,
    answers: scores.length,
    averageScore: scores.length
      ? Math.round(
          scores.reduce((sum, value) => sum + value, 0) / scores.length,
        )
      : 0,
    weakTopics,
    dueReasks: due.map((session) => session.id),
  };
}
