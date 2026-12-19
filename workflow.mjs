/**
 * Application workflow rules for the local job-search agent.
 *
 * This module only changes local application records. It deliberately does not
 * automate a browser, click a submit button, or contact an employer.
 */

export const APPLICATION_STATES = Object.freeze({
  DISCOVERED: "discovered",
  ELIGIBLE: "eligible",
  REJECTED: "rejected",
  NEEDS_REVIEW: "needs_review",
  SELECTED: "selected",
  PREPARING: "preparing",
  FILLED: "filled",
  AWAITING_USER_REVIEW: "awaiting_user_review",
  AWAITING_HUMAN: "awaiting_human",
  APPROVED_TO_SUBMIT: "approved_to_submit",
  SUBMITTED: "submitted",
  TRACKING: "tracking",
  INTERVIEW: "interview",
  REJECTED_BY_EMPLOYER: "rejected_by_employer",
  WITHDRAWN: "withdrawn",
  CLOSED: "closed",
});

const S = APPLICATION_STATES;

const TRANSITIONS = Object.freeze({
  [S.DISCOVERED]: new Set([S.ELIGIBLE, S.REJECTED, S.NEEDS_REVIEW]),
  [S.ELIGIBLE]: new Set([S.SELECTED, S.REJECTED, S.NEEDS_REVIEW]),
  [S.NEEDS_REVIEW]: new Set([S.ELIGIBLE, S.REJECTED, S.SELECTED]),
  [S.SELECTED]: new Set([S.PREPARING, S.WITHDRAWN]),
  [S.PREPARING]: new Set([
    S.FILLED,
    S.NEEDS_REVIEW,
    S.AWAITING_HUMAN,
    S.WITHDRAWN,
  ]),
  [S.FILLED]: new Set([
    S.AWAITING_USER_REVIEW,
    S.AWAITING_HUMAN,
    S.PREPARING,
    S.WITHDRAWN,
  ]),
  [S.AWAITING_USER_REVIEW]: new Set([
    S.APPROVED_TO_SUBMIT,
    S.PREPARING,
    S.AWAITING_HUMAN,
    S.WITHDRAWN,
  ]),
  [S.AWAITING_HUMAN]: new Set([
    S.PREPARING,
    S.FILLED,
    S.AWAITING_USER_REVIEW,
    S.WITHDRAWN,
  ]),
  [S.APPROVED_TO_SUBMIT]: new Set([
    S.SUBMITTED,
    S.AWAITING_USER_REVIEW,
    S.AWAITING_HUMAN,
    S.WITHDRAWN,
  ]),
  [S.SUBMITTED]: new Set([
    S.TRACKING,
    S.INTERVIEW,
    S.REJECTED_BY_EMPLOYER,
    S.WITHDRAWN,
    S.CLOSED,
  ]),
  [S.TRACKING]: new Set([
    S.INTERVIEW,
    S.REJECTED_BY_EMPLOYER,
    S.WITHDRAWN,
    S.CLOSED,
  ]),
  [S.INTERVIEW]: new Set([
    S.TRACKING,
    S.REJECTED_BY_EMPLOYER,
    S.WITHDRAWN,
    S.CLOSED,
  ]),
  [S.REJECTED]: new Set([S.CLOSED]),
  [S.REJECTED_BY_EMPLOYER]: new Set([S.CLOSED]),
  [S.WITHDRAWN]: new Set([S.CLOSED]),
  [S.CLOSED]: new Set(),
});

const clone = (value) => structuredClone(value);

export function createApplication({
  id,
  jobId,
  requiredAnswers = [],
  unresolvedRequired = [],
  humanBarriers = [],
}) {
  if (!id || !jobId) throw new TypeError("id and jobId are required");
  const app = {
    id,
    jobId,
    state: S.DISCOVERED,
    revision: 0,
    requiredAnswers: clone(requiredAnswers),
    unresolvedRequired: clone(unresolvedRequired),
    humanBarriers: clone(humanBarriers),
    approval: null,
    history: [{ state: S.DISCOVERED, at: new Date().toISOString() }],
  };
  return enforceHumanPause(app);
}

export function assessReadiness(application) {
  const unresolved = application.unresolvedRequired ?? [];
  const barriers = application.humanBarriers ?? [];
  return {
    ready: unresolved.length === 0 && barriers.length === 0,
    unresolvedRequired: clone(unresolved),
    humanBarriers: clone(barriers),
    reasons: [
      ...(unresolved.length
        ? [`${unresolved.length} required answer(s) are unknown or unconfirmed`]
        : []),
      ...barriers.map(
        (barrier) =>
          `Human verification required: ${barrier.label ?? barrier.type ?? barrier.id}`,
      ),
    ],
  };
}

/** Record a state change. Moving to SUBMITTED only records externally observed
 * success evidence; this helper never performs a submission itself. */
export function transitionApplication(application, nextState, options = {}) {
  const app = clone(application);
  if (!Object.values(S).includes(nextState))
    throw new TypeError(`Unknown application state: ${nextState}`);
  if (!TRANSITIONS[app.state]?.has(nextState)) {
    throw new Error(`Invalid transition: ${app.state} -> ${nextState}`);
  }

  if (
    nextState === S.AWAITING_USER_REVIEW &&
    (app.humanBarriers?.length ?? 0) > 0
  ) {
    throw new Error(
      "Resolve human verification barriers before entering user review",
    );
  }

  if (nextState === S.APPROVED_TO_SUBMIT) {
    if (options.confirmedByUser !== true)
      throw new Error("Explicit user approval is required");
    if (options.revision !== app.revision)
      throw new Error("Approval must match the current application revision");
    const readiness = assessReadiness(app);
    if (!readiness.ready)
      throw new Error(
        `Application is not ready: ${readiness.reasons.join("; ")}`,
      );
    if (app.state !== S.AWAITING_USER_REVIEW)
      throw new Error("Application must be shown in review before approval");
    app.approval = {
      revision: app.revision,
      approvedAt: new Date().toISOString(),
    };
  }

  if (nextState === S.SUBMITTED) {
    if (!app.approval || app.approval.revision !== app.revision) {
      throw new Error("A current, revision-matched user approval is required");
    }
    if (options.observedSuccess !== true || !options.evidence) {
      throw new Error(
        "Record submission only after success is observed with evidence",
      );
    }
    app.submissionEvidence = clone(options.evidence);
    app.submittedAt = options.submittedAt ?? new Date().toISOString();
  }

  if (nextState !== S.APPROVED_TO_SUBMIT && nextState !== S.SUBMITTED) {
    app.approval = null;
    app.finalReview = null;
  }
  app.state = nextState;
  app.history.push({ state: nextState, at: new Date().toISOString() });
  return enforceHumanPause(app);
}

/** Apply an edit and invalidate any previous approval, including edits made
 * after the approval screen was shown. */
export function editApplication(application, patch) {
  if (
    [
      S.SUBMITTED,
      S.TRACKING,
      S.INTERVIEW,
      S.REJECTED_BY_EMPLOYER,
      S.CLOSED,
    ].includes(application.state)
  ) {
    throw new Error(
      "Submitted or closed application records cannot be edited through the preparation workflow",
    );
  }
  const app = clone(application);
  Object.assign(app, clone(patch));
  app.revision = application.revision + 1;
  app.approval = null;
  app.finalReview = null;
  if (![S.PREPARING, S.AWAITING_HUMAN, S.WITHDRAWN].includes(app.state)) {
    app.state = S.AWAITING_USER_REVIEW;
  }
  app.history.push({
    state: app.state,
    at: new Date().toISOString(),
    event: "edited",
    revision: app.revision,
  });
  return enforceHumanPause(app);
}

export function addHumanBarrier(application, barrier) {
  if (!barrier?.id || !barrier?.type)
    throw new TypeError("barrier.id and barrier.type are required");
  const app = clone(application);
  app.humanBarriers = [
    ...(app.humanBarriers ?? []).filter((item) => item.id !== barrier.id),
    clone(barrier),
  ];
  app.approval = null;
  app.finalReview = null;
  app.state = S.AWAITING_HUMAN;
  app.history.push({
    state: S.AWAITING_HUMAN,
    at: new Date().toISOString(),
    event: "human_barrier",
    barrierId: barrier.id,
  });
  return app;
}

export function resolveHumanBarrier(application, barrierId, resolution) {
  const app = clone(application);
  if (!resolution?.confirmedByUser)
    throw new Error("A human must explicitly confirm barrier resolution");
  app.humanBarriers = (app.humanBarriers ?? []).filter(
    (barrier) => barrier.id !== barrierId,
  );
  app.approval = null;
  app.finalReview = null;
  app.state = app.humanBarriers.length
    ? S.AWAITING_HUMAN
    : S.AWAITING_USER_REVIEW;
  app.history.push({
    state: app.state,
    at: new Date().toISOString(),
    event: "barrier_resolved",
    barrierId,
    note: resolution.note ?? "",
  });
  return app;
}

function enforceHumanPause(application) {
  if (
    (application.humanBarriers?.length ?? 0) === 0 ||
    application.state === S.SUBMITTED
  )
    return application;
  const app = clone(application);
  app.approval = null;
  if (app.state !== S.AWAITING_HUMAN) {
    app.state = S.AWAITING_HUMAN;
    app.history.push({
      state: S.AWAITING_HUMAN,
      at: new Date().toISOString(),
      event: "paused_for_human",
    });
  }
  return app;
}

export const APPLICATION_TRANSITIONS = TRANSITIONS;
