/**
 * Default MCP client factory using the official SDK (Streamable HTTP, SSE
 * fallback). Loaded lazily so tests/mock clients work without network.
 */
export async function createSdkMcpClient({ connector }) {
  let Client;
  let StreamableHTTPClientTransport;
  let SSEClientTransport;
  try {
    ({ Client } = await import("@modelcontextprotocol/sdk/client/index.js"));
    ({ StreamableHTTPClientTransport } =
      await import("@modelcontextprotocol/sdk/client/streamableHttp.js"));
    ({ SSEClientTransport } =
      await import("@modelcontextprotocol/sdk/client/sse.js"));
  } catch (error) {
    throw new Error(`MCP SDK is not installed: ${error.message}`);
  }
  const token = connector.tokens?.accessToken || null;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const client = new Client({
    name: "northstar",
    version: "1.0.0",
  });
  let transport;
  try {
    transport = new StreamableHTTPClientTransport(new URL(connector.url), {
      requestInit: { headers },
    });
    await client.connect(transport);
  } catch (error) {
    if (connector.transport === "sse-only") throw error;
    transport = new SSEClientTransport(new URL(connector.url), {
      requestInit: { headers },
    });
    await client.connect(transport);
  }
  return {
    async listTools() {
      return client.listTools();
    },
    async callTool({ name, arguments: args }) {
      return client.callTool({ name, arguments: args });
    },
    async close() {
      await client.close();
    },
  };
}
