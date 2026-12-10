import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderUiTreeToAnsi, renderUiTreeToPlainLines } from "../src/cli/ansi.js";
import { runPreview } from "../src/cli/preview.js";
import { DEFAULT_CONFIG } from "../src/config/schema.js";
import { getGlyphs } from "../src/design/glyphs.js";
import { apcaContrast, DARK_PALETTE_IDS, getPalette, isHexColor, oklabDistance, PALETTE_IDS } from "../src/design/palettes.js";
import { paintMetricPieces, resolveEffectiveSkin, severityFromPct } from "../src/design/painter.js";
import {
  formatCompactTokens,
  formatDuration,
  formatUsd,
  renderStatusline,
} from "../src/design/renderer.js";
import { inspectUiTree, type GitSnapshot, type QuotaMetric, type RenderContext, type StatuslineState, type UiElement, type UiTree, type UserConfig } from "../src/protocol/types.js";

function cloneConfig(patch: Partial<UserConfig> = {}): UserConfig {
  return {
    ...DEFAULT_CONFIG,
    ...patch,
    modules: { ...DEFAULT_CONFIG.modules, ...patch.modules },
    pricingOverrides: { ...DEFAULT_CONFIG.pricingOverrides, ...patch.pricingOverrides },
  };
}

function baseState(cli = "0.175.0", cwd = "D:/repos/cometix"): StatuslineState {
  return {
    app: { cli_version: cli, display_mode: "standard" },
    thread: {
      id: "thread",
      name: null,
      agent: { state: "working" },
      model: { id: "gpt-5", display_name: "GPT-5", provider: "openai", reasoning_level: "high" },
      workspace: { cwd },
      usage: { context: { used_percentage: 61, used_tokens: 311_000, context_window_size: 512_000 } },
    },
  };
}

function rc(overrides: {
  state?: StatuslineState;
  config?: Partial<UserConfig>;
  git?: GitSnapshot | null;
  context?: RenderContext["context"];
  quotas?: QuotaMetric[];
  cost?: RenderContext["cost"];
  timing?: RenderContext["timing"];
  cache?: RenderContext["cache"];
} = {}): RenderContext {
  return {
    state: overrides.state ?? baseState(),
    config: cloneConfig(overrides.config),
    nowMs: Date.UTC(2026, 11, 10, 16),
    git: overrides.git === undefined ? null : overrides.git,
    context: overrides.context ?? { usedPct: 61, remainingPct: 39, usedTokens: 311_000, windowSize: 512_000 },
    cache: overrides.cache ?? { hitPct: null, cachedTokens: 0, totalInputTokens: 0 },
    quotas: overrides.quotas ?? [],
    cost: overrides.cost ?? { sessionUsd: null, todayUsd: null, estimated: false, todayEstimated: false },
    timing: overrides.timing ?? { turnElapsedSec: null, sessionElapsedSec: 0 },
  };
}

function git(patch: Partial<GitSnapshot> = {}): GitSnapshot {
  return {
    isRepo: true,
    branch: "refactor/cometix-v2",
    detached: false,
    dirty: true,
    staged: false,
    untracked: false,
    ahead: 2,
    behind: 0,
    added: 148,
    deleted: 39,
    worktree: true,
    updatedAt: 0,
    ...patch,
  };
}

function quota(patch: Partial<QuotaMetric> = {}): QuotaMetric {
  return {
    label: "5h",
    usedPct: 50,
    remainingPct: 50,
    elapsedPct: 100,
    expired: false,
    windowMinutes: 300,
    resetsAt: 1,
    resetText: "19:41",
    paceDeltaPct: -10,
    ...patch,
  };
}

function element(node: UiElement | undefined): Exclude<UiElement, string> {
  if (typeof node !== "object" || node === null) throw new Error("expected a UI element");
  return node;
}

function nodes(tree: UiTree): Array<Exclude<UiElement, string>> {
  const found: Array<Exclude<UiElement, string>> = [];
  const visit = (node: UiTree) => {
    if (node === null || typeof node === "string") return;
    found.push(node);
    if ("children" in node && Array.isArray(node.children)) {
      for (const child of node.children) visit(child);
    }
  };
  visit(tree);
  return found;
}

function dumped(tree: UiTree): string {
  return JSON.stringify(tree);
}

function plain(tree: UiTree, width = 180): string {
  return renderUiTreeToPlainLines(tree, width).join("\n");
}

describe("renderer contracts", () => {
  it("formats money, tokens, duration, and the 70/90 severity scale", () => {
    assert.equal(formatUsd(0), "$0.00");
    assert.equal(formatUsd(0.001), "<$0.01");
    assert.equal(formatUsd(12.8), "$12.80");
    assert.equal(formatUsd(1200), "$1,200");
    assert.equal(formatCompactTokens(999), "999");
    assert.equal(formatCompactTokens(1500), "1.5k");
    assert.equal(formatCompactTokens(311_000), "311k");
    assert.equal(formatCompactTokens(1_500_000), "1.5M");
    assert.equal(formatDuration(47), "47s");
    assert.equal(formatDuration(61), "1m01s");
    assert.equal(formatDuration(3600), "1h00m");
    assert.equal(severityFromPct(69.9), "normal");
    assert.equal(severityFromPct(70), "warn");
    assert.equal(severityFromPct(89.9), "warn");
    assert.equal(severityFromPct(90), "crit");
    assert.equal(severityFromPct(150), "crit");
    assert.equal(PALETTE_IDS.length, 17);
    assert.equal(DEFAULT_CONFIG.palette, "cometix");
  });

  it("degrades filled skins unless the glyph tier is nerd", () => {
    assert.equal(resolveEffectiveSkin("pill", "nerd"), "pill");
    assert.equal(resolveEffectiveSkin("powerline", "nerd"), "powerline");
    assert.equal(resolveEffectiveSkin("pill", "unicode"), "bracket");
    assert.equal(resolveEffectiveSkin("powerline", "ascii"), "bracket");
    assert.equal(resolveEffectiveSkin("plain", "ascii"), "plain");
    const unicode = renderStatusline(rc({ config: { skin: "pill", glyphs: "unicode" } }));
    assert.equal(dumped(unicode).includes("\uE0B6"), false);
    assert.equal(dumped(unicode).includes("["), true);
    const nerd = renderStatusline(rc({ config: { skin: "pill", glyphs: "nerd" } }));
    assert.equal(dumped(nerd).includes("\uE0B6"), true);
  });

  it("paints a transparent three-run pace bar and colors a fast delta as warn", () => {
    const palette = getPalette("cometix");
    const painted = paintMetricPieces({
      category: "quota",
      severity: "normal",
      pieces: [
        { role: "Pace", cells: 2, used: true, elapsed: true },
        { role: "Pace", cells: 2, used: true, elapsed: false },
        { role: "Pace", cells: 2, used: false, elapsed: false },
      ],
    }, { palette, skin: "plain", glyphs: "nerd" }, getGlyphs("nerd"));
    assert.equal(painted.length, 3);
    const both = element(painted[0]);
    const ahead = element(painted[1]);
    const empty = element(painted[2]);
    assert.equal(both.type, "row");
    assert.equal(ahead.type, "text");
    assert.equal(empty.type, "text");
    assert.equal(dumped(both).includes("▀▀"), true);
    assert.equal(JSON.stringify(both).includes("background"), true);
    assert.equal(dumped(ahead).includes("▀▀"), true);
    assert.equal(JSON.stringify(ahead).includes("background"), false);
    assert.equal(dumped(empty).includes("──"), true);
    assert.equal(JSON.stringify(empty).includes("background"), false);
    assert.equal(empty.type === "text" && typeof empty.props?.color === "string", true);

    const fast = renderStatusline(rc({
      quotas: [quota({ usedPct: 80, remainingPct: 20, elapsedPct: 40, paceDeltaPct: 12, resetText: "19:41" })],
    }));
    const fastText = dumped(fast);
    assert.equal(fastText.includes("↑12%"), true);
    assert.equal(fastText.includes("↓"), false);
    const colored = nodes(fast).find((node) => node.type === "text" && dumped(node).includes("↑12%"));
    assert.equal(colored?.type === "text" && colored.props?.color, palette.warn);

    const slow = plain(renderStatusline(rc({ quotas: [quota()] })));
    assert.match(slow, /↓10%/);
    const zeroPace = plain(renderStatusline(rc({ quotas: [quota({ paceDeltaPct: 0 })] })));
    assert.equal(zeroPace.includes("↑") || zeroPace.includes("↓"), false);
  });

  it("lays out a native column with spacer, remaining labels, and no legacy hacks", () => {
    const tree = renderStatusline(rc({
      config: {
        percentMode: "remaining",
        eggLink: { label: "摸鱼", href: "https://example.com/fish" },
      },
      quotas: [quota({ usedPct: 150, remainingPct: 0, paceDeltaPct: 0, resetText: "19:41" })],
    }));
    assert.equal(inspectUiTree(tree).valid, true);
    assert.equal(typeof tree, "object");
    assert.equal(tree && typeof tree === "object" && tree.type, "col");
    if (tree && typeof tree === "object" && tree.type === "col") assert.equal(tree.props.gap, 0);
    const text = dumped(tree);
    assert.equal(text.includes("\u00A0"), false);
    assert.equal(text.includes("65536"), false);
    assert.equal(text.includes("ctx "), false);
    assert.match(plain(tree), /39% left/);
    assert.match(plain(tree), /0% left/);
    assert.equal(plain(tree).includes("150%"), false);
    assert.equal(nodes(tree).some((node) => node.type === "spacer"), true);
    assert.equal(nodes(tree).some((node) => node.type === "link"
      && node.props.href === "https://example.com/fish"), true);
    const row = nodes(tree).find((node) => node.type === "row" && node.children.some((child) => child && typeof child === "object" && child.type === "spacer"));
    assert.equal(row?.type === "row" && row.props.gap, 1);

    const stale = plain(renderStatusline(rc({
      quotas: [quota({ expired: true, resetText: null, paceDeltaPct: null, elapsedPct: 100 })],
    })));
    assert.match(stale, /stale/);
    assert.equal(stale.includes("19:41"), false);
    assert.equal(stale.includes("↓"), false);

    const ascii = plain(renderStatusline(rc({ config: { glyphs: "ascii", contextWidget: "bar" } })));
    assert.match(ascii, /ctx /);
    assert.equal(ascii.includes("▀"), false);
  });

  it("drops an invalid egg, hides safe permissions, and badges unsafe or full-auto", () => {
    const hidden = dumped(renderStatusline(rc({
      config: { eggLink: { label: "x", href: "javascript:alert(1)" } },
    })));
    assert.equal(hidden.includes("javascript:"), false);
    assert.equal(nodes(renderStatusline(rc())).some((node) => node.type === "badge"), false);

    const unsafe = renderStatusline(rc({
      state: {
        ...baseState(),
        thread: {
          ...baseState().thread!,
          permissions: { display_name: "off", type: "disabled" },
        },
      },
    }));
    assert.equal(nodes(unsafe).some((node) => node.type === "badge" && node.props?.color === "danger"), true);
    assert.match(plain(unsafe), /UNSAFE/);

    const auto = renderStatusline(rc({
      state: {
        ...baseState(),
        thread: {
          ...baseState().thread!,
          approval: { policy: "never", reviewer: "user" },
        },
      },
    }));
    assert.match(plain(auto), /AUTO/);
  });

  it("shows parent repoName when worktree folder mirrors branch, dedupes when repoName is absent, and marks untracked repos dirty", () => {
    const withProject = plain(renderStatusline(rc({
      state: baseState("0.175.0", "D:/worktrees/PhasedddSkill/refactor-cometix-v2"),
      git: git({ branch: "refactor/cometix-v2", worktree: true, repoName: "PhasedddSkill", dirty: false, staged: false, untracked: true, added: 0, deleted: 0 }),
    })));
    assert.equal(withProject.includes("\u{f024b} PhasedddSkill"), true);
    assert.equal(withProject.includes("refactor/cometix-v2*"), true);

    const hidden = dumped(renderStatusline(rc({
      state: baseState("0.175.0", "D:/wt/feature-x"),
      git: git({ branch: "feature-x", dirty: false, staged: false, untracked: true, added: 0, deleted: 0 }),
    })));
    assert.equal(hidden.includes("\u{f024b}"), false);
    assert.equal(hidden.includes("\u{f02a2}"), true);
    assert.match(hidden, /feature-x\*/);

    const nonWorktree = dumped(renderStatusline(rc({
      state: baseState("0.175.0", "D:/repos/main"),
      git: git({ branch: "main", worktree: false }),
    })));
    assert.equal(nonWorktree.includes("\u{f024b}"), true);

    const shown = dumped(renderStatusline(rc({
      state: baseState("0.175.0", "D:/wt/other"),
      git: git({ branch: "feature-x", worktree: true }),
    })));
    assert.equal(shown.includes("\u{f024b}"), true);
    assert.equal(shown.includes("\u{f1bb}"), false);
    assert.match(shown, /\+148/);
    assert.match(shown, /-39/);
  });

  it("maps Sol/Luna/Terra/Astra celestial model icons and renders non-overlapping cash icon", () => {
    const cases: Array<[string, string]> = [
      ["gpt-6.2-sol", "\u{f0599}"],
      ["gpt-6.2-luna", "\u{f0594}"],
      ["gpt-6.2-terra", "\u{f01e7}"],
      ["gpt-6.2-astra", "\u{f0674}"],
      ["gpt-5", "✦"],
    ];
    for (const [id, expectedIcon] of cases) {
      const state = baseState();
      state.thread!.model = { id, display_name: id.toUpperCase(), provider: "openai" };
      const out = plain(renderStatusline(rc({ state, cost: { sessionUsd: 4.49, todayUsd: 12.8, estimated: false, todayEstimated: false } })));
      assert.equal(out.includes(expectedIcon), true, `expected ${expectedIcon} for ${id}`);
      assert.equal(out.includes("\u{f0114} $4.49"), true);
    }
  });

  it("falls back to a literal summary below 0.174.0 or when cli_version is absent/unknown", () => {
    const old = renderStatusline(rc({
      state: baseState("0.173.0"),
      config: { percentMode: "remaining" },
    }));
    assert.equal(typeof old, "string");
    assert.match(old as string, /GPT-5/);
    assert.match(old as string, /39% left/);
    const missingApp = renderStatusline(rc({ state: { ...baseState(), app: undefined } }));
    assert.equal(typeof missingApp, "string");
    const unknown = renderStatusline(rc({ state: baseState("latest") }));
    assert.equal(typeof unknown, "string");
    const modern = renderStatusline(rc({ state: baseState("0.174.0") }));
    assert.equal(typeof modern, "object");
    assert.equal(inspectUiTree(modern).valid, true);
    const minimal = renderStatusline(rc({ config: { preset: "minimal" }, git: git() }));
    assert.equal(minimal && typeof minimal === "object" && minimal.type === "col", false);
    assert.equal(inspectUiTree(minimal).valid, true);
  });

  it("renders spacer gaps, preserved spaces, OSC 8 links, and a transparent canvas", () => {
    const row = renderUiTreeToPlainLines({
      type: "col",
      props: { gap: 0 },
      children: [
        {
          type: "row",
          props: { gap: 1 },
          children: [
            { type: "text", children: ["L"] },
            { type: "spacer" },
            { type: "text", children: ["R"] },
          ],
        },
        { type: "row", props: { gap: 0 }, children: [{ type: "text", children: ["bottom"] }] },
      ],
    }, 8);
    assert.deepEqual(row, [`L${" ".repeat(6)}R`, "bottom"]);
    assert.deepEqual(renderUiTreeToPlainLines({
      type: "text",
      props: { preserveWhitespace: true },
      children: ["a  b"],
    }, 10), ["a  b"]);
    assert.deepEqual(renderUiTreeToPlainLines({ type: "text", children: ["a  b"] }, 10), ["a b"]);
    assert.deepEqual(renderUiTreeToPlainLines({
      type: "text",
      props: { preserveWhitespace: true, maxLines: 1 },
      children: ["a  b"],
    }, 10), ["a b"]);

    const linked = renderUiTreeToAnsi({
      type: "link",
      props: { href: "https://example.com/fish" },
      children: [{ type: "text", children: ["摸鱼"] }],
    }, 20, null);
    assert.equal(linked.includes("\x1b]8;;https://example.com/fish\x1b\\"), true);
    assert.equal(linked.includes("\x1b]8;;\x1b\\"), true);
    assert.equal(linked.includes("48;2;239;241;245"), false);

    const bare = renderUiTreeToAnsi({ type: "text", children: ["hi"] }, 6, null);
    assert.equal(bare.includes("48;"), false);
    const card = renderUiTreeToAnsi({ type: "text", children: ["hi"] }, 6, "#112233");
    assert.match(card, /48;2;17;34;51/);
    assert.equal(card.replace(/\x1b\[[0-9;]*m/g, "").length, 6);
  });

  it("balances Plan A across two lines: workspace/context on Line 1, spend/timing/quotas on Line 2", () => {
    const tree = renderStatusline(rc({
      config: { eggLink: { label: "摸大肥鱼", href: "https://example.com/fish" } },
      git: git({ worktree: false }),
      cache: { hitPct: 98, cachedTokens: 980, totalInputTokens: 1000 },
      cost: { sessionUsd: 4.49, todayUsd: 12.8, estimated: false, todayEstimated: false },
      timing: { turnElapsedSec: 11, sessionElapsedSec: 400 },
      quotas: [
        quota({ label: "5h", usedPct: 38, remainingPct: 62, paceDeltaPct: 3 }),
        quota({ label: "7d", usedPct: 41, remainingPct: 59, paceDeltaPct: -3, resetText: "Thu 09:00" }),
      ],
    }));
    const [line1 = "", line2 = ""] = renderUiTreeToPlainLines(tree, 140);
    assert.match(line1, /GPT-5/);
    assert.match(line1, /cometix/);
    assert.match(line1, /61%/);
    assert.match(line1, /98% hit/);
    assert.match(line1, /working/);
    assert.match(line1, /摸大肥鱼/);
    assert.equal(line1.includes("$4.49"), false);
    assert.match(line2, /\$4\.49/);
    assert.match(line2, /\$12\.80 today/);
    assert.match(line2, /11s/);
    assert.match(line2, /5h/);
    assert.match(line2, /7d/);
  });

  it("meets dark-shader APCA thresholds and separates adjacent powerline blocks", () => {
    // Every dark hex palette primary slot stays legible on dark emerald hotspot (#193d2d) and Powerline onFill
    for (const id of DARK_PALETTE_IDS) {
      const p = getPalette(id);
      if (!isHexColor(p.onFill)) continue;
      for (const slot of [
        p.categories.identity, p.categories.workspace, p.categories.vcs, p.categories.context,
        p.categories.cache, p.categories.timing, p.categories.quota, p.categories.cost,
        p.categories.today, p.good, p.warn, p.crit,
      ]) {
        if (!isHexColor(slot)) continue;
        const hotspotLc = Math.abs(apcaContrast(slot, "#193d2d") ?? 0);
        const onFillLc = Math.abs(apcaContrast(p.onFill, slot) ?? 0);
        assert.ok(hotspotLc >= 52, `${id} slot ${slot} hotspot |Lc|=${hotspotLc.toFixed(1)} < 52`);
        assert.ok(onFillLc >= 54, `${id} slot ${slot} onFill |Lc|=${onFillLc.toFixed(1)} < 54`);
      }
    }

    // Powerline separates same-category adjacent segments (5h -> 7d, cost -> today) on hex palettes
    const plTree = renderStatusline(rc({
      config: { skin: "powerline", palette: "nord" },
      cost: { sessionUsd: 4.49, todayUsd: 12.8, estimated: false, todayEstimated: false },
      quotas: [
        quota({ label: "5h", usedPct: 38, remainingPct: 62 }),
        quota({ label: "7d", usedPct: 41, remainingPct: 59, resetText: "Thu 09:00" }),
      ],
    }));
    const row2 = plTree && typeof plTree === "object" && plTree.type === "col" ? plTree.children[1] : null;
    const bgs = nodes(row2 ?? null)
      .filter((n) => n.type === "row" && typeof n.props.background === "string" && dumped(n).includes("5h") || dumped(n).includes("7d"))
      .map((n) => (n.type === "row" ? n.props.background : undefined))
      .filter((bg): bg is `#${string}` => isHexColor(bg));
    // Extract exact backgrounds of the 5h and 7d surface rows
    const row5h = nodes(row2 ?? null).find((n) => n.type === "row" && isHexColor(n.props.background) && dumped(n).includes("5h") && !dumped(n).includes("7d"));
    const row7d = nodes(row2 ?? null).find((n) => n.type === "row" && isHexColor(n.props.background) && dumped(n).includes("7d") && !dumped(n).includes("5h"));
    assert.ok(row5h && row5h.type === "row" && isHexColor(row5h.props.background));
    assert.ok(row7d && row7d.type === "row" && isHexColor(row7d.props.background));
    assert.ok(bgs.length >= 2);
    const dist = oklabDistance(row5h.props.background, row7d.props.background) ?? 0;
    assert.ok(dist >= 0.068, `expected separated 5h/7d powerline ΔE_OK >= 0.068, got ${dist}`);

    // Terminal ANSI palette falls back to thin powerline chevron (\uE0B1) between identical named backgrounds
    const termPl = renderStatusline(rc({
      config: { skin: "powerline", palette: "terminal" },
      quotas: [
        quota({ label: "5h", usedPct: 38, remainingPct: 62 }),
        quota({ label: "7d", usedPct: 41, remainingPct: 59, resetText: "Thu 09:00" }),
      ],
    }));
    assert.equal(dumped(termPl).includes("\uE0B1"), true);
  });

  it("previews the demo egg on a transparent canvas, can hide it, and supports --all showcase", async () => {
    const logs: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      logs.push(args.map((arg) => String(arg)).join(" "));
    };
    try {
      await runPreview(DEFAULT_CONFIG, { width: 120 });
      await runPreview(DEFAULT_CONFIG, { width: 120, noEgg: true });
    } finally {
      console.log = original;
    }
    const eggLines = logs.filter((line) => line.includes("摸大肥鱼"));
    assert.equal(eggLines.length, 1);
    assert.equal(eggLines[0]!.includes("\x1b]8;;http://127.0.0.1:49152/dance\x1b\\"), true);
    assert.equal(logs.some((line) => line.includes("48;2;239;241;245")), false);

    const allLogs: string[] = [];
    console.log = (...args: unknown[]) => {
      allLogs.push(args.map((arg) => String(arg)).join(" "));
    };
    try {
      await runPreview(DEFAULT_CONFIG, { all: true, width: 140 });
    } finally {
      console.log = original;
    }
    const joined = allLogs.join("\n");
    assert.equal(joined.includes("=== SKIN: plain"), true);
    assert.equal(joined.includes("=== SKIN: powerline"), true);
    assert.equal(joined.includes("quotaBar=thin"), true);
    assert.equal(joined.includes("quotaBar=pace"), true);
    assert.equal(joined.includes("palette=cometix"), true);
    assert.equal(joined.includes("palette=mono-light"), true);
  });

  it("marks an estimated session and today's total with a tilde", () => {
    const text = plain(renderStatusline(rc({
      cost: { sessionUsd: 1.5, todayUsd: 2, estimated: true, todayEstimated: true },
    })));
    assert.match(text, /~\$1\.50/);
    assert.match(text, /~\$2\.00 today/);
  });
});
