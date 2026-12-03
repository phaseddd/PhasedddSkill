import assert from "node:assert/strict";
import { test } from "node:test";
import { renderUiTreeToPlainLines } from "../src/cli/ansi.js";
import { getGlyphs } from "../src/design/glyphs.js";
import { PALETTE_IDS } from "../src/design/palettes.js";
import { renderStatusline } from "../src/design/renderer.js";
import { DEFAULT_CONFIG } from "../src/config/schema.js";
import {
  inspectUiTree,
  type GlyphMode,
  type RenderContext,
  type SkinId,
  type StatuslineState,
  type UiElement,
  type UiTree,
  type UserConfig,
} from "../src/protocol/types.js";

const SKINS: readonly SkinId[] = ["plain", "pill", "powerline", "bracket"];
const GLYPHS: readonly GlyphMode[] = ["nerd", "unicode", "ascii"];

function cols(text: string): number {
  let width = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    width += (
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x20000 && cp <= 0x3fffd)
    ) ? 2 : 1;
  }
  return width;
}

function context(patch: Partial<UserConfig> = {}, statePatch?: Partial<NonNullable<StatuslineState["thread"]>>): RenderContext {
  const config: UserConfig = {
    ...DEFAULT_CONFIG,
    ...patch,
    modules: { ...DEFAULT_CONFIG.modules, ...patch.modules },
    pricingOverrides: patch.pricingOverrides ?? {},
  };
  const thread: NonNullable<StatuslineState["thread"]> = {
    id: "t",
    name: null,
    agent: { state: "ready" },
    model: { display_name: "GPT", provider: "openai" },
    workspace: { cwd: "D:/src/app" },
    approval: { policy: "on-request", reviewer: "user" },
    permissions: {
      display_name: "default",
      type: "managed",
      file_system: { type: "restricted" },
      network: "restricted",
    },
    usage: { context: { used_tokens: 1_000, context_window_size: 10_000, used_percentage: 10 } },
    ...statePatch,
  };
  return {
    state: { thread },
    config,
    nowMs: 1_700_000_000_000,
    git: {
      isRepo: true,
      branch: "main",
      detached: false,
      dirty: false,
      staged: false,
      untracked: false,
      ahead: 0,
      behind: 0,
      added: 0,
      deleted: 0,
      worktree: true,
      updatedAt: 1_700_000_000_000,
    },
    context: { usedPct: 10, remainingPct: 90, usedTokens: 1_000, windowSize: 10_000 },
    cache: { hitPct: 50, cachedTokens: 500, totalInputTokens: 1_000 },
    quotas: [{
      label: "5h",
      usedPct: 40,
      remainingPct: 60,
      elapsedPct: 70,
      windowMinutes: 300,
      resetsAt: 1_700_000_100,
      resetText: "12:00",
      paceDeltaPct: -30,
    }],
    cost: { sessionUsd: 1.25, todayUsd: 2.5, estimated: false },
    timing: { turnElapsedSec: null, sessionElapsedSec: 5 },
    animationTick: 0,
  };
}

function nodeCount(node: UiElement): number {
  if (typeof node === "string") return 1;
  return 1 + node.children.reduce((sum, child) => sum + (child ? nodeCount(child) : 0), 0);
}

function isPaceSurface(node: UiElement): boolean {
  if (typeof node === "string" || node.type !== "row") return false;
  return node.children.length > 0 && node.children.every((child) => {
    if (!child || typeof child === "string" || child.type !== "text") return false;
    const text = child.children.map((part) => typeof part === "string" ? part : "").join("");
    return /^▀+$/.test(text);
  });
}

function paceBarNodes(node: UiTree): number {
  if (node === null || typeof node === "string") return 0;
  let best = 0;
  if (node.type === "row") {
    let run = 0;
    for (const child of node.children) {
      if (child && typeof child !== "string" && isPaceSurface(child)) run += nodeCount(child);
      else {
        best = Math.max(best, run);
        run = 0;
      }
    }
    best = Math.max(best, run);
  }
  for (const child of node.children) {
    if (child && typeof child !== "string") best = Math.max(best, paceBarNodes(child));
  }
  return best;
}

function countChar(node: UiTree, ch: string): number {
  if (node === null) return 0;
  if (typeof node === "string") return node.split(ch).length - 1;
  return node.children.reduce((sum, child) => sum + countChar(child, ch), 0);
}

test("every palette, skin, and glyph tier stays inside the UiTree budget", () => {
  assert.equal(PALETTE_IDS.length, 10);
  for (const palette of PALETTE_IDS) {
    for (const skin of SKINS) {
      for (const glyphs of GLYPHS) {
        const tree = renderStatusline(context({ palette, skin, glyphs, eggLink: { label: "摸鱼", href: "https://example.com/fish" } }));
        const stats = inspectUiTree(tree);
        assert.equal(stats.valid, true, `${palette}/${skin}/${glyphs}: ${stats.reason ?? "invalid"}`);
        assert.ok(stats.nodes <= 256);
        assert.ok(stats.maxDepth <= 16);
        if (glyphs === "ascii" && (skin === "pill" || skin === "powerline")) {
          const encoded = JSON.stringify(tree);
          assert.equal(encoded.includes("\uE0B6"), false, skin);
          assert.equal(encoded.includes("\uE0B0"), false, skin);
          assert.equal(encoded.includes("["), true, skin);
        }
      }
    }
  }
});

test("both default lines flush to the viewport, and minimal stays on one full line", () => {
  const egg = { label: "摸鱼", href: "https://example.com/fish" };
  const width = 140;
  const two = renderUiTreeToPlainLines(renderStatusline(context({
    preset: "default",
    skin: "plain",
    glyphs: "unicode",
    eggLink: egg,
  })), width);
  assert.equal(two.length, 2, JSON.stringify(two));
  assert.equal(cols(two[0]!), width, JSON.stringify(two[0]));
  assert.equal(cols(two[1]!), width, JSON.stringify(two[1]));
  assert.equal(two[0]!.endsWith("摸鱼"), true, JSON.stringify(two[0]));
  assert.equal(two[0]!.includes("…"), false);
  assert.equal(two[1]!.includes("…"), false);

  const one = renderUiTreeToPlainLines(renderStatusline(context({
    preset: "minimal",
    skin: "plain",
    glyphs: "unicode",
    eggLink: egg,
  })), width);
  assert.equal(one.length, 1, JSON.stringify(one));
  assert.equal(cols(one[0]!), width, JSON.stringify(one[0]));
  assert.equal(one[0]!.endsWith("摸鱼"), true);
});

test("a pace bar of 6 to 12 cells stays within 9 nodes and context has one shape", () => {
  for (let quotaBarWidth = 6; quotaBarWidth <= 12; quotaBarWidth += 1) {
    const tree = renderStatusline(context({
      glyphs: "unicode",
      skin: "plain",
      contextWidget: "text",
      quotaBarWidth,
      barWidth: 8,
    }));
    assert.equal(countChar(tree, "▀"), quotaBarWidth, `cells ${quotaBarWidth}`);
    const nodes = paceBarNodes(tree);
    assert.ok(nodes > 0 && nodes <= 9, `pace nodes ${nodes} at width ${quotaBarWidth}`);
  }

  const working = { agent: { state: "working" as const } };
  const bar = JSON.stringify(renderStatusline(context({ contextWidget: "bar", glyphs: "unicode" }, working)));
  const gauge = JSON.stringify(renderStatusline(context({ contextWidget: "gauge", glyphs: "unicode" }, working)));
  const text = JSON.stringify(renderStatusline(context({ contextWidget: "text", glyphs: "unicode" }, working)));
  const ring = getGlyphs("unicode").gaugeSteps.join("");
  assert.equal(bar.includes("█"), true);
  assert.equal(gauge.includes("█"), false);
  assert.equal(text.includes("█"), false);
  assert.equal([...ring].some((glyph) => gauge.includes(glyph)), true);
  assert.equal([...ring].some((glyph) => bar.includes(glyph)), false);
  assert.equal([...ring].some((glyph) => text.includes(glyph)), false);
  assert.equal(bar.includes("▀") && gauge.includes("▀") && text.includes("▀"), true);
});

test("permissions, egg links, and today-only cost follow the safety rules", () => {
  const hidden = JSON.stringify(renderStatusline(context()));
  assert.equal(hidden.includes("UNSAFE"), false);
  assert.equal(hidden.includes("AUTO"), false);

  const auto = JSON.stringify(renderStatusline(context({}, {
    approval: { policy: "never", reviewer: "user" },
  })));
  assert.equal(auto.includes("AUTO"), true);
  assert.equal(auto.includes("UNSAFE"), false);

  const disabled = JSON.stringify(renderStatusline(context({}, {
    permissions: { display_name: "off", type: "disabled" },
  })));
  assert.equal(disabled.includes("UNSAFE"), true);

  const openFs = JSON.stringify(renderStatusline(context({}, {
    permissions: {
      display_name: "open",
      type: "managed",
      file_system: { type: "unrestricted" },
      network: "enabled",
    },
  })));
  assert.equal(openFs.includes("UNSAFE"), true);

  const external = JSON.stringify(renderStatusline(context({}, {
    permissions: { display_name: "ext", type: "external", network: "restricted" },
  })));
  assert.equal(external.includes("UNSAFE"), false);
  assert.equal(external.includes("AUTO"), false);

  const dropped = renderStatusline(context({
    eggLink: { label: "坏链", href: "file:///C:/evil.exe" },
  }));
  assert.equal(JSON.stringify(dropped).includes('"link"'), false);
  assert.equal(inspectUiTree(dropped).valid, true);

  const todayOnly = renderUiTreeToPlainLines(renderStatusline({
    ...context({ modules: { ...DEFAULT_CONFIG.modules, cost: false, todayCost: true } }),
    cost: { sessionUsd: 3.5, todayUsd: 1.25, estimated: false },
  }), 140);
  assert.equal(todayOnly[0]?.includes("$1.25"), true, JSON.stringify(todayOnly));
  assert.equal(todayOnly[0]?.includes("day"), true);
  assert.equal(todayOnly.join("\n").includes("$3.50"), false);
});
