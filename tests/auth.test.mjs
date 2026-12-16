import test from "node:test";
import assert from "node:assert/strict";
import {
  createAuth,
  generateTotp,
  hashPassword,
  verifyPassword,
  verifyTotp,
} from "../services/auth.mjs";

test("password hashing verifies correctly and rejects bad passwords", () => {
  const hash = hashPassword("correct horse battery staple");
  assert.match(hash, /^scrypt\$[a-f0-9]+\$[a-f0-9]+$/);
  assert.equal(verifyPassword("correct horse battery staple", hash), true);
  assert.equal(verifyPassword("wrong", hash), false);
  assert.equal(verifyPassword("x", "not-a-hash"), false);
});

test("TOTP matches the RFC 6238 SHA1 test vector and validates windows", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(generateTotp(secret, { time: 59_000, digits: 8 }), "94287082");
  const code = generateTotp("JBSWY3DPEHPK3PXP", { time: 1_700_000_000_000 });
  assert.equal(
    verifyTotp("JBSWY3DPEHPK3PXP", code, { time: 1_700_000_000_000 }),
    true,
  );
  assert.equal(
    verifyTotp("JBSWY3DPEHPK3PXP", code, { time: 1_700_000_000_000 + 90_000 }),
    false,
  );
  assert.equal(verifyTotp("JBSWY3DPEHPK3PXP", "12345", {}), false);
});

test("hosted auth requires password + TOTP and issues a signed session cookie", () => {
  const now = () => 1_700_000_000_000;
  const secret = "JBSWY3DPEHPK3PXP";
  const env = {
    NORTHSTAR_PASSWORD_HASH: hashPassword("s3cret-pass"),
    NORTHSTAR_TOTP_SECRET: secret,
    SESSION_SECRET: "session-signing-secret",
  };
  const auth = createAuth({ env, now });
  assert.equal(auth.enabled, true);
  assert.equal(auth.verifySession(""), false);
  assert.equal(
    auth.login({ password: "bad", totp: generateTotp(secret, { time: now() }) })
      .ok,
    false,
  );
  assert.equal(
    auth.login({ password: "s3cret-pass", totp: "000000" }).ok,
    false,
  );
  const result = auth.login({
    password: "s3cret-pass",
    totp: generateTotp(secret, { time: now() }),
  });
  assert.equal(result.ok, true);
  const cookie = result.cookie.split(";")[0];
  assert.equal(auth.verifySession(cookie), true);
  const tampered = cookie.slice(0, -1) + (cookie.endsWith("a") ? "b" : "a");
  assert.equal(auth.verifySession(tampered), false);
  assert.equal(
    createAuth({ env: {}, now }).verifySession(""),
    true,
    "local mode without auth stays open",
  );
});
