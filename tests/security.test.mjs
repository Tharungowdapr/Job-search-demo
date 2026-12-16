import test from "node:test";
import assert from "node:assert/strict";
import {
  CSRF_COOKIE,
  CSRF_HEADER,
  isAllowedHost,
  issueCsrfCookie,
  parseCookies,
  validateRequest,
} from "../services/security.mjs";

const PORT = 8765;

test("host check rejects unknown hosts and accepts loopback on our port", () => {
  assert.equal(isAllowedHost("127.0.0.1:8765", PORT), true);
  assert.equal(isAllowedHost("localhost:8765", PORT), true);
  assert.equal(isAllowedHost("evil.example:8765", PORT), false);
  assert.equal(isAllowedHost("127.0.0.1:9999", PORT), false);
  assert.equal(isAllowedHost("", PORT), false);
  assert.equal(isAllowedHost("127.0.0.1.evil.com:8765", PORT), false);
});

test("mutating requests need matching double-submit CSRF cookie and header", () => {
  const base = { host: "127.0.0.1:8765", origin: "http://127.0.0.1:8765" };
  assert.equal(
    validateRequest({ method: "POST", headers: base }, { port: PORT }).ok,
    false,
  );
  const authed = {
    method: "POST",
    headers: {
      ...base,
      cookie: `${CSRF_COOKIE}=token-1234567890`,
      [CSRF_HEADER]: "token-1234567890",
    },
  };
  assert.equal(validateRequest(authed, { port: PORT }).ok, true);
  const mismatch = {
    ...authed,
    headers: { ...authed.headers, [CSRF_HEADER]: "other" },
  };
  assert.equal(validateRequest(mismatch, { port: PORT }).ok, false);
  const badOrigin = {
    ...authed,
    headers: { ...authed.headers, origin: "http://evil.example" },
  };
  assert.equal(validateRequest(badOrigin, { port: PORT }).ok, false);
});

test("GET requests are allowed from loopback without CSRF and cookie is issued once", () => {
  const req = {
    method: "GET",
    headers: { host: "127.0.0.1:8765" },
  };
  assert.equal(validateRequest(req, { port: PORT }).ok, true);
  const cookie = issueCsrfCookie(req);
  assert.match(cookie, new RegExp(`^${CSRF_COOKIE}=[a-f0-9]{48};`));
  const again = issueCsrfCookie({
    method: "GET",
    headers: { host: "127.0.0.1:8765", cookie: cookie.split(";")[0] },
  });
  assert.equal(again, null);
  assert.equal(parseCookies("a=1; b=x%20y")["b"], "x y");
});
