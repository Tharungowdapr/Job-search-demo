// MCP-backed job source for the scan pipeline. Connected MCP connectors that
// expose a job-search tool are turned into providers so their jobs join the
// same normalize/dedupe/score pipeline as the built-in boards.
import { normalizeJob } from "./scanner.mjs";

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function toolSchema(tool) {
  return tool?.inputSchema || tool?.input_schema || tool?.parameters || null;
}

function schemaProperties(tool) {
  const schema = toolSchema(tool);
  return schema && typeof schema === "object" && schema.properties
    ? schema.properties
    : {};
}

function schemaRequired(tool) {
  const schema = toolSchema(tool);
  return Array.isArray(schema?.required) ? schema.required : [];
}

function scoreJobTool(tool) {
  const name = normalizeText(tool?.name);
  const description = normalizeText(tool?.description);
  const propertyText = normalizeText(Object.keys(schemaProperties(tool)).join(" "));
  const haystack = `${name} ${description} ${propertyText}`;
  let score = 0;
  if (/search|find|list|query|discover|lookup/.test(haystack)) score += 4;
  if (/job|posting|listing|vacancy|career|position|opening/.test(haystack))
    score += 4;
  if (/search.*job|job.*search|find.*job|job.*find/.test(name.replace(/\s+/g, " ")))
    score += 5;
  if (tool?.gated) score -= 10;
  if (Object.keys(schemaProperties(tool)).length) score += 1;
  return score;
}

export function discoverJobSearchTool(connector) {
  const tools = Array.isArray(connector?.tools) ? connector.tools : [];
  const allowed = new Set(connector?.allowedTools || []);
  const candidates = tools
    .filter((tool) => tool && tool.name)
    .filter((tool) => !allowed.size || allowed.has(tool.name))
    .filter((tool) => !tool.gated)
    .map((tool) => ({ tool, score: scoreJobTool(tool) }))
    .filter((entry) => entry.score >= 4)
    .sort((a, b) => b.score - a.score);
  if (candidates.length) return candidates[0].tool;
  // Fall back to the older name-only heuristic for connectors without schemas.
  const legacy = tools
    .filter((tool) => tool && tool.name)
    .filter((tool) => !allowed.size || allowed.has(tool.name))
    .map((tool) => (typeof tool === "string" ? tool : tool.name))
    .filter((name) => /job|search|find|listing/i.test(name));
  const preferred = legacy.find((name) =>
    /search.*job|job.*search|find.*job|job.*find/i.test(name),
  );
  const legacyName = preferred || legacy[0] || null;
  if (!legacyName) return null;
  return tools.find((tool) => tool?.name === legacyName) || { name: legacyName };
}

function defaultQuery(data) {
  const profile = data?.structuredProfile || data?.profile || {};
  const roles =
    profile.roles ||
    (Array.isArray(profile.preferences?.roleFamilies)
      ? profile.preferences.roleFamilies.join(" ")
      : "") ||
    profile.title ||
    "";
  const skills = Array.isArray(profile.skills)
    ? profile.skills
        .map((skill) => (typeof skill === "string" ? skill : skill?.name))
        .filter(Boolean)
        .join(" ")
    : profile.skills || "";
  const query = `${roles} ${skills}`.trim();
  return query || "software engineer";
}

function isQueryProperty(name, spec) {
  const haystack = normalizeText(`${name} ${spec?.description} ${spec?.title}`);
  return /query|search|keyword|keywords|term|terms|text|q/.test(haystack);
}

function isLimitProperty(name, spec) {
  const haystack = normalizeText(`${name} ${spec?.description} ${spec?.title}`);
  return /limit|count|max|size|page size|per page|number/.test(haystack);
}

function isLocationProperty(name, spec) {
  const haystack = normalizeText(`${name} ${spec?.description} ${spec?.title}`);
  return /location|city|region|where|place/.test(haystack);
}

function chooseLimit(spec, desired = 25) {
  let value = desired;
  if (typeof spec?.default === "number") value = spec.default;
  if (typeof spec?.maximum === "number")
    value = Math.min(value, spec.maximum);
  if (typeof spec?.minimum === "number")
    value = Math.max(value, spec.minimum);
  return Math.max(1, Math.round(value));
}

export function buildToolArgs(tool, data) {
  const schema = toolSchema(tool);
  const properties = schemaProperties(tool);
  const required = schemaRequired(tool);
  const query = defaultQuery(data);
  const profile = data?.structuredProfile || data?.profile || {};
  const args = {};
  let queryAssigned = false;

  for (const [name, spec] of Object.entries(properties)) {
    const safeSpec = spec && typeof spec === "object" ? spec : {};
    if (isQueryProperty(name, safeSpec)) {
      args[name] = query;
      queryAssigned = true;
    } else if (isLimitProperty(name, safeSpec)) {
      args[name] = chooseLimit(safeSpec, 25);
    } else if (isLocationProperty(name, safeSpec) && profile.city) {
      args[name] = profile.city;
    } else if (safeSpec.default !== undefined) {
      args[name] = safeSpec.default;
    } else if (Array.isArray(safeSpec.enum) && safeSpec.enum.length) {
      args[name] = safeSpec.enum[0];
    }
  }

  // Make sure every required field has a value, using the query as a safe
  // default for required text fields.
  for (const name of required) {
    if (args[name] !== undefined) continue;
    const spec = properties[name] || {};
    if (spec.type === "string") {
      args[name] = query;
      queryAssigned = true;
    } else if (spec.type === "number" || spec.type === "integer") {
      args[name] = chooseLimit(spec, 25);
    } else if (Array.isArray(spec.enum) && spec.enum.length) {
      args[name] = spec.enum[0];
    }
  }

  // If the schema has properties but none looked like a query, use the first
  // required (or first) string property as the query carrier.
  if (!queryAssigned) {
    const stringProps = Object.entries(properties).filter(
      ([, spec]) => (spec?.type || "string") === "string",
    );
    const target =
      stringProps.find(([name]) => required.includes(name)) || stringProps[0];
    if (target) {
      args[target[0]] = query;
      queryAssigned = true;
    }
  }

  // Keep backward compatibility for schema-less tools.
  if (!Object.keys(properties).length) {
    return { query, limit: 25 };
  }
  return args;
}

export function buildMcpJobProviders({ manager, data, now = () => new Date() }) {
  const providers = [];
  for (const connector of data?.mcpConnectors || []) {
    if (connector?.status !== "connected") continue;
    const tool = discoverJobSearchTool(connector);
    if (!tool?.name) continue;
    const connectorId = connector.id;
    const providerId = `mcp-${connectorId}`;
    const providerLabel = `MCP: ${connector.name || connectorId}`;
    const toolName = tool.name;
    const toolArgs = buildToolArgs(tool, data);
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
            args: toolArgs,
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

export const mcpJobProviders = buildMcpJobProviders;
export const createMcpJobProviders = buildMcpJobProviders;
export const McpJobProvider = buildMcpJobProviders;
