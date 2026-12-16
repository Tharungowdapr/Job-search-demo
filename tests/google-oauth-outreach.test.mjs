import test from "node:test";
import assert from "node:assert/strict";
import {
  GOOGLE_SCOPES,
  buildGoogleAuthUrl,
  createOAuthStateStore,
  createPkce,
  exchangeGoogleCode,
  loopbackRedirectUri,
  refreshGoogleToken,
} from "../services/google-oauth.mjs";
import {
  draftOutreach,
  peopleSearchLinks,
  scheduleFollowUp,
  wordCount,
} from "../outreach/drafts.mjs";
import {
  filterApplications,
  sortApplications,
  trackerCsv,
} from "../tracker/export.mjs";

test("Google OAuth loopback + PKCE flow validates state and exchanges tokens", async () => {
  const pkce = createPkce();
  assert.equal(pkce.method, "S256");
  assert.ok(pkce.verifier.length >= 43);
  assert.ok(pkce.challenge.length >= 43);

  const now = () => 1_800_000_000_000;
  const store = createOAuthStateStore({ now });
  const created = store.create({ feature: "gmail" });
  const url = new URL(
    buildGoogleAuthUrl({
      clientId: "123-abc.apps.googleusercontent.com",
      redirectUri: loopbackRedirectUri(8765),
      scopes: [GOOGLE_SCOPES.gmailRead, GOOGLE_SCOPES.calendar],
      state: created.state,
      codeChallenge: created.challenge,
    }),
  );
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.match(url.searchParams.get("scope"), /gmail\.readonly/);
  assert.equal(
    url.searchParams.get("redirect_uri"),
    "http://127.0.0.1:8765/oauth/google/callback",
  );

  const wrong = store.consume({ state: "wrong-state", code: "abc" });
  assert.equal(wrong.ok, false);
  const right = store.consume({ state: created.state, code: "abc" });
  assert.equal(right.ok, true);
  assert.equal(right.entry.verifier, created.verifier);
  assert.equal(store.consume({ state: created.state, code: "abc" }).ok, false);

  const calls = [];
  const exchange = await exchangeGoogleCode({
    clientId: "123-abc.apps.googleusercontent.com",
    code: "abc",
    codeVerifier: created.verifier,
    redirectUri: loopbackRedirectUri(8765),
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), body: String(init.body) });
      return new Response(
        JSON.stringify({
          access_token: "access-1",
          refresh_token: "refresh-1",
          expires_in: 3600,
          scope: "gmail.readonly",
        }),
        { status: 200 },
      );
    },
  });
  assert.equal(exchange.accessToken, "access-1");
  assert.equal(exchange.refreshToken, "refresh-1");
  assert.match(calls[0].body, /code_verifier=/);
  assert.match(calls[0].body, /grant_type=authorization_code/);

  const refreshed = await refreshGoogleToken({
    clientId: "123-abc.apps.googleusercontent.com",
    refreshToken: "refresh-1",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ access_token: "access-2", expires_in: 3600 }),
        { status: 200 },
      ),
  });
  assert.equal(refreshed.accessToken, "access-2");
  assert.equal(refreshed.refreshToken, "refresh-1");
});

test("outreach drafts are under 90 words, grounded in confirmed facts, with people-search links", () => {
  const job = { title: "Backend Engineer", company: "Acme" };
  const profile = {
    fullname: "Jane Doe",
    skills: ["Python", "FastAPI"],
    experience: [{ title: "Backend Intern", company: "OldCo" }],
  };
  const draft = draftOutreach({
    kind: "referral",
    job,
    contact: { name: "Priya Sharma" },
    profile,
    college: "Example Institute",
  });
  assert.ok(wordCount(draft.body) <= 90);
  assert.equal(draft.supported, true);
  assert.match(draft.body, /Priya/);
  assert.match(draft.body, /Python/);
  assert.match(draft.subject, /Backend Engineer/);
  const links = peopleSearchLinks({
    company: "Acme",
    role: "Backend Engineer",
    college: "Example Institute",
  });
  assert.equal(links.length, 3);
  assert.ok(
    links.every((link) =>
      /^https:\/\/(www\.)?(google|linkedin)\.com/.test(link.url),
    ),
  );

  const data = { followups: [] };
  const now = new Date("2026-12-16T10:00:00Z");
  const followup = scheduleFollowUp({
    data,
    applicationId: "app-1",
    draft: draft.body,
    now,
  });
  assert.equal(
    followup.dueAt,
    new Date(now.getTime() + 7 * 86_400_000).toISOString(),
  );
  // Duplicate pending follow-up is not created.
  assert.equal(
    scheduleFollowUp({ data, applicationId: "app-1", now }).id,
    followup.id,
  );
});

test("tracker filters, multi-column sort and CSV export are formula-safe", () => {
  const apps = [
    {
      id: "a1",
      company: "Acme",
      jobTitle: "Backend Engineer",
      state: "interview",
      adapter: "greenhouse",
      score: 80,
      updatedAt: "2026-12-15T10:00:00Z",
    },
    {
      id: "a2",
      company: "=HYPERLINK(evil)",
      jobTitle: "ML Engineer",
      state: "submitted",
      adapter: "lever",
      score: 70,
      updatedAt: "2026-12-16T10:00:00Z",
    },
  ];
  assert.equal(filterApplications(apps, { status: "interview" }).length, 1);
  assert.equal(filterApplications(apps, { search: "ml engineer" }).length, 1);
  assert.equal(filterApplications(apps, { source: "lever" }).length, 1);
  assert.equal(filterApplications(apps, { minScore: 75 }).length, 1);
  const sorted = sortApplications(apps, [
    { field: "score", direction: "desc" },
    { field: "company", direction: "asc" },
  ]);
  assert.equal(sorted[0].id, "a1");
  const csv = trackerCsv(apps);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv, /'=HYPERLINK\(evil\)/);
});
