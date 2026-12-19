import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  prepareApplicationForm,
  updateApplicationForm,
  refreshApplicationForm,
  closeApplicationBrowser,
} from "../browser-agent.mjs";

const fixtureUrl = pathToFileURL(
  path.resolve("tests/fixtures/form-combobox.html"),
).href;

const profile = {
  fullname: "Jane Doe",
  email: "jane@example.com",
  phone: "9999999999",
  city: "Bengaluru",
};

const resume = {
  originalName: "resume.pdf",
  mediaType: "application/pdf",
  bytes: Buffer.from("%PDF-1.4\n%fixture\n"),
};

test("fixture form detects combobox, location autocomplete, and file input", async () => {
  const snapshot = await prepareApplicationForm({
    job: { url: "https://example.com/job" },
    profile,
    resume,
    pageUrl: fixtureUrl,
  });
  try {
    const labels = snapshot.fields.map((field) => field.label);
    assert.ok(labels.some((label) => /location/i.test(label)));
    assert.ok(labels.some((label) => /role/i.test(label)));
    assert.ok(labels.some((label) => /resume/i.test(label)));
    assert.equal(snapshot.humanBarriers.length, 0);
  } finally {
    await closeApplicationBrowser(snapshot.sessionId);
  }
});

test("fixture form fills recognized fields and syncs hidden inputs", async () => {
  const snapshot = await prepareApplicationForm({
    job: { url: "https://example.com/job" },
    profile,
    resume,
    pageUrl: fixtureUrl,
  });
  try {
    const location = snapshot.fields.find((field) =>
      /location/i.test(field.label),
    );
    assert.equal(location.value, "Bengaluru");
    const fileField = snapshot.fields.find((field) =>
      /resume/i.test(field.label),
    );
    assert.equal(fileField.value, "resume.pdf");
    assert.ok(snapshot.filledCount >= 2);

    const roleField = snapshot.fields.find((field) => /role/i.test(field.label));
    assert.ok(roleField);
    const proposed = [
      {
        frameIndex: roleField.frameIndex,
        index: roleField.index,
        type: roleField.type,
        label: roleField.label,
        value: "Backend Engineer",
      },
    ];
    const refreshed = await updateApplicationForm(
      snapshot.sessionId,
      profile,
      proposed,
    );
    const updatedRole = refreshed.fields.find((field) =>
      /role/i.test(field.label),
    );
    assert.equal(updatedRole.value, "Backend Engineer");
  } finally {
    await closeApplicationBrowser(snapshot.sessionId);
  }
});

test("fixture form routes missing required role to needs_help", async () => {
  const snapshot = await prepareApplicationForm({
    job: { url: "https://example.com/job" },
    profile: { ...profile, city: "" },
    resume,
    pageUrl: fixtureUrl,
  });
  try {
    assert.ok(snapshot.unresolvedRequired.some((label) => /role/i.test(label)));
    const roleField = snapshot.fields.find((field) => /role/i.test(field.label));
    assert.equal(roleField.status, "needs answer");
  } finally {
    await closeApplicationBrowser(snapshot.sessionId);
  }
});