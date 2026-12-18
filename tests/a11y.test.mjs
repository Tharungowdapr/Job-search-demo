import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync("index.html", "utf8");
const css = fs.readFileSync("web/design.css", "utf8");

test("app shell has language, viewport, skip link and CSP", () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /name="viewport"/);
  assert.match(html, /class="skip-link" href="#main"/);
  assert.match(html, /Content-Security-Policy/);
});

test("dialogs have accessible names and focus styles exist", () => {
  for (const match of html.matchAll(/<dialog\b[^>]*>/g)) {
    assert.match(match[0], /aria-label=|aria-labelledby=/, match[0]);
  }
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion/);
});

test("images in app markup have alt text", () => {
  for (const match of html.matchAll(/<img\b[^>]*>/g)) {
    assert.match(match[0], /\balt=/, match[0]);
  }
});
