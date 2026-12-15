import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchAshbyBoard,
  fetchJson,
  fetchHackerNewsHiring,
  fetchSmartRecruitersBoard,
  fetchWeWorkRemotely,
  JOB_SOURCE_NAMES,
  JobSource,
  parseBoardInput,
  promptTerms,
  rankJobForPrompt,
  removeDeadBoards,
} from "../sources.mjs";

test("source registry exposes supported read-only job board sources", () => {
  assert.ok(JOB_SOURCE_NAMES.includes("Greenhouse"));
  assert.ok(JOB_SOURCE_NAMES.includes("Ashby"));
  assert.equal(new JobSource("Ashby", async () => []).name, "Ashby");
  assert.throws(() => new JobSource("Unknown", async () => []), TypeError);
});

test("prompt relevance ranks title matches above description-only mentions and explains why", () => {
  const terms = promptTerms(
    "Find entry-level backend engineer remote from India with Python",
  );
  assert.ok(terms.includes("backend"));
  assert.ok(terms.includes("python"));
  assert.ok(!terms.includes("entry"));
  const titleMatch = rankJobForPrompt(
    { title: "Backend Engineer", description: "Python APIs" },
    terms,
  );
  const descriptionMatch = rankJobForPrompt(
    { title: "Software Engineer", description: "Backend role using Python" },
    terms,
  );
  assert.ok(titleMatch.score > descriptionMatch.score);
  assert.ok(
    titleMatch.reasons.some((reason) => /Title matches “backend”/.test(reason)),
  );
});

test("profile relevance score is bounded and leaves eligibility decisions independent", () => {
  const result = rankJobForPrompt(
    {
      title: "Senior Backend Engineer",
      description: "Python backend and remote",
    },
    ["backend", "python", "remote"],
  );
  assert.ok(result.score > 0 && result.score <= 100);
  assert.ok(result.reasons.length > 0);
});

test("board input detects supported public ATS career URLs without accepting arbitrary hosts", () => {
  assert.deepEqual(
    parseBoardInput("https://jobs.ashbyhq.com/example-company/123"),
    {
      provider: "ashby",
      board: "example-company",
    },
  );
  assert.deepEqual(parseBoardInput("smartrecruiters:example"), {
    provider: "smartrecruiters",
    board: "example",
  });
  assert.equal(parseBoardInput("https://unknown.example/careers"), null);
  assert.equal(parseBoardInput("http://jobs.lever.co/example"), null);
});

test("only permanently missing public boards are removed from the saved list", () => {
  const sources = [
    { provider: "greenhouse", board: "closed" },
    { provider: "lever", board: "temporarily-down" },
    { provider: "ashby", board: "active" },
  ];
  assert.deepEqual(
    removeDeadBoards(sources, [
      { provider: "greenhouse", board: "closed", error: { status: 404 } },
      { provider: "lever", board: "temporarily-down", error: { status: 503 } },
    ]),
    [sources[1], sources[2]],
  );
});

test("Ashby adapter normalizes public jobs and excludes unlisted jobs", async () => {
  const result = await fetchAshbyBoard("example-board", {
    fetchImpl: async (url) => {
      assert.match(url, /includeCompensation=true/);
      return Response.json({
        jobs: [
          {
            id: "role-1",
            title: "Backend Engineer",
            location: "Remote — India",
            descriptionPlain: "Build reliable APIs",
            jobUrl: "https://jobs.ashbyhq.com/example/role-1",
            publishedAt: "2026-12-01T00:00:00Z",
            isListed: true,
            isRemote: true,
          },
          {
            title: "Hidden",
            isListed: false,
            jobUrl: "https://example.com/hidden",
          },
        ],
        compensation: { scrapeableCompensationSalarySummary: "USD 90k" },
      });
    },
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].source, "Ashby");
  assert.equal(result[0].remote, true);
  assert.equal(result[0].compensation, "USD 90k");
});

test("SmartRecruiters adapter requests only public listings and normalizes pagination", async () => {
  const result = await fetchSmartRecruitersBoard("example", {
    fetchImpl: async (url) => {
      assert.match(url, /destination=PUBLIC/);
      return Response.json({
        content: [
          {
            id: "post-2",
            name: "ML Engineer",
            ref: "https://jobs.smartrecruiters.com/example/2",
            location: { fullLocation: "Bengaluru, India" },
            releasedDate: "2026-12-01T00:00:00Z",
          },
        ],
        totalFound: 1,
      });
    },
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].source, "SmartRecruiters");
  assert.equal(result[0].location, "Bengaluru, India");
});

test("We Work Remotely RSS adapter returns attributed public postings", async () => {
  const jobs = await fetchWeWorkRemotely({
    fetchImpl: async () =>
      new Response(
        `<rss><channel><item><title>Example Co: Backend Engineer</title><link>https://weworkremotely.com/jobs/42</link><description><![CDATA[Build APIs &amp; services]]></description><pubDate>Mon, 14 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`,
      ),
  });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].company, "Example Co");
  assert.equal(jobs[0].sourceName, "We Work Remotely");
  assert.equal(jobs[0].title, "Backend Engineer");
});

test("Hacker News source reads hiring thread comments through Algolia", async () => {
  let request = 0;
  const jobs = await fetchHackerNewsHiring({
    fetchImpl: async (url) => {
      request += 1;
      if (url.includes("search?tags=story")) {
        return Response.json({
          hits: [
            {
              objectID: "thread-1",
              title: "Ask HN: Who is hiring? December 2026",
              created_at_i: 10,
            },
          ],
        });
      }
      return Response.json({
        hits: [
          {
            objectID: "comment-1",
            comment_text:
              "ExampleCo | Backend Engineer | Remote from India | Apply: https://example.com/apply",
            created_at: "2026-12-14T10:00:00Z",
          },
        ],
        nbHits: 1,
      });
    },
  });
  assert.equal(request, 2);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].sourceName, "Hacker News Who is Hiring");
  assert.match(jobs[0].description, /Remote from India/);
});

test("HTTP client retries temporary failures, honors ETag and uses feed cache", async () => {
  const url = "https://sources.test/cache-etag";
  let calls = 0;
  const options = {
    retryBaseMs: 1,
    sleep: async () => {},
    now: () => 1_000,
    fetchImpl: async (_url, request) => {
      calls += 1;
      if (calls === 1) return new Response("busy", { status: 503 });
      if (calls === 3) {
        assert.equal(request.headers["If-None-Match"], '"v1"');
        return new Response(null, { status: 304, headers: { etag: '"v1"' } });
      }
      return Response.json({ jobs: ["one"] }, { headers: { etag: '"v1"' } });
    },
  };
  assert.deepEqual(await fetchJson(url, options), { jobs: ["one"] });
  assert.deepEqual(await fetchJson(url, options), { jobs: ["one"] });
  assert.equal(calls, 3);
  assert.deepEqual(
    await fetchJson("https://sources.test/cache-ttl", {
      ...options,
      cacheTtlMs: 60_000,
      fetchImpl: async () => {
        calls += 1;
        return Response.json({ jobs: ["cached"] });
      },
    }),
    { jobs: ["cached"] },
  );
});

test("HTTP client opens a circuit after repeated source failures", async () => {
  const url = "https://circuit.test/jobs";
  let calls = 0;
  const options = {
    retryBaseMs: 1,
    sleep: async () => {},
    now: () => 10_000,
    fetchImpl: async () => {
      calls += 1;
      return new Response("down", { status: 503 });
    },
  };
  for (let run = 0; run < 3; run += 1)
    await assert.rejects(fetchJson(url, options));
  const before = calls;
  await assert.rejects(fetchJson(url, options), /circuit is open/);
  assert.equal(calls, before);
});
