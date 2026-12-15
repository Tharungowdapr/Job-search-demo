import test from "node:test";
import assert from "node:assert/strict";
import {
  confirmedApplicationFacts,
  selectDraftableQuestions,
  validateApplicationDrafts,
} from "../llm/application-drafts.mjs";

test("only confirmed, non-sensitive profile evidence enters application draft context", () => {
  const result = confirmedApplicationFacts({
    legacyProfile: {
      skills: "Python, FastAPI",
      email: "candidate@example.test",
      factProvenance: {
        skills: { sourceType: "user", confirmedAt: "2026-12-01T00:00:00Z" },
      },
    },
    profile: {
      factSources: {
        project1: { type: "user", confirmedAt: "2026-12-02T00:00:00Z" },
        project2: { type: "resume" },
      },
      projects: [
        {
          id: "project1",
          name: "Vision project",
          bullets: [{ text: "Built a tracker" }],
        },
        {
          id: "project2",
          name: "Unconfirmed project",
          bullets: [{ text: "Unknown claim" }],
        },
      ],
    },
  });
  assert.deepEqual(
    result.map((fact) => fact.id),
    ["project1", "legacy:skills"],
  );
  assert.equal(
    result.some((fact) => fact.text.includes("candidate@example.test")),
    false,
  );
});

test("draft question selector skips personal, sensitive, filled, and non-free-text controls", () => {
  const fields = [
    {
      frameIndex: 0,
      index: 1,
      label: "Why are you interested in this role?",
      type: "textarea",
      required: true,
    },
    {
      frameIndex: 0,
      index: 2,
      label: "What is your salary expectation?",
      type: "textarea",
      required: true,
    },
    {
      frameIndex: 0,
      index: 3,
      label: "Email address",
      type: "text",
      required: true,
    },
    {
      frameIndex: 0,
      index: 4,
      label: "Tell us about a project",
      type: "textarea",
      value: "already filled",
    },
    { frameIndex: 0, index: 5, label: "Work authorization", type: "select" },
  ];
  assert.deepEqual(
    selectDraftableQuestions(fields).map((question) => question.id),
    ["0:1"],
  );
});

test("draft output must cite known evidence and map every requested question exactly once", () => {
  const questions = [{ id: "0:1" }];
  const facts = [{ id: "project1" }];
  assert.deepEqual(
    validateApplicationDrafts(
      {
        drafts: [
          {
            questionId: "0:1",
            answer: "I built a tracker.",
            factIds: ["project1"],
          },
        ],
      },
      { questions, facts },
    )[0].factIds,
    ["project1"],
  );
  assert.throws(
    () =>
      validateApplicationDrafts(
        {
          drafts: [
            { questionId: "0:1", answer: "I did this.", factIds: ["invented"] },
          ],
        },
        { questions, facts },
      ),
    /citations must refer only to confirmed profile facts/,
  );
  assert.throws(
    () => validateApplicationDrafts({ drafts: [] }, { questions, facts }),
    /one draft entry for each question/,
  );
  assert.throws(
    () =>
      validateApplicationDrafts(
        { drafts: [{ questionId: "0:1", answer: "Unsupported", factIds: [] }] },
        { questions, facts },
      ),
    /must cite at least one confirmed profile fact/,
  );
});
