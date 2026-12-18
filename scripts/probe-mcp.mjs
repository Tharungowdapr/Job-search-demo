import { MCP_PRESETS } from "../mcp/presets.mjs";

async function probe(url) {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });
    return { status: res.status, ok: res.ok };
  } catch (error) {
    return { status: 0, ok: false, error: error?.name || "error" };
  }
}

for (const preset of MCP_PRESETS) {
  if (!preset.url) {
    console.log(`${preset.id}\tno-url`);
    continue;
  }
  const origin = new URL(preset.url).origin;
  const direct = await probe(preset.url);
  const wellKnown = await probe(
    `${origin}/.well-known/oauth-protected-resource`,
  );
  console.log(
    `${preset.id}\t${preset.url}\tdirect=${direct.status || direct.error}\twell-known=${wellKnown.status || wellKnown.error}`,
  );
}
