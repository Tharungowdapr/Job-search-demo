import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  prepareApplicationForm,
  updateApplicationForm,
  closeApplicationBrowser,
} from "../browser-agent.mjs";

const fixtureUrl = pathToFileURL(
  path.resolve("tests/fixtures/form-greenhouse.html"),
).href;
const jobUrl = "https://boards.greenhouse.io/acme/jobs/123";

const profile = {
  fullname: "Jane Doe",
  firstname: "Jane",
  email: "jane@example.com",
  phone: "9999999999",
  city: "Bengaluru",
  country: "India",
  linkedin: "https://linkedin.com/in/jane",
  github: "https://github.com/jane",
};

const resume = {
  originalName: "resume.pdf",
  mediaType: "application/pdf",
  bytes: Buffer.from("%PDF-1.4\n%fixture\n"),
};

test("greenhouse fixture detects its fields", async () => {
  const snapshot = await prepareApplicationForm({
    job: { url: jobUrl },
    profile,
    resume,
    pageUrl: fixtureUrl,
  });
  try {
    assert.equal(snapshot.ats, "greenhouse");
    assert.equal(snapshot.formDetected, true);
    const labels = snapshot.fields.map((field) => field.label);
    assert.ok(labels.some((label) => /first name/i.test(label)));
    assert.ok(labels.some((label) => /email/i.test(label)));
    assert.ok(labels.some((label) => /resume/i.test(label)));
    assert.equal(snapshot.humanBarriers.length, 0);
  } finally {
    await closeApplicationBrowser(snapshot.sessionId);
  }
});

test("greenhouse fixture fills recognized fields", async () => {
  const snapshot = await prepareApplicationForm({
    job: { url: jobUrl },
    profile,
    resume,
    pageUrl: fixtureUrl,
  });
  try {
    const firstName = snapshot.fields.find((field) =>
      /first name/i.test(field.label),
    );
    assert.equal(firstName.value, "Jane");
    const email = snapshot.fields.find((field) => /email/i.test(field.label));
    assert.equal(email.value, "jane@example.com");
    const fileField = snapshot.fields.find((field) => /resume/i.test(field.label));
    assert.equal(fileField.value, "resume.pdf");
    assert.ok(snapshot.filledCount >= 5);
  } finally {
    await closeApplicationBrowser(snapshot.sessionId);
  }
});

test("greenhouse fixture syncs a combobox hidden input", async () => {
  const snapshot = await prepareApplicationForm({
    job: { url: jobUrl },
    profile,
    resume,
    pageUrl: fixtureUrl,
  });
  try {
    const roleField = snapshot.fields.find((field) =>
      /role/i.test(field.label),
    );
    assert.ok(roleField);
    const refreshed = await updateApplicationForm(snapshot.sessionId, profile, [
      {
        frameIndex: roleField.frameIndex,
        index: roleField.index,
        type: roleField.type,
        label: roleField.label,
        value: "Backend Engineer",
      },
    ]);
    const updatedRole = refreshed.fields.find((field) =>
      /role/i.test(field.label),
    );
    assert.equal(updatedRole.value, "Backend Engineer");
  } finally {
    await closeApplicationBrowser(snapshot.sessionId);
  }
});

test("greenhouse fixture routes missing required fields to needs_help", async () => {
  const snapshot = await prepareApplicationForm({
    job: { url: jobUrl },
    profile,
    resume,
    pageUrl: fixtureUrl,
  });
  try {
    assert.ok(
      snapshot.unresolvedRequired.some((label) => /role|why/i.test(label)),
    );
    const roleField = snapshot.fields.find((field) =>
      /role/i.test(field.label),
    );
    assert.equal(roleField.status, "needs answer");
  } finally {
    await closeApplicationBrowser(snapshot.sessionId);
  }
});