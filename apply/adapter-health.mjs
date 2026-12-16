import fs from "node:fs/promises";
import path from "node:path";

export const ADAPTER_SPECS = Object.freeze([
  {
    name: "greenhouse",
    fixture: "greenhouse.html",
    requiredFields: ["first_name", "last_name", "email", "resume"],
    probeUrl: "https://boards.greenhouse.io/embed/job_app?for=stripe&token=1",
  },
  {
    name: "lever",
    fixture: "lever.html",
    requiredFields: ["name", "email", "resume"],
    probeUrl: "https://jobs.lever.co/leverdemo",
  },
  {
    name: "ashby",
    fixture: "ashby.html",
    requiredFields: [
      "_systemfield_name",
      "_systemfield_email",
      "_systemfield_resume",
    ],
    probeUrl: "https://jobs.ashbyhq.com/ashby",
  },
  {
    name: "workable",
    fixture: "workable.html",
    requiredFields: ["firstname", "lastname", "email", "resume"],
    probeUrl: "https://apply.workable.com/",
  },
]);

export function extractFixtureFields(html = "") {
  const fields = [];
  const tagRe = /<(input|textarea|select)\b([^>]*)>/gi;
  let match;
  while ((match = tagRe.exec(html))) {
    const tag = match[1].toLowerCase();
    const attrs = match[2];
    const name = (attrs.match(/\bname=["']([^"']+)["']/i) || [])[1];
    if (!name) continue;
    const type = (attrs.match(/\btype=["']([^"']+)["']/i) || [])[1] || tag;
    if (["hidden", "submit", "button"].includes(type.toLowerCase())) continue;
    const required = /\brequired\b/i.test(attrs);
    fields.push({ name, type: type.toLowerCase(), required });
  }
  return fields;
}

async function defaultReadFixture(fixturesDir, fixture) {
  return fs.readFile(path.join(fixturesDir, fixture), "utf8");
}

/**
 * Weekly adapter self-test: mapper check against saved HTML fixtures plus an
 * optional live read-only probe. Red adapters are auto-disabled and reported.
 */
export async function runAdapterSelfTest({
  fixturesDir = path.resolve("fixtures/adapters"),
  fixtures = null,
  readFixture = defaultReadFixture,
  fetchImpl = fetch,
  liveProbe = true,
  settings = {},
  data = null,
  now = new Date(),
} = {}) {
  const statuses = [];
  const notifications = [];
  const disabled = new Set(
    Array.isArray(settings.disabledAdapters) ? settings.disabledAdapters : [],
  );
  for (const spec of ADAPTER_SPECS) {
    const checks = [];
    let status = "green";
    const reasons = [];
    let html = fixtures?.[spec.name] ?? fixtures?.[spec.fixture];
    if (html === undefined) {
      try {
        html = await readFixture(fixturesDir, spec.fixture);
      } catch (error) {
        html = "";
        reasons.push(`Fixture missing: ${error.message}`);
      }
    }
    const fields = extractFixtureFields(html || "");
    const names = new Set(fields.map((field) => field.name));
    const missing = spec.requiredFields.filter((field) => !names.has(field));
    checks.push({
      name: "fixture_mapper",
      ok: missing.length === 0,
      detail: missing.length
        ? `Missing fields: ${missing.join(", ")}`
        : `${fields.length} fields mapped`,
    });
    if (missing.length) {
      status = "red";
      reasons.push(`Fixture mapping failed: missing ${missing.join(", ")}`);
    }
    if (liveProbe && status !== "red") {
      try {
        const response = await fetchImpl(spec.probeUrl, {
          method: "GET",
          redirect: "follow",
          signal: AbortSignal.timeout(8000),
          headers: { "user-agent": "NorthstarAdapterHealth/1.0" },
        });
        // 403/429 still means the host is reachable; only 5xx or network errors are amber.
        const ok = response.status < 500;
        checks.push({
          name: "live_probe",
          ok,
          detail: `GET ${spec.probeUrl} -> ${response.status}`,
        });
        if (!ok) {
          status = status === "red" ? "red" : "amber";
          reasons.push(`Live probe returned ${response.status}`);
        } else if (response.status >= 400) {
          status = status === "red" ? "red" : "amber";
          reasons.push(
            `Live probe returned ${response.status} (may be rate-limited)`,
          );
        }
      } catch (error) {
        checks.push({ name: "live_probe", ok: false, detail: error.message });
        status = status === "red" ? "red" : "amber";
        reasons.push(`Live probe failed: ${error.message}`);
      }
    } else if (!liveProbe) {
      checks.push({
        name: "live_probe",
        ok: true,
        skipped: true,
        detail: "skipped",
      });
    }
    if (status === "red") {
      if (!disabled.has(spec.name)) {
        disabled.add(spec.name);
        notifications.push({
          kind: "adapter_disabled",
          adapter: spec.name,
          message: `Adapter ${spec.name} disabled after health check failed: ${reasons.join("; ")}`,
          at: now.toISOString(),
        });
      }
    } else if (status === "green" && disabled.has(spec.name)) {
      // Recovered only when the fixture mapping passes again.
      if (!missing.length) disabled.delete(spec.name);
    }
    statuses.push({
      adapter: spec.name,
      status,
      checks,
      reasons,
      disabled: disabled.has(spec.name),
      checkedAt: now.toISOString(),
    });
  }
  const nextSettings = { ...settings, disabledAdapters: [...disabled] };
  if (data) {
    data.settings = { ...(data.settings || {}), ...nextSettings };
    data.adapterHealth = { statuses, checkedAt: now.toISOString() };
    if (notifications.length && Array.isArray(data.notifications)) {
      data.notifications.push(...notifications);
    }
  }
  return {
    statuses,
    notifications,
    disabledAdapters: [...disabled],
    settings: nextSettings,
    checkedAt: now.toISOString(),
    allGreen: statuses.every((item) => item.status === "green"),
  };
}

export function adapterHealthSummary(data = {}) {
  const statuses = data.adapterHealth?.statuses || [];
  const counts = { green: 0, amber: 0, red: 0 };
  for (const item of statuses)
    counts[item.status] = (counts[item.status] || 0) + 1;
  return { statuses, counts, checkedAt: data.adapterHealth?.checkedAt || null };
}
