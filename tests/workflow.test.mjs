import test from "node:test";
import assert from "node:assert/strict";
import {
  APPLICATION_STATES,
  assessReadiness,
  createApplication,
  transitionApplication,
} from "../workflow.mjs";

test("application with unknown required answers is not ready for approval", () => {
  const application = createApplication({
    id: "test-app",
    jobId: "test-job",
    unresolvedRequired: [{ id: "work-auth", label: "Work authorization" }],
  });

  assert.equal(assessReadiness(application).ready, false);
});

test("submission approval requires explicit user confirmation", () => {
  const application = {
    ...createApplication({ id: "test-app", jobId: "test-job" }),
    state: APPLICATION_STATES.AWAITING_USER_REVIEW,
  };

  assert.throws(
    () =>
      transitionApplication(
        application,
        APPLICATION_STATES.APPROVED_TO_SUBMIT,
        { revision: application.revision },
      ),
    /Explicit user approval is required/,
  );
});
