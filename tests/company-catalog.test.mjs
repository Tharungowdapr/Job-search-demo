import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const catalog = JSON.parse(
  await fs.readFile(new URL("../seed/companies.json", import.meta.url), "utf8"),
);

test("starter catalog contains 150 attributed, historically checked public board candidates", () => {
  assert.equal(catalog.companies.length, 150);
  assert.equal(catalog.source.license, "CC-BY-4.0");
  assert.match(
    catalog.source.url,
    /github\.com\/fyrosofttech\/lastroundai-hiring-data/,
  );
  const keys = catalog.companies.map(
    (company) => `${company.provider}:${company.board}`,
  );
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(
    catalog.companies.every(
      (company) =>
        ["greenhouse", "lever", "ashby"].includes(company.provider) &&
        /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(company.board) &&
        /^2026-0[78]-\d{2}$/.test(company.lastCrawled),
    ),
  );
});

test("settings page exposes one catalog search and no duplicate feed controls", async () => {
  const html = await fs.readFile(
    new URL("../index.html", import.meta.url),
    "utf8",
  );
  for (const id of [
    "company-seed-search",
    "company-seed-results",
    "company-seed-add",
    "source-weworkremotely",
    "source-hackernews",
  ]) {
    assert.equal(
      html.split(`id="${id}"`).length - 1,
      1,
      `${id} should appear once`,
    );
  }
});
