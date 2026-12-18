import test from "node:test";
import assert from "node:assert/strict";
import { exchangeGoogleCode } from "../services/google-oauth.mjs";

test("Google token exchange sends client_secret only when given", async () => {
  const bodies = [];
  const fetchImpl = async (_url, options) => {
    bodies.push(options.body);
    return Response.json({ access_token: "a", expires_in: 3600 });
  };
  await exchangeGoogleCode({
    clientId: "cid",
    clientSecret: "shh",
    code: "c",
    codeVerifier: "v",
    redirectUri: "http://127.0.0.1:8765/oauth/google/callback",
    fetchImpl,
  });
  assert.equal(bodies[0].get("client_secret"), "shh");
  await exchangeGoogleCode({
    clientId: "cid",
    code: "c",
    codeVerifier: "v",
    redirectUri: "http://127.0.0.1:8765/oauth/google/callback",
    fetchImpl,
  });
  assert.equal(bodies[1].has("client_secret"), false);
});

test("Google token exchange surfaces client_secret is missing clearly", async () => {
  const fetchImpl = async () =>
    Response.json(
      { error: "invalid_request", error_description: "client_secret is missing." },
      { status: 400 },
    );
  await assert.rejects(
    exchangeGoogleCode({
      clientId: "cid",
      code: "c",
      codeVerifier: "v",
      redirectUri: "http://127.0.0.1:8765/oauth/google/callback",
      fetchImpl,
    }),
    /Google token exchange failed/,
  );
});
