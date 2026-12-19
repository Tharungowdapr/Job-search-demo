import path from "node:path";
import { appendAudit } from "../core/audit.mjs";
import { createRegistry, loadProviders, providerPublicInfo } from "../sources/registry.mjs";
import { createMcpManager } from "../mcp/manager.mjs";
import { createSdkMcpClient } from "../mcp/sdk-client.mjs";
import { buildMcpJobProviders } from "../sources/mcp-provider.mjs";
import { PROBE_TARGETS } from "../sources/probe-targets.mjs";
import { probeProvider } from "../scripts/probe.mjs";
import { loadCatalogEntries } from "../scripts/scan.mjs";
import { runScan } from "../sources/scanner.mjs";
import { updateBoardHealth } from "../sources/upkeep.mjs";
import { runPostScan } from "../core/review.mjs";

let scanInProgress = false;

function sampleEntries(entriesByProvider, limit) {
  const sampled = {};
  const providerIds = Object.keys(entriesByProvider);
  let taken = 0;
  let index = 0;
  while (taken < limit) {
    let progressed = false;
    for (const id of providerIds) {
      const list = entriesByProvider[id] || [];
      if (index < list.length && taken < limit) {
        sampled[id] = sampled[id] || [];
        sampled[id].push(list[index]);
        taken += 1;
        progressed = true;
      }
    }
    if (!progressed) break;
    index += 1;
  }
  for (const id of providerIds) entriesByProvider[id] = sampled[id] || [];
  return entriesByProvider;
}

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
    if (p === "/api/sources/scan" && req.method === "POST") {
      if (scanInProgress)
        return send(res, 409, {
          error: "A search is already running. Wait for it to finish.",
        });
      const body = (await readJson(req, 10_000).catch(() => ({}))) || {};
      scanInProgress = true;
      try {
        if (!Array.isArray(data.jobs)) data.jobs = [];
        if (!data.settings) data.settings = {};
        const limit = Math.min(200, Math.max(1, Number(body.limit) || 80));
        const sinceDays = Math.min(60, Math.max(1, Number(body.since) || 7));
        const entriesByProvider = await loadCatalogEntries();
        // Wire connected MCP job sources into the same scan pipeline.
        const mcpManager = createMcpManager({
          workspace: { read: ctx.readState, write: ctx.writeState },
          clientFactory: createSdkMcpClient,
          secretVault: ctx.secretVault || null,
        });
        for (const connector of data.mcpConnectors || []) {
          if (connector.status === "connected") {
            try {
              await mcpManager.connect({ connectorId: connector.id });
            } catch {
              /* Keep the scan running even if one connector fails. */
            }
          }
        }
        const mcpProviders = buildMcpJobProviders({
          manager: mcpManager,
          data,
          now: () => new Date(),
        });
        const loaded = await loadProviders();
        const scanRegistry = await createRegistry({
          healthPath: path.join(DATA_DIR, "provider-health.db"),
          settings: data.settings || {},
          providers: [...loaded.providers, ...mcpProviders],
        });
        for (const provider of scanRegistry.providers) {
          if (!entriesByProvider[provider.id]?.length)
            entriesByProvider[provider.id] = [{ provider: provider.id }];
        }
        sampleEntries(entriesByProvider, limit);
        const now = new Date();
        const result = await runScan({
          registry: scanRegistry,
          data,
          profile: data.structuredProfile || data.profile || null,
          entriesByProvider,
          now,
          sinceDays,
          company: null,
          dryRun: false,
          verify: false,
          checkpoint: data.scanCheckpoint || null,
          onCheckpoint: async (state) => {
            data.scanCheckpoint = state;
            await writeState(data);
          },
        });
        data.scanCheckpoint = null;
        updateBoardHealth({
          data,
          perProvider: result.summary.perProvider,
          now,
        });
        const post = runPostScan(data, { now });
        appendAudit(data, {
          actor: "owner",
          action: "manual_scan",
          details: {
            limit,
            sinceDays,
            newJobs: result.summary.newJobs,
            checkedBoards: result.summary.checkedBoards,
          },
        });
        await writeState(data);
        return send(res, 200, {
          ok: true,
          summary: {
            checkedBoards: result.summary.checkedBoards,
            newJobs: result.summary.newJobs,
            failed: result.summary.failed,
            blockedByGuard: result.summary.blockedByGuard,
            interrupted: Boolean(result.summary.interrupted),
            reviewed: post.reviewed,
            scored: post.scored,
            digestItems: post.digestItems,
          },
          perProvider: result.summary.perProvider || [],
          totalJobs: data.jobs.length,
        });
      } catch (error) {
        return send(res, 500, {
          error: `Search failed: ${String(error?.message || "unknown error").slice(0, 240)}`,
        });
      } finally {
        scanInProgress = false;
      }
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
        explicitlySet: true,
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
      const board = detected.board || detected.slug || detected.tenant || "";
      const entry = {
        provider: detected.provider,
        company: body.company || detected.company || board,
        board,
        slug: detected.slug || detected.board || detected.tenant || "",
        careersUrl: body.careersUrl,
        ...(detected.tenant ? { tenant: detected.tenant } : {}),
        ...(detected.site ? { site: detected.site } : {}),
        ...(detected.host ? { host: detected.host } : {}),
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
