import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyRoleFamily,
  createTailoredVariant,
  scoreResumeForJob,
  selectResumeForJob,
  validateVariantClaims,
} from "../core/resume-library.mjs";

const backendProfile = {
  skills: ["Python", "FastAPI", "PostgreSQL", "Redis", "Docker"],
  experience: [
    {
      title: "Backend Intern",
      company: "Acme",
      bullets: [
        "Built REST APIs in FastAPI serving 10k requests per minute",
        "Reduced PostgreSQL query latency by 40 percent",
      ],
    },
  ],
  projects: [
    {
      name: "Queue Service",
      description: "Redis backed job queue with retries",
      stack: "Python, Redis",
    },
  ],
};

const mlProfile = {
  skills: ["PyTorch", "Computer Vision", "Python"],
  experience: [
    {
      title: "ML Intern",
      company: "Lab",
      bullets: ["Trained a vehicle re-identification model with PyTorch"],
    },
  ],
  projects: [
    {
      name: "Model Evaluation",
      description: "Benchmark pipeline for neural models",
    },
  ],
};

test("resume family classification and job scoring pick the best resume", async () => {
  assert.equal(
    classifyRoleFamily({
      text: "Built Node.js APIs with PostgreSQL and Docker",
    }),
    "sde-backend",
  );
  assert.equal(
    classifyRoleFamily({
      text: "Trained PyTorch models and built inference pipelines",
    }),
    "ml-engineer",
  );
  assert.equal(
    classifyRoleFamily({ text: "Research thesis experiment benchmark" }),
    "ai-research",
  );
  assert.equal(
    classifyRoleFamily({
      title: "Software Engineering Intern",
      text: "intern",
    }),
    "intern",
  );

  const job = {
    id: "job-1",
    title: "Backend Engineer",
    description: "Python FastAPI PostgreSQL Redis Docker backend APIs",
  };
  const backendScore = scoreResumeForJob({
    resumeText: JSON.stringify(backendProfile),
    job,
  });
  const mlScore = scoreResumeForJob({
    resumeText: JSON.stringify(mlProfile),
    job,
  });
  assert.ok(backendScore.score > mlScore.score);
  assert.ok(backendScore.score > 0, "a matching resume gets a non-zero score");

  // A long posting must not be reduced to its first 60 words.
  const longJob = {
    id: "job-long",
    title: "Machine Learning Engineer",
    description:
      "About the company. We are a growing team that builds products for customers around the world. " +
      "Our mission is to help people every day and we value ownership and craft. ".repeat(12) +
      "You will train deep learning models with PyTorch, build inference pipelines and deploy them with Docker on AWS.",
  };
  const longScore = scoreResumeForJob({
    resumeText: `${JSON.stringify(mlProfile)} ${mlProfile.skills.join(" ")}`,
    job: longJob,
  });
  assert.ok(longScore.matched.includes("pytorch"), "skills late in the text are counted");
  assert.ok(longScore.score > 0);

  const selection = await selectResumeForJob({
    job,
    resumes: [
      { id: "ml", roleFamily: "ml-engineer", text: JSON.stringify(mlProfile) },
      {
        id: "backend",
        roleFamily: "sde-backend",
        text: JSON.stringify(backendProfile),
      },
    ],
    threshold: 50,
  });
  assert.equal(selection.resumeId, "backend");
  assert.equal(selection.needsTailor, false);

  const strict = await selectResumeForJob({
    job,
    resumes: [
      { id: "ml", roleFamily: "ml-engineer", text: JSON.stringify(mlProfile) },
    ],
    threshold: 70,
  });
  assert.equal(strict.needsTailor, true);

  const withLlm = await selectResumeForJob({
    job,
    resumes: [
      { id: "ml", roleFamily: "ml-engineer", text: JSON.stringify(mlProfile) },
      {
        id: "backend",
        roleFamily: "sde-backend",
        text: JSON.stringify(backendProfile),
      },
    ],
    threshold: 70,
    llmScore: async ({ resume }) => (resume.id === "ml" ? 100 : 20),
  });
  assert.equal(withLlm.ranked[0].resumeId, "ml");
});

test("tailored variants only select and reorder confirmed profile facts", () => {
  const job = {
    id: "job-2",
    title: "Backend Engineer",
    description: "Needs Python, FastAPI, PostgreSQL and Redis experience.",
  };
  const variant = createTailoredVariant({
    profile: backendProfile,
    job,
    baseResumeId: "resume-1",
    profileRevision: 3,
  });
  assert.equal(variant.parentResumeId, "resume-1");
  assert.equal(variant.valid, true);
  assert.deepEqual(variant.unsupportedClaims, []);
  assert.equal(variant.roleFamily, "sde-backend");
  assert.ok(variant.keywords.includes("fastapi"));
  assert.equal(variant.selectedBullets.length, 2);
  assert.equal(variant.experience.length, 1);
  assert.ok(variant.skills.includes("Python"));
  assert.equal(validateVariantClaims(variant, backendProfile).ok, true);

  // A fabricated bullet is caught by post-validation.
  const broken = validateVariantClaims(
    { selectedBullets: ["Led a team of 50 engineers at Google"] },
    backendProfile,
  );
  assert.equal(broken.ok, false);
  assert.equal(broken.unsupported.length, 1);
});
