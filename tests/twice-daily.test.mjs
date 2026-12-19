import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { openWorkspace } from "../services/state-store.mjs";
import { scheduledSearch, nextSearch } from "../services/scheduled-search.mjs";

test("IST scheduled search survives restart, concurrent starts, missed days and outages", async t => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "northstar-search-"));
  const open = () => openWorkspace({dataDir, databaseUrl:"", storageMode:"sql"});
  let server = await open();
  const worker = await open();
  t.after(async () => {
    await server.close();
    await worker.close();
    await rm(dataDir, {recursive:true, force:true});
  });
  const settings = { scheduleEnabled:true, time:"08:00", timezone:"Asia/Kolkata", sources:[] };
  await server.write({ settings, jobs:[], lastScheduledRunAt:"2026-12-18T12:30:00Z" });
  let calls = 0;
  let online = true;
  const run = (workspace, stamp) => scheduledSearch(workspace, {
    now:new Date(stamp + "Z"),
    scan:async ({scheduled}) => {
      assert.equal(scheduled,true);
      calls++;
      return {summary:{providersOk:online ? 1 : 0}};
    }
  });
  assert.equal(await run(server,"2026-12-19T02:29"),null);
  await Promise.all([run(server,"2026-12-19T02:30"),run(worker,"2026-12-19T02:30")]);
  assert.equal(calls,1);
  await server.close();
  server = await open();
  assert.equal(await run(server,"2026-12-19T12:29"),null);
  assert.equal(nextSearch(settings,new Date("2026-12-19T05:00Z")),"2026-12-19 18:00 Asia/Kolkata");
  assert.equal((await run(worker,"2026-12-19T12:30")).slot,"2026-12-19T18:00");
  assert.equal(await run(server,"2026-12-19T14:00"),null);
  const catchup = await run(server,"2026-12-29T04:00");
  assert.ok(catchup.sinceDays >= 10);
  assert.equal(calls,3);
  assert.equal(await run(worker,"2026-12-29T04:01"),null);
  online=false;
  assert.equal((await run(server,"2026-12-29T12:30")).status,"retrying");
  online=true;
  assert.equal((await run(worker,"2026-12-29T12:32")).status,"completed");
  assert.equal(await run(server,"2026-12-29T12:33"),null);
  assert.equal(calls,5);
});
