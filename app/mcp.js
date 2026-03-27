const MCP_ENDPOINT = 'https://agoramcpserver.azure-api.net/mcp';

let _toolsCache = null;
let _rpcId = 0;

async function rpcCall(method, params, token) {
  const res = await fetch(MCP_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++_rpcId, method, params: params ?? {} }),
  });

  if (!res.ok) {
    throw new Error(`Agora MCP returned HTTP ${res.status}. If this is a CORS error, a server-side proxy is needed.`);
  }

  const data = await res.json();
  if (data.error) {
    throw new Error(`MCP error ${data.error.code}: ${data.error.message}`);
  }
  return data.result;
}

/**
 * Discovers available tools from the MCP server and caches them.
 * Returns the array of tool objects: [{ name, description, inputSchema }]
 */
export async function discoverTools(token) {
  if (_toolsCache) return _toolsCache;
  const result = await rpcCall('tools/list', {}, token);
  _toolsCache = result.tools ?? [];
  return _toolsCache;
}

/**
 * Finds a tool whose name or description matches any of the given keywords (case-insensitive).
 */
function findTool(tools, ...keywords) {
  return tools.find(t =>
    keywords.some(kw =>
      t.name.toLowerCase().includes(kw) || (t.description ?? '').toLowerCase().includes(kw)
    )
  );
}

/**
 * Calls the MCP tool to read an Agora session/chart config.
 * Returns the raw tool result (shape depends on Agora MCP implementation).
 */
export async function getChartConfig(sessionId, token) {
  const tools = await discoverTools(token);
  const tool = findTool(tools, 'get_session', 'read_session', 'get_chart', 'read_chart', 'session');
  if (!tool) {
    throw new Error(
      `Could not find a "get session" tool. Available tools: ${tools.map(t => t.name).join(', ')}`
    );
  }

  // Try common parameter name patterns based on the discovered input schema
  const schema = tool.inputSchema?.properties ?? {};
  const idKey = Object.keys(schema).find(k => k.includes('id') || k.includes('session')) ?? 'session_id';

  const result = await rpcCall('tools/call', { name: tool.name, arguments: { [idKey]: sessionId } }, token);
  return parseToolResult(result);
}

/**
 * Calls the MCP tool to create a new Agora session containing multiple charts.
 * chartsConfig: array of chart config objects (from buildChartConfigs).
 * Returns the new session URL.
 */
export async function createSession(chartsConfig, token) {
  const tools = await discoverTools(token);
  const tool = findTool(tools, 'create_session', 'new_session', 'create_chart', 'create');
  if (!tool) {
    throw new Error(
      `Could not find a "create session" tool. Available tools: ${tools.map(t => t.name).join(', ')}`
    );
  }

  const result = await rpcCall('tools/call', { name: tool.name, arguments: { charts: chartsConfig } }, token);
  const parsed = parseToolResult(result);
  return parsed;
}

/**
 * MCP tools/call responses wrap the result in a `content` array of text/json blocks.
 * This unwraps the first meaningful content block.
 */
function parseToolResult(result) {
  // Standard MCP tools/call response shape: { content: [{ type: 'text'|'json', text: '...' }] }
  if (result?.content) {
    for (const block of result.content) {
      if (block.type === 'json') return block.json ?? block.data;
      if (block.type === 'text') {
        try { return JSON.parse(block.text); } catch { return block.text; }
      }
    }
  }
  // Fallback: result is the value directly
  return result;
}
