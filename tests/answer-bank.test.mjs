import test from "node:test";
import assert from "node:assert/strict";
import {
  addAnswer,
  findAnswer,
  questionFingerprint,
  similarity,
  suggestAnswer,
} from "../core/answer-bank.mjs";

test("answer bank stores normalized answers and reuses exact matches", () => {
  const data = { answerBank: [] };
  const entry = addAnswer(data, {
    question: "What is your notice period?",
    answer: "30 days",
  });
  assert.equal(
    entry.fingerprint,
    questionFingerprint("what is your notice period"),
  );
  const found = findAnswer(data.answerBank, "What is your notice period?");
  assert.equal(found.found, true);
  assert.equal(found.match, "exact");
  assert.equal(found.needsConfirm, false);
  assert.equal(found.answer, "30 days");
  // Updating the same question overwrites instead of duplicating.
  addAnswer(data, {
    question: "What is your notice period?",
    answer: "45 days",
  });
  assert.equal(data.answerBank.length, 1);
  assert.equal(findAnswer(data.answerBank, "notice period?").answer, "45 days");
});

test("fuzzy matching proposes reuse flagged for one-time confirmation", () => {
  const data = { answerBank: [] };
  addAnswer(data, {
    question: "Are you legally authorized to work in India?",
    answer: "Yes",
  });
  assert.ok(
    similarity("authorized to work in india", "legally authorized work india") >
      0.5,
  );
  const fuzzy = findAnswer(
    data.answerBank,
    "Are you authorized to work in India",
  );
  assert.equal(fuzzy.found, true);
  assert.equal(fuzzy.match, "fuzzy");
  assert.equal(fuzzy.needsConfirm, true);
  assert.equal(fuzzy.answer, "Yes");
  const unrelated = findAnswer(
    data.answerBank,
    "What is your favourite database?",
  );
  assert.equal(unrelated.found, false);
});

test("scope restricts reuse and profile facts provide suggested answers", () => {
  const data = {
    answerBank: [],
    profile: { noticePeriod: "Immediate", email: "jane@example.com" },
  };
  addAnswer(data, {
    question: "Desired start date",
    answer: "Next month",
    scope: "company",
    company: "Acme",
  });
  assert.equal(findAnswer(data.answerBank, "Desired start date").found, false);
  assert.equal(
    findAnswer(data.answerBank, "Desired start date", { company: "Acme" })
      .answer,
    "Next month",
  );
  const suggestion = suggestAnswer("What is your notice period?", data);
  assert.equal(suggestion.answer, "Immediate");
  assert.equal(suggestion.source, "profile.noticePeriod");
  const unknown = suggestAnswer("Describe your ideal team", data);
  assert.equal(unknown.answer, null);
});
