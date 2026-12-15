import test from "node:test";
import assert from "node:assert/strict";
import { emptyStructuredProfile } from "../profile.mjs";
import {
  createWorkspaceBackup,
  MAX_BACKUP_BYTES,
  parseWorkspaceBackup,
} from "../workspace-backup.mjs";

const workspace = () => ({
  jobs: [],
  profile: {},
  settings: {},
  structuredProfile: emptyStructuredProfile(),
  applications: [],
  resumes: [],
});

test("workspace backup round-trips through a versioned envelope", () => {
  const source = workspace();
  source.profile.fullname = "Test Candidate";
  const serialized = createWorkspaceBackup(source, "2026-12-16T00:00:00Z");
  const restored = parseWorkspaceBackup(serialized);
  assert.equal(restored.profile.fullname, "Test Candidate");
  assert.equal(restored.structuredProfile.schemaVersion, 1);
});

test("workspace restore accepts legacy backups without the structured profile", () => {
  const restored = parseWorkspaceBackup(JSON.stringify(workspace()));
  assert.equal(restored.structuredProfile.schemaVersion, 1);
});

test("workspace restore rejects invalid data before replacement", () => {
  assert.throws(() => parseWorkspaceBackup("not JSON"), /valid JSON/);
  assert.throws(
    () => parseWorkspaceBackup(JSON.stringify({ jobs: [] })),
    /missing/,
  );
  const invalid = workspace();
  invalid.structuredProfile.schemaVersion = 9;
  assert.throws(
    () => parseWorkspaceBackup(JSON.stringify(invalid)),
    /schemaVersion/,
  );
  assert.throws(
    () => parseWorkspaceBackup(" ".repeat(MAX_BACKUP_BYTES + 1)),
    /10 MB/,
  );
});
