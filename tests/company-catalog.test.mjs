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
