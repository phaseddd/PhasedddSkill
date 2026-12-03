import assert from "node:assert/strict";
import { test } from "node:test";
import { updateCodexConfigToml } from "../src/cli/installer.js";
import { handleJsonRpcLine } from "../src/protocol/mcp-server.js";
import {
  CODEX_LIMITS,
  ENTRYPOINTS,
  inspectUiTree,
  isValidLinkHref,
  MCP_VERSIONS,
  type StatuslineState,
  type UiElement,
  type UiTree,
} from "../src/protocol/types.js";

const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const SERVER_INFO_KEY = "io.modelcontextprotocol/serverInfo";
const STATE_KEY = "com.openai/codex-statusline-state";
const MODERN = MCP_VERSIONS.MODERN;
const LEGACY = MCP_VERSIONS.LEGACY;

function request(method: string, params?: object, id: number | string | null = 1): string {
  const message: Record<string, unknown> = { jsonrpc: "2.0", method };
  if (id !== null) message.id = id;
  if (params !== undefined) message.params = params;
  return JSON.stringify(message);
}

function reply(line: string, render: (state: StatuslineState) => UiTree = () => null): Record<string, unknown> | null {
  const raw = handleJsonRpcLine(line, render, "2.0.0");
  return raw === null ? null : JSON.parse(raw) as Record<string, unknown>;
}

function resultOf(line: string, render?: (state: StatuslineState) => UiTree): Record<string, unknown> {
  const message = reply(line, render);
  assert.ok(message && "result" in message, JSON.stringify(message));
  return message.result as Record<string, unknown>;
}

function errorOf(line: string): { code: number; message: string; data?: { requested?: string; supported?: string[]; uri?: string } } {
  const message = reply(line);
  assert.ok(message && "error" in message, JSON.stringify(message));
  return message.error as { code: number; message: string; data?: { requested?: string; supported?: string[]; uri?: string } };
}

function meta(version?: string): { _meta: Record<string, string> } {
  return { _meta: version ? { [VERSION_KEY]: version } : {} };
}

test("server/discover advertises both protocols and the private cache envelope", () => {
  const result = resultOf(request("server/discover", meta(MODERN)));
  assert.equal(result.resultType, "complete");
  assert.equal(result.ttlMs, 0);
  assert.equal(result.cacheScope, "private");
  assert.deepEqual(result.supportedVersions, [MODERN, LEGACY]);
  assert.deepEqual(result.capabilities, { tools: {}, resources: {} });
  const info = (result._meta as Record<string, { name: string; version: string }>)[SERVER_INFO_KEY]!;
  assert.deepEqual(info, { name: ENTRYPOINTS.SERVER_NAME, version: "2.0.0" });
});

test("an unsupported protocol version is rejected with -32022 before any method runs", () => {
  const error = errorOf(request("server/discover", { _meta: { [VERSION_KEY]: "1999-01-01" } }));
  assert.equal(error.code, -32022);
  assert.equal(error.data?.requested, "1999-01-01");
  assert.deepEqual(error.data?.supported, [MODERN, LEGACY]);
  assert.equal(errorOf(request("tools/list", { _meta: { [VERSION_KEY]: 2026 } })).code, -32602);
});

test("modern lists and reads carry cache hints; tools/call does not", () => {
  const listed = resultOf(request("tools/list", meta(MODERN)));
  assert.equal(listed.resultType, "complete");
  assert.equal(listed.ttlMs, 0);
  assert.equal(listed.cacheScope, "private");
  const tools = listed.tools as Array<{ name: string; title: string }>;
  assert.equal(tools[0]?.name, ENTRYPOINTS.TOOL_NAME);
  assert.equal(tools[0]?.title, ENTRYPOINTS.TOOL_TITLE);

  const called = resultOf(request("tools/call", { name: ENTRYPOINTS.TOOL_NAME, ...meta(MODERN) }));
  assert.equal(called.resultType, "complete");
  assert.equal("ttlMs" in called, false);
  assert.equal("cacheScope" in called, false);
  assert.ok((called._meta as Record<string, unknown>)[SERVER_INFO_KEY]);

  const templates = resultOf(request("resources/templates/list", meta(MODERN)));
  assert.deepEqual(templates.resourceTemplates, []);
  assert.equal(templates.ttlMs, 0);

  const read = resultOf(request("resources/read", { uri: ENTRYPOINTS.RESOURCE_URI, ...meta(MODERN) }), () => "Codex");
  const contents = read.contents as Array<{ uri: string; mimeType: string; text: string }>;
  assert.equal(contents[0]?.uri, ENTRYPOINTS.RESOURCE_URI);
  assert.equal(contents[0]?.text, JSON.stringify("Codex"));
  assert.equal(read.cacheScope, "private");
});

test("unknown resources use -32602 on 2026-07-28 and -32002 on 2025-06-18", () => {
  const modern = errorOf(request("resources/read", { uri: "ui://codex-cometix/missing", ...meta(MODERN) }));
  assert.equal(modern.code, -32602);
  assert.equal(modern.data?.uri, "ui://codex-cometix/missing");
  const legacy = errorOf(request("resources/read", { uri: "ui://codex-cometix/missing", ...meta(LEGACY) }));
  assert.equal(legacy.code, -32002);
  assert.equal(errorOf(request("resources/read", { uri: "ui://codex-cometix/missing" })).code, -32002);
  assert.equal(errorOf(request("resources/read", meta(MODERN))).code, -32602);
  assert.equal(errorOf(request("tools/call", { name: "other", ...meta(MODERN) })).code, -32602);
});

test("legacy initialize and ping stay on the 2025-06-18 shape", () => {
  const initialized = resultOf(request("initialize", { protocolVersion: LEGACY, ...meta(LEGACY) }, "boot"));
  assert.equal("resultType" in initialized, false);
  assert.equal("ttlMs" in initialized, false);
  assert.deepEqual(initialized, {
    protocolVersion: LEGACY,
    capabilities: { tools: {}, resources: {} },
    serverInfo: { name: ENTRYPOINTS.SERVER_NAME, version: "2.0.0" },
  });
  assert.deepEqual(resultOf(request("ping", meta(LEGACY), "p")), {});
  assert.equal(errorOf(request("initialize", meta(MODERN))).code, -32601);
  assert.equal(errorOf(request("ping", meta(MODERN))).code, -32601);
  const legacyTools = resultOf(request("tools/list", meta(LEGACY)));
  assert.equal("resultType" in legacyTools, false);
  assert.equal("cacheScope" in legacyTools, false);
});

test("notifications/cancelled is accepted and produces no response", () => {
  assert.equal(reply(request("notifications/cancelled", { requestId: 4 }, null)), null);
  assert.equal(reply(request("notifications/initialized", undefined, null)), null);
  assert.equal(reply(""), null);
  assert.equal(errorOf("{").code, -32700);
});

test("a lone surrogate in the rendered tree is dropped instead of poisoning the frame", () => {
  const read = resultOf(
    request("resources/read", { uri: ENTRYPOINTS.RESOURCE_URI, ...meta(MODERN) }),
    () => ({ type: "text", children: ["\uD800"] }),
  );
  const contents = read.contents as Array<{ text: string }>;
  assert.equal(contents[0]?.text, "null");
});

test("inspectUiTree enforces node, depth, justify, and link limits", () => {
  const strings = (count: number): UiTree => ({
    type: "row",
    props: { gap: 0 },
    children: Array.from({ length: count }, () => "x"),
  });
  assert.equal(inspectUiTree(strings(255)).valid, true);
  assert.equal(inspectUiTree(strings(255)).nodes, 256);
  const overflow = inspectUiTree(strings(256));
  assert.equal(overflow.valid, false);
  assert.ok(overflow.reason?.includes("256"));

  let deep: UiElement = "x";
  for (let i = 0; i < 16; i += 1) deep = { type: "text", children: [deep] };
  assert.equal(inspectUiTree(deep).maxDepth, 16);
  assert.equal(inspectUiTree(deep).valid, true);
  assert.equal(inspectUiTree({ type: "text", children: [deep] }).valid, false);

  const badJustify = inspectUiTree({
    type: "row",
    props: { gap: 1, justify: "stretch" as "between" },
    children: ["a"],
  });
  assert.equal(badJustify.valid, false);
  assert.equal(inspectUiTree({ type: "row", props: { gap: -1 }, children: ["a"] }).valid, false);
  assert.equal(inspectUiTree({ type: "row", props: { gap: 65536, justify: "start" }, children: [] }).valid, true);

  assert.equal(isValidLinkHref("https://example.com/fish"), true);
  assert.equal(isValidLinkHref("http://127.0.0.1:49152/dance"), true);
  assert.equal(isValidLinkHref("file:///C:/evil.exe"), false);
  assert.equal(isValidLinkHref("javascript:alert(1)"), false);
  assert.equal(isValidLinkHref("https://example.com/\u0000"), false);
  assert.equal(isValidLinkHref("https://example.com/\uD800"), false);
  assert.equal(isValidLinkHref(`https://example.com/${"a".repeat(CODEX_LIMITS.MAX_LINK_HREF_BYTES)}`), false);
  assert.equal(inspectUiTree({
    type: "link",
    props: { href: "https://example.com/\uD800" },
    children: ["x"],
  }).valid, false);
  assert.equal(inspectUiTree({
    type: "link",
    props: { href: "https://example.com/ok" },
    children: ["x"],
  }).valid, true);
  assert.equal(inspectUiTree("\uD800").valid, false);
  assert.equal(inspectUiTree({ type: "text", children: ["ok\uD800"] }).valid, false);
});

test("installer updates config.toml without forcing CODEX_MCP_PROTOCOL_VERSION", () => {
  const source = `
# keep this comment
[other]
keep = true

[mcp_servers.local-session-status]
command = 'python'

[mcp_servers.other]
command = 'stay'
`;
  const next = updateCodexConfigToml(source, {
    serverName: ENTRYPOINTS.SERVER_NAME,
    toolName: ENTRYPOINTS.TOOL_NAME,
    nodePath: "C:/node.exe",
    bundlePath: "C:/app/index.mjs",
    removeLegacyServers: ["local-session-status"],
  });
  assert.equal(next.includes("CODEX_MCP_PROTOCOL_VERSION"), false);
  assert.match(next, /keep = true/);
  assert.match(next, /\[mcp_servers\.other\]/);
  assert.match(next, /command = 'stay'/);
  assert.equal(next.includes("local-session-status"), false);
  assert.match(next, /tui_extensions_statusline = true/);
  assert.match(next, /server = "codex-cometix"/);
  assert.match(next, /tool = "statusline"/);
  assert.match(next, /command = 'C:\/node\.exe'/);
  assert.match(next, /args = \['C:\/app\/index\.mjs'\]/);
  assert.equal(next.includes("[mcp_servers.codex-cometix]"), true);
});
