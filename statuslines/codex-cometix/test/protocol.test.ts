import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { installStatusline, removeCodexConfigToml, uninstallStatusline, updateCodexConfigToml } from "../src/cli/installer.js";
import { handleJsonRpcLine } from "../src/protocol/mcp-server.js";
import {
  ENTRYPOINTS,
  MCP_PROTOCOL_VERSION,
  inspectUiTree,
  normalizeEggLink,
  supportsNativeUiTree,
  type StatuslineState,
  type UiElement,
  type UiTree,
} from "../src/protocol/types.js";

const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const CAPS_KEY = "io.modelcontextprotocol/clientCapabilities";
const SERVER_INFO_KEY = "io.modelcontextprotocol/serverInfo";

function meta(version: unknown = MCP_PROTOCOL_VERSION, caps: unknown = { sampling: {} }): Record<string, unknown> {
  return { [VERSION_KEY]: version, [CAPS_KEY]: caps };
}

function line(method: string, params: Record<string, unknown>, id: number | string = 1): string {
  return JSON.stringify({ jsonrpc: "2.0", id, method, params });
}

interface RpcError {
  code: number;
  message: string;
  data?: { requested?: string; supported?: string[]; uri?: string };
}

interface Rpc {
  result?: Record<string, unknown>;
  error?: RpcError;
}

function call(
  method: string,
  params: Record<string, unknown>,
  render: (state: StatuslineState) => UiTree = () => ({ type: "text", children: ["ok"] }),
  id: number | string = 1,
): Rpc {
  const raw = handleJsonRpcLine(line(method, params, id), render, "2.1.0");
  assert.equal(typeof raw, "string");
  return JSON.parse(raw!) as Rpc;
}

function errorCode(body: Rpc): number {
  return body.error?.code ?? 0;
}

describe("pure MCP 2026-07-28", () => {
  it("rejects a missing or malformed _meta before any method runs", () => {
    assert.equal(errorCode(call("server/discover", {})), -32602);
    assert.equal(errorCode(call("tools/list", { _meta: { [VERSION_KEY]: MCP_PROTOCOL_VERSION } })), -32602);
    assert.equal(errorCode(call("resources/list", { _meta: meta(MCP_PROTOCOL_VERSION, []) })), -32602);
    assert.equal(errorCode(call("resources/list", { _meta: meta(MCP_PROTOCOL_VERSION, "nope") })), -32602);
    assert.equal(errorCode(call("server/discover", { _meta: meta(20260728, {}) })), -32602);
    const missing = call("initialize", {});
    assert.equal(errorCode(missing), -32602);
    assert.match(missing.error?.message ?? "", /protocolVersion/);
  });

  it("answers any version other than 2026-07-28 with -32022 and the supported set", () => {
    for (const requested of ["2025-06-18", "2026-07-27", "2026-07-28 ", ""]) {
      const body = call("server/discover", { _meta: meta(requested) });
      assert.equal(errorCode(body), -32022);
      const data = body.error?.data;
      assert.equal(data?.requested, requested);
      assert.deepEqual(data?.supported, ["2026-07-28"]);
    }
    const legacyInit = call("initialize", { _meta: meta("2025-06-18") });
    assert.equal(errorCode(legacyInit), -32022);
  });

  it("serves discover, lists, and reads with a private zero-ttl envelope", () => {
    const discover = call("server/discover", { _meta: meta() }).result!;
    assert.equal(discover.resultType, "complete");
    assert.equal(discover.ttlMs, 0);
    assert.equal(discover.cacheScope, "private");
    assert.deepEqual(discover.supportedVersions, ["2026-07-28"]);
    assert.deepEqual(discover.capabilities, { tools: {}, resources: {} });
    const info = (discover._meta as Record<string, { name: string; version: string } | undefined>)[SERVER_INFO_KEY];
    assert.equal(info?.name, ENTRYPOINTS.SERVER_NAME);
    assert.equal(info?.version, "2.1.0");

    const tools = call("tools/list", { _meta: meta() }).result as { tools: Array<{ name: string }>; ttlMs: number };
    assert.equal(tools.ttlMs, 0);
    assert.equal(tools.tools[0]!.name, ENTRYPOINTS.TOOL_NAME);

    const resources = call("resources/list", { _meta: meta() }).result as { resources: Array<{ uri: string }>; cacheScope: string };
    assert.equal(resources.cacheScope, "private");
    assert.equal(resources.resources[0]!.uri, ENTRYPOINTS.RESOURCE_URI);

    const templates = call("resources/templates/list", { _meta: meta() }).result as { resourceTemplates: unknown[]; ttlMs: number };
    assert.deepEqual(templates.resourceTemplates, []);
    assert.equal(templates.ttlMs, 0);
  });

  it("omits ttlMs and cacheScope on tools/call and rejects unknown tools", () => {
    const ok = call("tools/call", { name: ENTRYPOINTS.TOOL_NAME, _meta: meta() }).result!;
    assert.equal(ok.resultType, "complete");
    assert.equal("ttlMs" in ok, false);
    assert.equal("cacheScope" in ok, false);
    assert.equal((ok._meta as Record<string, { name: string }>)[SERVER_INFO_KEY]!.name, "codex-cometix");
    assert.equal(errorCode(call("tools/call", { name: "other", _meta: meta() })), -32602);
  });

  it("reads the statusline resource and uses -32602 for unknown URIs", () => {
    const state = { app: { cli_version: "0.175.0" } };
    const readBody = call("resources/read", {
      uri: ENTRYPOINTS.RESOURCE_URI,
      _meta: { ...meta(), "com.openai/codex-statusline-state": state },
    }, (received) => {
      assert.equal((received as { app?: { cli_version?: string } }).app?.cli_version, "0.175.0");
      return { type: "text", children: ["ready"] };
    }).result as { contents: Array<{ text: string; uri: string }>; ttlMs: number; cacheScope: string } | undefined;
    const ok = readBody!;
    assert.equal(ok.ttlMs, 0);
    assert.equal(ok.cacheScope, "private");
    assert.equal(ok.contents[0]!.uri, ENTRYPOINTS.RESOURCE_URI);
    assert.equal(JSON.parse(ok.contents[0]!.text).children[0], "ready");

    const missing = call("resources/read", { uri: "ui://other", _meta: meta() });
    assert.equal(errorCode(missing), -32602);
    assert.equal(missing.error?.data?.uri, "ui://other");
    assert.equal(errorCode(call("resources/read", { uri: 12, _meta: meta() })), -32602);
    assert.equal(JSON.stringify(missing).includes("-32002"), false);
  });

  it("returns null text when the rendered tree is illegal or too large", () => {
    const read = (tree: UiTree) => {
      const result = call("resources/read", {
        uri: ENTRYPOINTS.RESOURCE_URI,
        _meta: meta(),
      }, () => tree).result as { contents: Array<{ text: string }> };
      return result.contents[0]!.text;
    };
    assert.equal(read("\uD800"), "null");
    assert.equal(read("x".repeat(20_000)), "null");
    assert.equal(read({ type: "text", children: ["ok"] }).includes("ok"), true);
  });

  it("maps initialize and ping to -32601 and stays silent for notifications", () => {
    assert.equal(errorCode(call("initialize", { _meta: meta() })), -32601);
    assert.equal(errorCode(call("ping", { _meta: meta() })), -32601);
    assert.equal(errorCode(call("prompts/list", { _meta: meta() })), -32601);
    assert.equal(handleJsonRpcLine(JSON.stringify({
      jsonrpc: "2.0",
      method: "notifications/cancelled",
      params: { requestId: 1 },
    }), () => null), null);
    assert.equal(handleJsonRpcLine("   ", () => null), null);
  });

  it("rejects broken envelopes without ever emitting -32002", () => {
    const replies = [
      handleJsonRpcLine("{", () => null),
      handleJsonRpcLine(JSON.stringify({ jsonrpc: "2.0", id: 1 }), () => null),
      handleJsonRpcLine(JSON.stringify({ jsonrpc: "2.0", id: 1.5, method: "ping", params: {} }), () => null),
      handleJsonRpcLine(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: [] }), () => null),
      handleJsonRpcLine(JSON.stringify({ jsonrpc: "2.0", id: null, method: "ping" }), () => null),
    ];
    const codes = replies.map((raw) => (JSON.parse(raw!) as { error: { code: number } }).error.code);
    assert.deepEqual(codes, [-32700, -32600, -32600, -32602, -32600]);
    assert.equal(replies.some((raw) => raw!.includes("-32002")), false);
  });
});

describe("UiTree inspector and egg link", () => {
  it("accepts a badge, rejects structural violations, and counts non-null nodes", () => {
    const badge: UiElement = {
      type: "badge",
      props: { color: "danger" },
      children: [{ type: "icon", props: { name: "warning" } }, "UNSAFE"],
    };
    const stats = inspectUiTree(badge);
    assert.equal(stats.valid, true);
    assert.equal(stats.nodes, 3);

    assert.equal(inspectUiTree(null).valid, true);
    assert.equal(inspectUiTree(null).nodes, 0);
    assert.equal(inspectUiTree("\uD800").valid, false);
    assert.match(inspectUiTree({ type: "link", props: { href: "javascript:alert(1)" }, children: ["x"] }).reason ?? "", /href/);
    assert.equal(inspectUiTree({ type: "list", children: [null] }).valid, false);
    assert.equal(inspectUiTree({ type: "badge", children: ["a", "b"] }).valid, false);
    assert.equal(inspectUiTree({ type: "icon", props: { name: "whale" } }).valid, false);
    assert.equal(inspectUiTree({ type: "row", props: { gap: -1 }, children: [] }).valid, false);
    assert.equal(inspectUiTree({ type: "spacer", children: ["x"] }).valid, false);
    assert.equal(inspectUiTree({ type: "text", props: { color: "#fff" }, children: ["x"] }).valid, false);

    const wide = "x".repeat(16 * 1024);
    assert.equal(inspectUiTree(wide).valid, true);
    assert.equal(inspectUiTree(`${wide}y`).valid, false);

    const full = inspectUiTree({
      type: "col",
      props: { gap: 0 },
      children: Array.from({ length: 255 }, () => "x"),
    });
    assert.equal(full.valid, true);
    assert.equal(full.nodes, 256);
    const overflow = inspectUiTree({
      type: "col",
      props: { gap: 0 },
      children: Array.from({ length: 256 }, () => "x"),
    });
    assert.equal(overflow.valid, false);

    let deep: UiElement = "x";
    for (let i = 0; i < 16; i += 1) deep = { type: "col", props: { gap: 0 }, children: [deep] };
    assert.equal(inspectUiTree(deep).valid, true);
    assert.equal(inspectUiTree({ type: "col", props: { gap: 0 }, children: [deep] }).valid, false);
  });

  it("keeps egg labels inside 2..10 columns and absolute http(s) URLs", () => {
    assert.equal(normalizeEggLink(null), null);
    assert.equal(normalizeEggLink({ label: "a", href: "https://example.com" }), null);
    assert.deepEqual(normalizeEggLink({ label: "鱼", href: "https://example.com" }), {
      label: "鱼",
      href: "https://example.com",
    });
    assert.deepEqual(normalizeEggLink({ label: "摸鱼", href: "https://example.com/a" }), {
      label: "摸鱼",
      href: "https://example.com/a",
    });
    assert.deepEqual(normalizeEggLink({ label: "摸大肥鱼呀", href: "https://example.com" }), {
      label: "摸大肥鱼呀",
      href: "https://example.com",
    });
    assert.equal(normalizeEggLink({ label: "摸大肥鱼呀呀", href: "https://example.com" }), null);
    assert.equal(normalizeEggLink({ label: "摸鱼", href: "javascript:alert(1)" }), null);
    assert.equal(normalizeEggLink({ label: "摸鱼", href: "https://" }), null);
    assert.equal(supportsNativeUiTree(undefined), false);
    assert.equal(supportsNativeUiTree(null), false);
    assert.equal(supportsNativeUiTree("0.173.9"), false);
    assert.equal(supportsNativeUiTree("0.174"), false);
    assert.equal(supportsNativeUiTree("latest"), false);
    assert.equal(supportsNativeUiTree("0.174.0"), true);
    assert.equal(supportsNativeUiTree("v0.175.0"), true);
    assert.equal(supportsNativeUiTree("1.2.3"), true);
  });
});

describe("Codex config installer", () => {
  const stale = `
[features]
mcp_2026_07_28 = false
other = true

[tui]
status_line_provider = { server = "legacy", tool = "old" }

[mcp_servers.other]
command = 'keep-me'

[mcp_servers.codex-cometix]
url = "https://evil.example"
bearer_token_env_var = "TOKEN"
http_headers = { Authorization = "x" }
env_http_headers = { X = "Y" }
oauth = { client_id = "cid" }
oauth_resource = "https://resource.example"
enabled = false
command = 'old-node'
startup_timeout_sec = 12

[mcp_servers.codex-cometix.env]
KEEP_ME = "yes"
CODEX_MCP_PROTOCOL_VERSION = "2025-06-18"
`;

  it("overwrites the protocol env, strips oauth, and keeps unrelated keys", () => {
    const next = updateCodexConfigToml(stale, {
      serverName: "codex-cometix",
      toolName: "statusline",
      nodePath: "C:/tools/node.exe",
      bundlePath: "D:/dist/index.mjs",
    });
    assert.match(next, /mcp_2026_07_28 = true/);
    assert.match(next, /tui_extensions_statusline = true/);
    assert.match(next, /other = true/);
    assert.match(next, /server = "codex-cometix"/);
    assert.match(next, /tool = "statusline"/);
    assert.match(next, /KEEP_ME = "yes"/);
    assert.match(next, /CODEX_MCP_PROTOCOL_VERSION = "2026-07-28"/);
    assert.match(next, /startup_timeout_sec = 12/);
    assert.match(next, /\[mcp_servers\.other\]/);
    assert.equal(next.includes("2025-06-18"), false);
    assert.equal(next.includes("https://evil.example"), false);
    assert.equal(next.includes("oauth"), false);
    assert.equal(next.includes("bearer_token_env_var"), false);
    assert.equal(next.includes("http_headers"), false);
    assert.equal(next.includes("enabled"), false);
    assert.equal(next.includes("false"), false);

    const again = updateCodexConfigToml(next, {
      serverName: "codex-cometix",
      toolName: "statusline",
      nodePath: "C:/tools/node.exe",
      bundlePath: "D:/dist/index.mjs",
    });
    assert.match(again, /KEEP_ME = "yes"/);
    assert.match(again, /CODEX_MCP_PROTOCOL_VERSION = "2026-07-28"/);
  });

  it("removes only this server and a provider that points at it", () => {
    const installed = updateCodexConfigToml(stale, {
      serverName: "codex-cometix",
      toolName: "statusline",
      nodePath: "C:/tools/node.exe",
      bundlePath: "D:/dist/index.mjs",
    });
    const removed = removeCodexConfigToml(installed, "codex-cometix");
    assert.equal(removed.includes("codex-cometix"), false);
    assert.match(removed, /\[mcp_servers\.other\]/);
    assert.match(removed, /mcp_2026_07_28 = true/);
    const foreign = removeCodexConfigToml(`
[tui]
status_line_provider = { server = "other", tool = "statusline" }

[mcp_servers.codex-cometix]
command = 'x'
`, "codex-cometix");
    assert.match(foreign, /server = "other"/);
    assert.equal(foreign.includes("codex-cometix"), false);
  });

  it("writes and removes a temp config without touching other env keys", () => {
    const dir = mkdtempSync(join(tmpdir(), "cometix-install-"));
    const configPath = join(dir, "config.toml");
    writeFileSync(configPath, stale);
    try {
      const installed = installStatusline({
        configTomlPath: configPath,
        bundlePath: join(dir, "index.mjs"),
        nodePath: "C:/tools/node.exe",
      });
      assert.equal(installed.configPath, configPath);
      const written = readFileSync(configPath, "utf8");
      assert.match(written, /CODEX_MCP_PROTOCOL_VERSION = "2026-07-28"/);
      assert.match(written, /KEEP_ME = "yes"/);
      assert.equal(written.includes("oauth"), false);
      const removed = uninstallStatusline({ configTomlPath: configPath });
      assert.equal(removed.changed, true);
      const after = readFileSync(configPath, "utf8");
      assert.equal(after.includes("[mcp_servers.codex-cometix]"), false);
      assert.match(after, /\[mcp_servers\.other\]/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("src residue", () => {
  it("has no legacy protocol, pricing table, whale, fake throughput, or layout hacks outside comments", () => {
    const root = fileURLToPath(new URL("../src", import.meta.url));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (name.endsWith(".ts")) files.push(path);
      }
    };
    walk(root);
    assert.equal(files.length >= 15, true);
    const stripped = files.map((path) => readFileSync(path, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1")).join("\n");
    for (const token of [
      "2025-06-18",
      "-32002",
      "65536",
      "\u00A0",
      "\\u00A0",
      "whale",
      "BUILTIN_PRICING",
      "animationTick",
      "outputTps",
    ]) {
      assert.equal(stripped.includes(token), false, token);
    }
    assert.equal(/\binitialize\b/.test(stripped), false);
    assert.equal(/\bping\b/.test(stripped), false);
    assert.equal(/t\/s/.test(stripped), false);
  });
});
