import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const catalog = JSON.parse(
  await fs.readFile(new URL("../seed/companies.json", import.meta.url), "utf8"),
);

test("starter catalog keeps 150 attributed candidates and extends to 300+ India-friendly entries", () => {
  const original = catalog.companies.filter((company) => company.lastCrawled);
  assert.equal(original.length, 150);
  assert.ok(catalog.companies.length >= 300);
  assert.equal(catalog.source.license, "CC-BY-4.0");
  assert.match(
    catalog.source.url,
    /github\.com\/fyrosofttech\/lastroundai-hiring-data/,
  );
  const keys = original.map(
    (company) => `${company.provider}:${company.board}`,
  );
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(
    original.every(
      (company) =>
        ["greenhouse", "lever", "ashby"].includes(company.provider) &&
        /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(company.board) &&
        /^2026-0[78]-\d{2}$/.test(company.lastCrawled),
    ),
  );
});

test("shell has five pages plus status and help chips, and no giant inline markup", async () => {
  const html = await fs.readFile(
    new URL("../index.html", import.meta.url),
    "utf8",
  );
  // Each of the five pages appears in the desktop side nav and the mobile tab bar.
  for (const route of [
    "today",
    "jobs",
    "applications",
    "profile",
    "settings",
  ]) {
    assert.equal(
      html.split(`data-route="${route}"`).length - 1,
      2,
      `${route} should appear in the side nav and the mobile tab bar`,
    );
  }
  for (const id of ["status-chip", "help-chip", "page-root", "page-title"]) {
    assert.equal(
      html.split(`id="${id}"`).length - 1,
      1,
      `${id} should appear once`,
    );
  }
  assert.ok(
    html.length < 20_000,
    "Index shell stays small; pages live in web/pages modules.",
  );
});

test("companies live under Settings > Advanced with an Add company shortcut on Jobs", async () => {
  const [advanced, jobs, store] = await Promise.all([
    fs.readFile(
      new URL("../web/pages/settings-advanced.js", import.meta.url),
      "utf8",
    ),
    fs.readFile(new URL("../web/pages/jobs.js", import.meta.url), "utf8"),
    fs.readFile(new URL("../web/store.js", import.meta.url), "utf8"),
  ]);
  assert.match(advanced, /Company list/);
  assert.match(advanced, /\/api\/companies/);
  assert.match(jobs, /jobs-add-company/);
  assert.match(jobs, /Add company/);
  assert.match(store, /\/api\/sources\/scan/);
});
