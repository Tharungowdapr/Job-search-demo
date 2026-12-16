const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /\.local$/i,
  /\.internal$/i,
];

function isPrivateIpv4(host) {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return null;
  const parts = match.slice(1).map(Number);
  if (parts.some((part) => part > 255)) return true;
  if (parts[0] === 10) return true;
  if (parts[0] === 127) return true;
  if (parts[0] === 169 && parts[1] === 254) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 0) return true;
  return false;
}

/** HTTPS-only SSRF guard for remote MCP servers. */
export function checkSafeMcpUrl(value) {
  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    return { ok: false, error: "Enter a valid MCP server URL." };
  }
  if (url.protocol !== "https:")
    return { ok: false, error: "MCP server URLs must use HTTPS." };
  if (url.username || url.password)
    return {
      ok: false,
      error: "MCP server URLs must not contain credentials.",
    };
  const host = url.hostname.toLowerCase();
  const hostBare = host.replace(/^\[|\]$/g, "");
  if (
    PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(hostBare)) ||
    hostBare === "::1" ||
    /^f[cd][0-9a-f]{2}:/i.test(hostBare) ||
    isPrivateIpv4(hostBare)
  )
    return {
      ok: false,
      error: "MCP server URLs must not point to localhost or private networks.",
    };
  if (host.includes(" ")) return { ok: false, error: "Invalid host." };
  return { ok: true, url: url.href };
}
