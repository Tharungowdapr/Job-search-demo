import { randomUUID } from "node:crypto";
import {
  prepareApplicationForm,
  refreshApplicationForm,
  updateApplicationForm,
  submitApplicationForm,
  hasApplicationSession,
  closeApplicationBrowser,
} from "../browser-agent.mjs";
import {
  APPLICATION_STATES,
  createApplication,
  transitionApplication,
  editApplication,
  addHumanBarrier,
  resolveHumanBarrier,
  assessReadiness,
} from "../workflow.mjs";
import { selectedResumeIdForJob } from "../application-resume.mjs";
import { selectAdapter } from "../apply/adapters.mjs";
export async function handleApplications(ctx, req, res, url) {
  const {
    send,
    readJson,
    readState,
    writeState,
    DATA_DIR,
    recoverInterruptedSubmissions,
  } = ctx;
  const applicationBusy = ctx.applicationBusy;
  if (url.pathname === "/api/applications/prepare" && req.method === "POST") {
    const input = await readJson(req, 20_000);
    const data = await recoverInterruptedSubmissions(await readState());
    if (!data)
      return send(res, 404, {
        error: "Save your local profile before preparing an application.",
      });
    const job = data.jobs.find((item) => item.id === input.jobId);
    if (!job)
      return send(res, 404, { error: "Job not found in this workspace." });
    if (job.demo)
      return send(res, 409, {
        error: "Sample jobs cannot be prepared. Choose a real posting.",
      });
    const previousSubmission = (data.applications || []).find(
      (item) =>
        item.jobId === job.id &&
        [
          APPLICATION_STATES.SUBMITTED,
          APPLICATION_STATES.TRACKING,
          APPLICATION_STATES.INTERVIEW,
        ].includes(item.state),
    );
    if (previousSubmission)
      return send(res, 409, {
        error:
          "An application for this job is already recorded as submitted. Review its tracker instead of sending a duplicate.",
      });
    const activePreparation = [...(data.applications || [])]
      .reverse()
      .find(
        (item) =>
          item.jobId === job.id &&
          [
            APPLICATION_STATES.AWAITING_USER_REVIEW,
            APPLICATION_STATES.AWAITING_HUMAN,
            APPLICATION_STATES.APPROVED_TO_SUBMIT,
          ].includes(item.state),
      );
    if (
      activePreparation?.humanBarriers?.some(
        (item) => item.type === "submission_outcome",
      )
    )
      return send(res, 409, {
        error:
          "Submission outcome is unclear. Check the employer browser or inbox before creating another application.",
      });
    if (
      activePreparation?.sessionId &&
      hasApplicationSession(activePreparation.sessionId)
    )
      return send(res, 409, {
        error:
          "This job already has an open application review. Use its refresh control instead of opening a duplicate form.",
      });
    if (job.eligibilityReview?.decision === "fail")
      return send(res, 409, {
        error: `This job fails an eligibility check: ${job.eligibilityReview.summary}`,
      });
    const resumeId = selectedResumeIdForJob(
      job.id,
      data.profile,
      data.jobResumeSelections || {},
    );
    const selectedResume = resumeId
      ? await readResume({
          id: resumeId,
          dataDirectory: DATA_DIR,
        })
      : null;
    if (resumeId && !selectedResume)
      return send(res, 409, {
        error:
          "The resume selected for this job is no longer available. Choose another version and prepare again.",
      });
    const adapter = selectAdapter(job.url || "", data.settings || {});
    if (!adapter.supported) {
      // Unsupported ATS: create a manual application record so the owner can
      // track and submit it by hand instead of blocking the job entirely.
      let application = createApplication({ id: randomUUID(), jobId: job.id });
      application.resumeId = selectedResume?.id || null;
      application.adapter = adapter.name || "unsupported";
      application.state = "needs_manual";
      application.note =
        "This posting is not on a supported job board. Apply manually on the employer site; this record tracks it.";
      application.fields = [];
      application.unknownFields = [];
      application.preparedAt = new Date().toISOString();
      application.updatedAt = new Date().toISOString();
      application.history = [
        ...(application.history || []),
        { state: "needs_manual", at: application.preparedAt, note: application.note },
      ];
      data.applications = [...(data.applications || []), application];
      job.applicationId = application.id;
      job.status = "review";
      job.updatedAt = new Date().toISOString();
      await writeState(data);
      return send(res, 201, {
        application,
        message:
          "Manual application record created. Open the employer page and apply by hand.",
      });
    }
    const result = await prepareApplicationForm({
      job,
      profile: data.profile,
      resume: selectedResume,
    });
    let application = createApplication({ id: randomUUID(), jobId: job.id });
    application.resumeId = selectedResume?.id || null;
    const eligibleState =
      job.eligibilityReview?.decision === "pass"
        ? APPLICATION_STATES.ELIGIBLE
        : APPLICATION_STATES.NEEDS_REVIEW;
    application = transitionApplication(application, eligibleState);
    application = transitionApplication(
      application,
      APPLICATION_STATES.SELECTED,
    );
    application = transitionApplication(
      application,
      APPLICATION_STATES.PREPARING,
    );
    application = editApplication(application, {
      requiredAnswers: result.fields,
      unresolvedRequired: result.unresolvedRequired,
    });
    if (!result.formDetected)
      application = addHumanBarrier(application, {
        id: "unsupported-form",
        type: "unsupported_form",
        label:
          "Application form was not detected; inspect the browser page manually.",
      });
    if (result.humanBarriers.length)
      for (const barrier of result.humanBarriers)
        application = addHumanBarrier(application, barrier);
    if (result.formDetected && !result.humanBarriers.length) {
      application = transitionApplication(
        application,
        APPLICATION_STATES.FILLED,
      );
      application = transitionApplication(
        application,
        APPLICATION_STATES.AWAITING_USER_REVIEW,
      );
    }
    application = {
      ...application,
      sessionId: result.sessionId,
      ats: result.ats,
      pageUrl: result.pageUrl,
      pageTitle: result.title,
      fields: result.fields,
      filledCount: result.filledCount,
      unresolvedRequired: result.unresolvedRequired,
      formDetected: result.formDetected,
      preparedAt: new Date().toISOString(),
    };
    data.applications = [...(data.applications || []), application];
    job.applicationId = application.id;
    job.status = "review";
    job.updatedAt = new Date().toISOString();
    await writeState(data);
    return send(res, 201, { application, message: result.message });
  }
  const applicationRoute = url.pathname.match(
    /^\/api\/applications\/([0-9a-f-]{36})\/(refresh|close|answers|approve-submit)$/i,
  );
  if (applicationRoute && ["POST", "PATCH"].includes(req.method)) {
    const data = await readState();
    const application = data?.applications?.find(
      (item) => item.id === applicationRoute[1],
    );
    if (!application)
      return send(res, 404, {
        error: "Application preparation record not found.",
      });
    if (applicationBusy.has(application.id))
      return send(res, 409, {
        error:
          "This application is already being updated. Wait for that action to finish and refresh the review.",
      });
    applicationBusy.add(application.id);
    try {
      if (applicationRoute[2] === "close" && req.method === "POST") {
        await closeApplicationBrowser(application.sessionId);
        application.sessionClosedAt = new Date().toISOString();
        await writeState(data);
        return send(res, 200, { ok: true });
      }
      if (applicationRoute[2] === "answers" && req.method === "PATCH") {
        const input = await readJson(req, 200_000);
        if (!hasApplicationSession(application.sessionId))
          return send(res, 410, {
            error:
              "The browser session is closed. Reopen the form before editing these answers.",
          });
        const result = await updateApplicationForm(
          application.sessionId,
          data.profile,
          input.fields,
        );
        const selectedDraftIds = new Set(
          Array.isArray(input.selectedAiDrafts)
            ? input.selectedAiDrafts.filter((id) => typeof id === "string")
            : [],
        );
        for (const field of result.fields) {
          const key = `${field.frameIndex}:${field.index}`;
          const draft = (application.aiDrafts || []).find(
            (item) => item.id === key && selectedDraftIds.has(key),
          );
          if (draft && field.value)
            field.source = `User-reviewed AI draft; evidence: ${draft.factLabels.join(", ")}`;
        }
        let updated = editApplication(application, {
          requiredAnswers: result.fields,
          unresolvedRequired: result.unresolvedRequired,
        });
        updated.fields = result.fields;
        updated.unresolvedRequired = result.unresolvedRequired;
        updated.filledCount = result.filledCount;
        updated.updatedAt = new Date().toISOString();
        if (result.humanBarriers.length)
          for (const barrier of result.humanBarriers)
            updated = addHumanBarrier(updated, barrier);
        data.applications = data.applications.map((item) =>
          item.id === updated.id ? updated : item,
        );
        await writeState(data);
        return send(res, 200, {
          application: updated,
          message:
            "Edited answers are now on the employer form. This revision needs a fresh review.",
        });
      }
      if (applicationRoute[2] === "approve-submit" && req.method === "POST") {
        const input = await readJson(req, 10_000);
        if (input.confirmedByUser !== true)
          return send(res, 400, {
            error: "Check the review confirmation before submitting.",
          });
        if (input.revision !== application.revision)
          return send(res, 409, {
            error:
              "This form changed after it was reviewed. Refresh and review the current revision.",
          });
        if (application.state !== APPLICATION_STATES.AWAITING_USER_REVIEW)
          return send(res, 409, {
            error: "This application is not in the review state.",
          });
        const readiness = assessReadiness(application);
        if (!readiness.ready)
          return send(res, 409, {
            error: `Cannot submit yet: ${readiness.reasons.join("; ")}.`,
          });
        if (!hasApplicationSession(application.sessionId))
          return send(res, 410, {
            error:
              "The browser session is closed. Reopen the form and review it again.",
          });
        const live = await refreshApplicationForm(
          application.sessionId,
          data.profile,
        );
        const signature = (fields) =>
          JSON.stringify(
            (fields || []).map((field) => ({
              label: field.label,
              group: field.group || "",
              name: field.name || "",
              type: field.type,
              required: field.required,
              value: field.value || "",
              valueDigest: field.valueDigest || "",
              frameIndex: field.frameIndex,
              index: field.index,
            })),
          );
        if (
          signature(live.fields) !== signature(application.fields) ||
          JSON.stringify(live.unresolvedRequired) !==
            JSON.stringify(application.unresolvedRequired || [])
        ) {
          let updated = editApplication(application, {
            requiredAnswers: live.fields,
            unresolvedRequired: live.unresolvedRequired,
          });
          updated.fields = live.fields;
          updated.unresolvedRequired = live.unresolvedRequired;
          updated.filledCount = live.filledCount;
          updated.pageUrl = live.pageUrl;
          updated.updatedAt = new Date().toISOString();
          for (const barrier of live.humanBarriers)
            updated = addHumanBarrier(updated, barrier);
          data.applications = data.applications.map((item) =>
            item.id === updated.id ? updated : item,
          );
          await writeState(data);
          return send(res, 409, {
            error:
              "The employer form differs from the reviewed snapshot. The latest values were saved as a new revision; review them again.",
            application: updated,
          });
        }
        if (live.humanBarriers.length) {
          let updated = application;
          for (const barrier of live.humanBarriers)
            updated = addHumanBarrier(updated, barrier);
          data.applications = data.applications.map((item) =>
            item.id === updated.id ? updated : item,
          );
          await writeState(data);
          return send(res, 409, {
            error: "A human verification step is unresolved.",
            application: updated,
          });
        }
        if (live.unresolvedRequired.length)
          return send(res, 409, { error: "A required answer is unresolved." });
        let approved = transitionApplication(
          application,
          APPLICATION_STATES.APPROVED_TO_SUBMIT,
          { confirmedByUser: true, revision: input.revision },
        );
        data.applications = data.applications.map((item) =>
          item.id === approved.id ? approved : item,
        );
        await writeState(data);
        let submission;
        try {
          submission = await submitApplicationForm(approved.sessionId);
        } catch (error) {
          if (error.submissionMayHaveOccurred) {
            const paused = addHumanBarrier(approved, {
              id: "submission-outcome",
              type: "submission_outcome",
              label:
                "The submit control may have been activated, but the outcome is unclear. Inspect the employer browser before any retry.",
            });
            data.applications = data.applications.map((item) =>
              item.id === paused.id ? paused : item,
            );
            await writeState(data);
            return send(res, 202, {
              application: paused,
              message:
                "The submit action may have been activated. Inspect the browser; do not retry until you know whether the employer received it.",
            });
          }
          approved = transitionApplication(
            approved,
            APPLICATION_STATES.AWAITING_USER_REVIEW,
          );
          data.applications = data.applications.map((item) =>
            item.id === approved.id ? approved : item,
          );
          await writeState(data);
          return send(res, 409, {
            error:
              error.message ||
              "Could not submit safely. Review the open browser form.",
          });
        }
        if (submission.observedSuccess) {
          const submitted = transitionApplication(
            approved,
            APPLICATION_STATES.SUBMITTED,
            { observedSuccess: true, evidence: submission.evidence },
          );
          data.applications = data.applications.map((item) =>
            item.id === submitted.id ? submitted : item,
          );
          const job = data.jobs.find((item) => item.id === submitted.jobId);
          if (job) {
            job.status = "applied";
            job.appliedAt = submitted.submittedAt;
            job.updatedAt = new Date().toISOString();
          }
          await writeState(data);
          return send(res, 200, {
            application: submitted,
            message: "The employer page showed a submission confirmation.",
          });
        }
        const paused = addHumanBarrier(approved, {
          id: "submission-outcome",
          type: "submission_outcome",
          label:
            "Submission was attempted, but the page did not show a clear confirmation. Inspect the browser before retrying.",
        });
        data.applications = data.applications.map((item) =>
          item.id === paused.id ? paused : item,
        );
        await writeState(data);
        return send(res, 202, {
          application: paused,
          message:
            "The submit control was activated, but success could not be confirmed. Check the browser; do not submit again until you know the outcome.",
        });
      }
      if (!hasApplicationSession(application.sessionId))
        return send(res, 410, {
          error:
            "The browser session is closed or the server restarted. Prepare this application again to reopen it.",
        });
      const result = await refreshApplicationForm(
        application.sessionId,
        data.profile,
      );
      let updated = editApplication(application, {
        requiredAnswers: result.fields,
        unresolvedRequired: result.unresolvedRequired,
      });
      updated.fields = result.fields;
      updated.filledCount = result.filledCount;
      updated.unresolvedRequired = result.unresolvedRequired;
      updated.pageUrl = result.pageUrl;
      updated.pageTitle = result.title;
      updated.updatedAt = new Date().toISOString();
      if (result.humanBarriers.length)
        for (const barrier of result.humanBarriers)
          updated = addHumanBarrier(updated, barrier);
      else if (
        result.formDetected &&
        updated.state === APPLICATION_STATES.AWAITING_HUMAN
      ) {
        for (const barrier of [...updated.humanBarriers])
          updated = resolveHumanBarrier(updated, barrier.id, {
            confirmedByUser: true,
            note: "User requested a refresh after handling the browser pause.",
          });
        if (updated.state === APPLICATION_STATES.PREPARING) {
          updated = transitionApplication(updated, APPLICATION_STATES.FILLED);
          updated = transitionApplication(
            updated,
            APPLICATION_STATES.AWAITING_USER_REVIEW,
          );
        }
      }
      data.applications = data.applications.map((item) =>
        item.id === updated.id ? updated : item,
      );
      await writeState(data);
      return send(res, 200, { application: updated, message: result.message });
    } finally {
      applicationBusy.delete(application.id);
    }
  }
  return false;
}
