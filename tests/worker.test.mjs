import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runOnce } from "../worker/run_once.mjs";

test("one-shot worker deduplicates jobs and preserves an existing workflow state", async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-worker-"));
  const statePath = path.join(folder, "workspace.json");
  const state = {
    settings: { sources: [{ provider: "ashby", board: "example" }] },
    profile: {},
    jobs: [
      {
        id: "saved",
        title: "Backend Engineer",
        url: "https://jobs.example/1",
        status: "review",
        company: "Example",
      },
    ],
  };
  await fs.writeFile(statePath, JSON.stringify(state));
  try {
    const result = await runOnce({
      statePath,
      discover: async (boards) => {
        assert.deepEqual(boards.ashby, [{ slug: "example" }]);
        return {
          jobs: [
            {
              id: "ashby:example:1",
              title: "Backend Engineer",
              url: "https://jobs.example/1",
              company: "Example",
              description: "Entry-level backend role",
            },
          ],
          boards: [],
        };
      },
    });
    const saved = JSON.parse(await fs.readFile(statePath, "utf8"));
    assert.equal(result.fetched, 1);
    assert.equal(result.added, 0);
    assert.equal(saved.jobs.length, 1);
    assert.equal(saved.jobs[0].status, "review");
    assert.ok(saved.jobs[0].eligibilityReview);
    await assert.rejects(fs.stat(`${statePath}.worker.lock`), {
      code: "ENOENT",
    });
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
});

test("one-shot worker requires a configured public board and releases its lock", async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-worker-"));
  const statePath = path.join(folder, "workspace.json");
  await fs.writeFile(
    statePath,
    JSON.stringify({ settings: { sources: [] }, jobs: [] }),
  );
  try {
    await assert.rejects(
      runOnce({ statePath }),
      /Configure at least one public ATS board/,
    );
    await assert.rejects(fs.stat(`${statePath}.worker.lock`), {
      code: "ENOENT",
    });
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
});
