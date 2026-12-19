import test from "node:test";
import assert from "node:assert/strict";
import { createSqlStore } from "../storage/sql-store.mjs";
import { createApplyHandlers } from "../apply/runner.mjs";

test("concurrent saves reject stale revisions and preserve the latest receipt", async () => {
  const store = createSqlStore({ sqlitePath: ":memory:" });
  try {
    await store.save(
      { applications: [], settings: {} },
      { expectedRevision: null },
    );
    const first = await store.load();
    const second = await store.load();
    const browserRevision = store.revisionOf(second);
    first.applications.push({ id: "app", state: "submitted" });
    await store.save(first);
    await assert.rejects(store.save(second), { code: "WORKSPACE_CONFLICT" });
    await assert.rejects(
      store.save(structuredClone(second), {
        expectedRevision: browserRevision,
      }),
      { code: "WORKSPACE_CONFLICT" },
    );
    assert.deepEqual((await store.load()).applications, first.applications);
  } finally {
    await store.close();
  }
});

test("a conflicting write after simulated submission leaves a hold for the next worker", async () => {
  const store = createSqlStore({ sqlitePath: ":memory:" });
  try {
    await store.save(
      {
        jobs: [
          {
            id: "j",
            status: "approved",
            url: "https://boards.greenhouse.io/acme/jobs/123",
          },
        ],
        applications: [
          {
            id: "a",
            jobId: "j",
            state: "approved_to_submit",
            revision: 1,
            finalReview: {
              confirmedAt: "2026-12-20T00:00:00.000Z",
              revision: 1,
            },
            adapter: "greenhouse",
            fields: [],
          },
        ],
        settings: { applyMode: "live", autoSubmitApproved: true },
      },
      { expectedRevision: null },
    );
    const workspace = {
      read: () => store.load(),
      write: (state) => store.save(state),
    };
    let calls = 0;
    const liveSubmit = async () => {
      calls += 1;
      const latest = await store.load();
      assert.equal(latest.applications[0].submissionPending, true);
      latest.settings.note = "Concurrent edit";
      await store.save(latest);
      return { ok: true };
    };
    await assert.rejects(
      createApplyHandlers({ workspace, liveSubmit }).apply({}),
      { code: "WORKSPACE_CONFLICT" },
    );
    await createApplyHandlers({ workspace, liveSubmit }).apply({});
    assert.equal(calls, 1);
    const recovered = await store.load();
    assert.equal(recovered.settings.note, "Concurrent edit");
    assert.equal(recovered.applications[0].state, "needs_manual");
    assert.equal(recovered.applications[0].submissionPending, true);
  } finally {
    await store.close();
  }
});
