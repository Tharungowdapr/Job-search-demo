import path from "node:path";
import { appendAudit } from "../core/audit.mjs";
import { createRegistry, providerPublicInfo } from "../sources/registry.mjs";
import { PROBE_TARGETS } from "../sources/probe-targets.mjs";
import { probeProvider } from "../scripts/probe.mjs";

export async function handleSources(ctx, req, res, url) {
  const { send, readJson, readState, writeState, DATA_DIR } = ctx;
  const p = url.pathname;
  if (!p.startsWith("/api/sources") && !p.startsWith("/api/companies"))
    return false;
  const data = (await readState()) || {};
  const registry = await createRegistry({
    healthPath: path.join(DATA_DIR, "provider-health.db"),
    settings: data.settings || {},
  });
  try {
    if (p === "/api/sources" && req.method === "GET") {
      const healthRows = registry.health.all();
      return send(res, 200, {
        providers: registry.providers.map((provider) =>
          providerPublicInfo(
            provider,
            data.settings || {},
            healthRows.find((row) => row.provider === provider.id),
          ),
        ),
        scanRuns: data.scanRuns || [],
        errors: registry.errors,
        note: "Opt-in providers (Instahyre, Internshala, Wellfound) stay off until the owner enables each one and accepts the notice.",
      });
    }
    if (p === "/api/sources/toggle" && req.method === "POST") {
      const body = (await readJson(req)) || {};
      const provider = registry.get(body.id);
      if (!provider) return send(res, 404, { error: "Unknown provider." });
      if (!data.settings) data.settings = {};
      data.settings.providers = data.settings.providers || {};
      data.settings.providerConsent = data.settings.providerConsent || {};
      const enabled = Boolean(body.enabled);
      if (!provider.defaultEnabled) {
        if (enabled && body.acceptNotice !== true)
          return send(res, 400, {
            error:
              "This provider is off by default. Confirm the notice: uses undocumented public endpoints; terms not verified; personal use; may break.",
            requiresNotice: true,
            notice:
              "Uses undocumented public endpoints; terms not verified; personal use; may break.",
          });
        data.settings.providerConsent[provider.id] = {
          accepted: enabled,
          acceptedAt: enabled ? new Date().toISOString() : null,
          notice:
            "Uses undocumented public endpoints; terms not verified; personal use; may break.",
        };
      }
      data.settings.providers[provider.id] = {
        ...(data.settings.providers[provider.id] || {}),
        enabled,
      };
      appendAudit(data, {
        actor: "owner",
        action: enabled ? "provider_enabled" : "provider_disabled",
        detail: `${provider.id}${!provider.defaultEnabled && enabled ? " (opt-in notice accepted)" : ""}`,
      });
      await writeState(data);
      return send(res, 200, {
        ok: true,
        provider: providerPublicInfo(
          provider,
          data.settings,
          registry.health.get(provider.id),
        ),
      });
    }
    if (p === "/api/sources/test" && req.method === "POST") {
      const body = (await readJson(req)) || {};
      const provider = registry.get(body.id);
      if (!provider) return send(res, 404, { error: "Unknown provider." });
      const result = await probeProvider(body.id, {
        registry,
        writeFixtures: false,
        targets: PROBE_TARGETS,
      });
      return send(res, 200, result);
    }
    if (p === "/api/companies" && req.method === "GET") {
      return send(res, 200, {
        companies: data.companies || [],
        watchlist: data.watchlist || [],
      });
    }
    if (p === "/api/companies" && req.method === "POST") {
      const body = (await readJson(req)) || {};
      const detected = registry.detect({
        careersUrl: body.careersUrl,
        url: body.careersUrl,
        company: body.company,
      });
      if (!detected)
        return send(res, 400, {
          error: "Could not detect a supported provider from that URL.",
        });
      const entry = {
        provider: detected.provider,
        company: body.company || detected.board,
        board: detected.board,
        slug: detected.board,
        careersUrl: body.careersUrl,
      };
      const preview = await registry.runProvider(detected.provider, [entry]);
      if (body.confirm === true) {
        data.companies = data.companies || [];
        data.companies.push({ ...entry, addedAt: new Date().toISOString() });
        appendAudit(data, {
          actor: "owner",
          action: "company_added",
          detail: `${entry.company} (${entry.provider})`,
        });
        await writeState(data);
      }
      return send(res, 200, {
        detected,
        entry,
        preview: {
          ok: preview.ok,
          count: preview.count,
          jobs: (preview.jobs || []).slice(0, 5),
        },
        added: body.confirm === true,
      });
    }
    return false;
  } finally {
    registry.close();
  }
}
