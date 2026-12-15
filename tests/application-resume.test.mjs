import test from "node:test";
import assert from "node:assert/strict";
import { selectedResumeIdForJob } from "../application-resume.mjs";

test("application resume selection prefers the job-specific version", () => {
  assert.equal(
    selectedResumeIdForJob(
      "job-1",
      { activeResumeId: "default" },
      { "job-1": "tailored" },
    ),
    "tailored",
  );
});

test("application resume selection falls back to the candidate default", () => {
  assert.equal(
    selectedResumeIdForJob("job-2", { activeResumeId: "default" }, {}),
    "default",
  );
  assert.equal(selectedResumeIdForJob("job-2", {}, {}), null);
});
