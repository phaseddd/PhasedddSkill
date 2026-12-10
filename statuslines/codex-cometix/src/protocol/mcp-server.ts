import { createInterface } from "node:readline";
import { CODEX_LIMITS, ENTRYPOINTS, inspectUiTree, MCP_PROTOCOL_VERSION } from "./types.js";
import type { StatuslineState, UiTree } from "./types.js";

type Render = (state: StatuslineState) => UiTree;
type Reply = { result: object } | { error: { code: number; message: string; data?: object } };

export interface McpServerOptions {
  render: Render;
  serverVersion?: string;
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
}

const STATE_KEY = "com.openai/codex-statusline-state";
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const CLIENT_CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities";
const SERVER_INFO_KEY = "io.modelcontextprotocol/serverInfo";
const MIME_TYPE = "application/json";
const CAPABILITIES = { tools: {}, resources: {} };
const RESOURCE = { name: ENTRYPOINTS.TOOL_NAME, title: ENTRYPOINTS.TOOL_TITLE, uri: ENTRYPOINTS.RESOURCE_URI, mimeType: MIME_TYPE };
const TOOL = {
  name: ENTRYPOINTS.TOOL_NAME,
  title: ENTRYPOINTS.TOOL_TITLE,
  inputSchema: { type: "object", properties: {} },
  _meta: { "openai/ui": { entrypoints: [{ type: "statusline", resourceUri: ENTRYPOINTS.RESOURCE_URI }] } },
};

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function error(code: number, message: string, data?: object): Reply {
  return { error: { code, message, data } };
}

function uiText(render: Render, state: StatuslineState): string {
  try {
    const text = JSON.stringify(render(state));
    // Inspect the serialized tree, including the result of any custom toJSON method.
    if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > CODEX_LIMITS.MAX_JSON_BYTES) return "null";
    if (inspectUiTree(JSON.parse(text)).valid) return text;
  } catch {
    // A failed render can recover on the next poll.
  }
  return "null";
}

function dispatch(method: string, params: Record<string, unknown>, render: Render, version: string): Reply {
  const meta = record(params._meta);
  const requested = meta?.[VERSION_KEY];
  if (!meta || typeof requested !== "string" || !record(meta[CLIENT_CAPABILITIES_KEY])) {
    return error(-32602, "Expected protocolVersion and clientCapabilities in params._meta");
  }
  if (requested !== MCP_PROTOCOL_VERSION) {
    return error(-32022, "Unsupported protocol version", { requested, supported: [MCP_PROTOCOL_VERSION] });
  }
  const serverInfo = { name: ENTRYPOINTS.SERVER_NAME, version };
  const complete = { resultType: "complete", _meta: { [SERVER_INFO_KEY]: serverInfo } };
  const cacheable = (body: object): Reply => ({
    result: { ...complete, ttlMs: 0, cacheScope: "private", ...body },
  });

  switch (method) {
    case "server/discover":
      return cacheable({
        supportedVersions: [MCP_PROTOCOL_VERSION],
        capabilities: CAPABILITIES,
      });
    case "tools/list":
      return cacheable({ tools: [TOOL] });
    case "tools/call":
      if (params.name !== TOOL.name) return error(-32602, "Unknown tool name");
      return { result: { ...complete, content: [{ type: "text", text: `The statusline resource is ${RESOURCE.uri}.` }] } };
    case "resources/list":
      return cacheable({ resources: [RESOURCE] });
    case "resources/templates/list":
      return cacheable({ resourceTemplates: [] });
    case "resources/read": {
      if (typeof params.uri !== "string") return error(-32602, "Expected a resource URI");
      if (params.uri !== RESOURCE.uri) return error(-32602, "Resource not found", { uri: params.uri });
      const text = uiText(render, record(meta[STATE_KEY]) ?? {});
      return cacheable({ contents: [{ uri: RESOURCE.uri, mimeType: MIME_TYPE, text }] });
    }
    default:
      return error(-32601, "Method not found");
  }
}

export function handleJsonRpcLine(line: string, render: Render, serverVersion = "2.0.0"): string | null {
  line = line.trim();
  if (!line) return null;
  const reply = (id: string | number | null, body: Reply) => JSON.stringify({ jsonrpc: "2.0", id, ...body });

  let message: Record<string, unknown> | undefined;
  try {
    message = record(JSON.parse(line));
  } catch {
    return reply(null, error(-32700, "Parse error"));
  }
  if (message?.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return reply(null, error(-32600, "Invalid request"));
  }
  if (!Object.hasOwn(message, "id")) return null;
  const { id, method } = message;
  if (typeof id !== "string" && (typeof id !== "number" || !Number.isInteger(id))) {
    return reply(null, error(-32600, "Invalid request ID"));
  }
  const params = message.params === undefined ? {} : record(message.params);
  if (!params) return reply(id, error(-32602, "Invalid parameters"));
  return reply(id, dispatch(method, params, render, serverVersion));
}

export function startMcpServer(options: McpServerOptions): void {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const reader = createInterface({ input, terminal: false, crlfDelay: Infinity });
  const close = () => reader.close();
  reader.on("error", close);
  output.on("error", close);

  void (async () => {
    try {
      for await (const line of reader) {
        const response = handleJsonRpcLine(line, options.render, options.serverVersion);
        if (response === null) continue;
        // The write callback keeps requests ordered and bounds the output queue.
        await new Promise<void>((resolve, reject) => {
          output.write(`${response}\n`, (error) => error ? reject(error) : resolve());
        });
      }
    } catch {
      close();
    }
  })();
}
