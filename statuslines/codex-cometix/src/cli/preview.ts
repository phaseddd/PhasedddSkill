import {
  inspectUiTree,
  normalizeEggLink,
  type ContextWidget,
  type EggLinkConfig,
  type GlyphMode,
  type PaletteId,
  type PresetId,
  type QuotaBarStyle,
  type QuotaMetric,
  type RenderContext,
  type SkinId,
  type StatuslineState,
  type UserConfig,
} from "../protocol/types.js";
import { computeQuotaMetrics } from "../collectors/session-tracker.js";
import { DARK_PALETTE_IDS, getPalette, LIGHT_PALETTE_IDS } from "../design/palettes.js";
import { renderStatusline } from "../design/renderer.js";
import { renderUiTreeToAnsi } from "./ansi.js";

export interface PreviewOptions {
  preset?: PresetId;
  skin?: SkinId;
  palette?: PaletteId;
  glyphs?: GlyphMode;
  contextWidget?: ContextWidget;
  quotaBar?: QuotaBarStyle;
  eggLabel?: string;
  eggHref?: string;
  noEgg?: boolean;
  all?: boolean;
  allSkins?: boolean;
  allPalettes?: boolean;
  light?: boolean;
  card?: boolean;
  width?: number;
}

const ALL_SKINS: readonly SkinId[] = ["plain", "pill", "powerline", "bracket"];

const DEMO_EGG_LINK: EggLinkConfig = {
  label: "摸大肥鱼",
  href: "http://127.0.0.1:49152/dance",
};

function sampleState(nowSec: number): StatuslineState {
  const primaryResetsAt = nowSec + 11_700; // ~3h15m left in 5h window (35% elapsed)
  const secondaryResetsAt = nowSec + 338_400; // ~3.9d left in 7d window (~44% elapsed)
  return {
    app: { cli_version: "0.175.0", display_mode: "standard" },
    config: { statusline_items: [] },
    account: {
      rate_limits: [
        {
          limit_id: "codex",
          limit_name: null,
          primary_limit: { used_percent: 38, window_minutes: 300, resets_at: primaryResetsAt },
          secondary_limit: { used_percent: 41, window_minutes: 10080, resets_at: secondaryResetsAt },
        },
      ],
    },
    thread: {
      id: "preview-codex-cometix",
      name: "codex-cometix preview",
      agent: { state: "working" },
      model: {
        id: "gpt-6.2-sol",
        display_name: "GPT-6.2-Sol",
        provider: "openai",
        reasoning_level: "xhigh",
      },
      workspace: { cwd: "D:/PhasedddSkill" },
      approval: { policy: "on-request", reviewer: "user" },
      permissions: {
        display_name: "default",
        type: "managed",
        file_system: { type: "restricted" },
        network: "restricted",
      },
      usage: {
        context: {
          context_window_size: 512_000,
          used_tokens: 311_000,
          used_percentage: 61,
        },
        total: {
          total_input_tokens: 311_000,
          cache_read_input_tokens: 304_780,
          cache_write_input_tokens: 0,
          other_input_tokens: 6_220,
          output_tokens: 14_200,
        },
        cost: { total_cost_usd: 4.49 },
      },
    },
  };
}

function buildSampleContext(config: UserConfig, nowMs: number): RenderContext {
  const nowSec = Math.floor(nowMs / 1000);
  const state = sampleState(nowSec);
  const quotas: QuotaMetric[] = computeQuotaMetrics(state.account?.rate_limits, nowMs);

  return {
    state,
    config,
    nowMs,
    git: {
      isRepo: true,
      branch: "refactor/cometix-v2",
      detached: false,
      dirty: true,
      staged: false,
      untracked: true,
      ahead: 2,
      behind: 0,
      added: 148,
      deleted: 39,
      worktree: true,
      updatedAt: nowMs,
    },
    context: {
      usedPct: 61,
      remainingPct: 39,
      usedTokens: 311_000,
      windowSize: 512_000,
    },
    cache: {
      hitPct: 98,
      cachedTokens: 304_780,
      totalInputTokens: 311_000,
    },
    quotas,
    cost: {
      sessionUsd: 4.49,
      todayUsd: 12.8,
      estimated: false,
      todayEstimated: false,
    },
    timing: {
      turnElapsedSec: 11,
      sessionElapsedSec: 812,
    },
  };
}

function resolvePreviewWidth(requested?: number): number {
  if (typeof requested === "number" && Number.isSafeInteger(requested) && requested >= 40 && requested <= 300) {
    return requested;
  }
  const cols = process.stdout.columns;
  if (typeof cols === "number" && Number.isFinite(cols) && cols >= 40) {
    return Math.min(140, cols);
  }
  return 124;
}

function resolvePreviewEggLink(
  baseEgg: EggLinkConfig | null,
  options: PreviewOptions,
): EggLinkConfig | null {
  if (options.noEgg) return null;
  if (options.eggLabel !== undefined || options.eggHref !== undefined) {
    const label = options.eggLabel ?? baseEgg?.label ?? DEMO_EGG_LINK.label;
    const href = options.eggHref ?? baseEgg?.href ?? DEMO_EGG_LINK.href;
    return normalizeEggLink({ label, href });
  }
  return baseEgg ?? DEMO_EGG_LINK;
}

function printCard(
  title: string,
  config: UserConfig,
  width: number,
  nowMs: number,
  paintCardBg: boolean,
): void {
  const ctx = buildSampleContext(config, nowMs);
  const tree = renderStatusline(ctx);
  const stats = inspectUiTree(tree);
  const palette = getPalette(config.palette);
  // Default preview inherits terminal transparency (NO blinding white slab).
  // Paint surface card only when explicitly requested via `--card` or when previewing a light palette card.
  const bg = paintCardBg && palette.surface.startsWith("#") ? palette.surface : null;
  const ansi = renderUiTreeToAnsi(tree, width, bg);

  console.log(
    `\x1b[1m${title}\x1b[0m  \x1b[2m[nodes ${stats.nodes}/256 · depth ${stats.maxDepth}/16 · ${stats.jsonBytes}B · valid=${stats.valid}]\x1b[0m`,
  );
  console.log(ansi);
  console.log();
}

export async function runPreview(baseConfig: UserConfig, options: PreviewOptions = {}): Promise<void> {
  const nowMs = Date.now();
  const width = resolvePreviewWidth(options.width);
  const eggLink = resolvePreviewEggLink(baseConfig.eggLink, options);

  const merged: UserConfig = {
    ...baseConfig,
    preset: options.preset ?? baseConfig.preset,
    skin: options.skin ?? baseConfig.skin,
    palette: options.palette ?? baseConfig.palette,
    glyphs: options.glyphs ?? baseConfig.glyphs,
    contextWidget: options.contextWidget ?? baseConfig.contextWidget,
    quotaBar: options.quotaBar ?? baseConfig.quotaBar,
    eggLink,
  };

  console.log(`\n\x1b[1mcodex-cometix preview\x1b[0m  (Codex 0.175.0 native UiTree · width=${width})\n`);

  if (options.all) {
    console.log(
      `\x1b[1;36m=== Celestial Model Icons & Quota Bar Comparison ===\x1b[0m\n` +
        `  Sol(太阳): \u{f0599}  Luna(月亮): \u{f0594}  Terra(地球): \u{f01e7}  Astra(星辰): \u{f0674}  Default: ✦  Cash: \u{f0114} $4.49\n`,
    );
    printCard("quotaBar=thin · palette=cometix · skin=plain", { ...merged, palette: "cometix", skin: "plain", quotaBar: "thin" }, width, nowMs, Boolean(options.card));
    printCard("quotaBar=pace · palette=cometix · skin=plain", { ...merged, palette: "cometix", skin: "plain", quotaBar: "pace" }, width, nowMs, Boolean(options.card));

    for (const skin of ALL_SKINS) {
      console.log(`\x1b[1;35m=== SKIN: ${skin} · Dark Palettes (${DARK_PALETTE_IDS.length}) ===\x1b[0m\n`);
      for (const palette of DARK_PALETTE_IDS) {
        printCard(`palette=${palette} · skin=${skin}`, { ...merged, palette, skin }, width, nowMs, Boolean(options.card));
      }
      console.log(`\x1b[1;33m=== SKIN: ${skin} · Light Palettes (${LIGHT_PALETTE_IDS.length}) ===\x1b[0m\n`);
      for (const palette of LIGHT_PALETTE_IDS) {
        printCard(`palette=${palette} · skin=${skin}`, { ...merged, palette, skin }, width, nowMs, true);
      }
    }
    return;
  }

  if (options.allSkins) {
    const palette = getPalette(merged.palette);
    const paintCard = Boolean(options.card || palette.light);
    for (const skin of ALL_SKINS) {
      printCard(
        `skin=${skin} · palette=${merged.palette} · quotaBar=${merged.quotaBar}`,
        { ...merged, skin },
        width,
        nowMs,
        paintCard,
      );
    }
    return;
  }

  if (options.allPalettes) {
    const list = options.light ? LIGHT_PALETTE_IDS : DARK_PALETTE_IDS;
    const paintCard = Boolean(options.card || options.light);
    for (const palette of list) {
      printCard(`palette=${palette} · skin=${merged.skin}`, { ...merged, palette }, width, nowMs, paintCard);
    }
    return;
  }

  const palette = getPalette(merged.palette);
  printCard(
    `palette=${merged.palette} · skin=${merged.skin} · ctx=${merged.contextWidget} · quotaBar=${merged.quotaBar}`,
    merged,
    width,
    nowMs,
    Boolean(options.card || palette.light),
  );
}
