// MCP-backed job source for the scan pipeline. Connected MCP connectors that
// expose a job-search tool are turned into providers so their jobs join the
// same normalize/dedupe/score pipeline as the built-in boards.
import { normalizeJob } from "./scanner.mjs";

function pickJobTool(connector) {
  const tools = Array.isArray(connector?.tools) ? connector.tools : [];
  const allowed = new Set(connector?.allowedTools || []);
  const candidates = tools
    .map((tool) => (typeof tool === "string" ? tool : tool?.name))
    .filter(Boolean)
    .filter((name) => allowed.has(name))
    .filter((name) => /job|search|find|listing/i.test(name));
  const preferred = candidates.find((name) =>
    /search.*job|job.*search|find.*job|job.*find/i.test(name),
  );
  return preferred || candidates[0] || null;
}

function extractJobs(result) {
  const raw = result?.result ?? result;
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw?.jobs)) return raw.jobs;
  if (Array.isArray(raw?.results)) return raw.results;
  if (Array.isArray(raw?.items)) return raw.items;
  if (Array.isArray(raw?.data)) return raw.data;
  if (Array.isArray(raw?.content)) {
    const out = [];
    for (const part of raw.content) {
      if (part?.type === "text" && typeof part.text === "string") {
        try {
          const parsed = JSON.parse(part.text);
          if (Array.isArray(parsed)) out.push(...parsed);
          else if (Array.isArray(parsed?.jobs)) out.push(...parsed.jobs);
          else if (Array.isArray(parsed?.results)) out.push(...parsed.results);
          else if (parsed && typeof parsed === "object") out.push(parsed);
        } catch {
          /* ignore non-JSON text blocks */
        }
      } else if (part && typeof part === "object") {
        out.push(part);
      }
    }
    return out;
  }
  return [];
}

function toRawJob(item) {
  if (!item || typeof item !== "object") return null;
  const title =
    item.title || item.job_title || item.name || item.position || "";
  const url =
    item.url || item.link || item.apply_url || item.job_url || item.href || "";
  if (!title || !url) return null;
  return {
    title,
    company:
      item.company || item.employer || item.company_name || item.organization || "",
    url,
    applyUrl: item.apply_url || item.applyUrl || item.url || url,
    location: item.location || item.city || item.region || "",
    remote: Boolean(item.remote),
    description:
      item.description || item.summary || item.snippet || item.details || "",
    salaryText: item.salary || item.compensation || item.pay || "",
    postedAt: item.posted_at || item.postedAt || item.date || item.created_at,
    externalId: item.id || item.job_id || item.externalId || "",
    employmentType: item.employment_type || item.type || item.job_type || "",
  };
}

export function buildMcpJobProviders({ manager, data, now = () => new Date() }) {
  const providers = [];
  for (const connector of data?.mcpConnectors || []) {
    if (connector?.status !== "connected") continue;
    const toolName = pickJobTool(connector);
    if (!toolName) continue;
    const connectorId = connector.id;
    const providerId = `mcp-${connectorId}`;
    const providerLabel = `MCP: ${connector.name || connectorId}`;
    providers.push({
      id: providerId,
      label: providerLabel,
      kind: "api",
      defaultEnabled: true,
      risk: "public-api",
      async fetch(_entry, _ctx) {
        let result;
        try {
          result = await manager.callTool({
            connectorId,
            toolName,
            args: { query: "software engineer", limit: 25 },
          });
        } catch (error) {
          throw new Error(`MCP ${connector.name || connectorId}: ${error.message}`);
        }
        try {
          await manager.markUsed({ connectorId, capability: "jobs" });
        } catch {
          /* tracking must not fail the scan */
        }
        const jobs = extractJobs(result)
          .map(toRawJob)
          .filter(Boolean)
          .map((raw) =>
            normalizeJob(raw, {
              provider: providerId,
              providerLabel,
              now: now(),
            }),
          )
          .filter(Boolean);
        return jobs;
      },
    });
  }
  return providers;
}

export const mcpJobProviders = buildMcpJobProviders;
export const createMcpJobProviders = buildMcpJobProviders;
export const McpJobProvider = buildMcpJobProviders;