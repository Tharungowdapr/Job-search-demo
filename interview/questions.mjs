// Practice question bank for mock interviews. Deterministic picks from a fixed
// bank, grouped by round and difficulty. No model calls are needed.
export const PRACTICE_ROUNDS = ["recruiter", "coding", "system_ml", "hr"];
export const PRACTICE_DIFFICULTIES = ["easy", "medium", "hard"];

export const QUESTION_BANK = {
  recruiter: {
    easy: [
      "Tell me about yourself and your background.",
      "Why are you looking for a new role now?",
      "What kind of team do you work best in?",
    ],
    medium: [
      "Walk me through your resume and highlight the work most relevant to this role.",
      "Why this company and why this role?",
      "What are your salary expectations and notice period?",
    ],
    hard: [
      "You have two offers and one deadline is tomorrow. How do you decide?",
      "Tell me about a gap or a step down in your resume and what you learned.",
      "What would make you leave this role within the first year?",
    ],
  },
  coding: {
    easy: [
      "Given an array of integers, return indices of two numbers that add up to a target. Explain the complexity.",
      "Reverse a string in place and list the edge cases you test.",
      "Count the frequency of each word in a sentence. Which data structure did you pick and why?",
    ],
    medium: [
      "Design a function to validate and normalize incoming records. What edge cases do you test?",
      "Find the longest substring without repeating characters. Explain your time and space complexity.",
      "Merge two sorted arrays without using extra space for the output. What trade-offs exist?",
    ],
    hard: [
      "Design a rate limiter for an API. Compare token bucket and sliding window with trade-offs.",
      "Given a stream of numbers, return the median at any time. Explain your data structures.",
      "Debug a production function that fails only under concurrent calls. How do you reproduce and fix it?",
    ],
  },
  system_ml: {
    easy: [
      "Design a job-tracking API. Explain the data flow and storage.",
      "What is the difference between a batch job and a live request? Give one example of each.",
      "How would you test a service that parses job descriptions?",
    ],
    medium: [
      "Design a job-matching service. Explain data flow, storage and failure handling.",
      "How would you evaluate a ranking model online and offline?",
      "Design a resume parser that handles PDF and DOCX files. How do you handle bad input?",
    ],
    hard: [
      "Design a system that scores 100,000 jobs per day under a strict budget. How do you cut cost by 70%?",
      "Your model quality drops after a new data source starts sending noisy descriptions. What do you do?",
      "Design a notification pipeline with retries, quiet hours and duplicate protection.",
    ],
  },
  hr: {
    easy: [
      "Describe a time you received hard feedback.",
      "How do you prioritise when two deadlines collide?",
      "Tell me about a project or task you are proud of.",
    ],
    medium: [
      "Tell me about a conflict on a team and how you handled it.",
      "Describe a time you missed a deadline. What changed after?",
      "Where do you want to grow in the next year?",
    ],
    hard: [
      "Tell me about a decision you made with incomplete information. What was the outcome?",
      "Describe a time you disagreed with a manager or lead. How did you raise it?",
      "Tell me about a failure that changed how you work.",
    ],
  },
};

export function questionsFor({
  round = "coding",
  difficulty = "medium",
  count = 3,
  exclude = [],
} = {}) {
  const bank = QUESTION_BANK[round] || QUESTION_BANK.coding;
  const level = bank[difficulty] ? difficulty : "medium";
  const ordered = [
    ...(bank[level] || []),
    ...(bank.easy || []),
    ...(bank.medium || []),
    ...(bank.hard || []),
  ];
  const seen = new Set((exclude || []).filter(Boolean));
  const unique = [...new Set(ordered)].filter((question) => !seen.has(question));
  const pool = unique.length
    ? unique
    : [...new Set([...(bank.easy || []), ...(bank.medium || []), ...(bank.hard || [])])];
  return pool.slice(0, Math.max(1, Number(count) || 1));
}
