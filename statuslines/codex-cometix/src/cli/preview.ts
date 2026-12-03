import {
  inspectUiTree,
  type ContextWidget,
  type GlyphMode,
  type PaletteId,
  type PresetId,
  type RenderContext,
  type SkinId,
  type StatuslineState,
  type UserConfig,
} from "../protocol/types.js";
import { getPalette, PALETTE_IDS } from "../design/palettes.js";
import { renderStatusline } from "../design/renderer.js";
import { renderUiTreeToAnsi } from "./ansi.js";

export interface PreviewOptions {
  preset?: PresetId;
  skin?: SkinId;
  palette?: PaletteId;
  glyphs?: GlyphMode;
  contextWidget?: ContextWidget;
  eggLabel?: string;
  eggHref?: string;
  allSkins?: boolean;
  allPalettes?: boolean;
  width?: number;
}

const ALL_SKINS: readonly SkinId[] = ["plain", "pill", "powerline", "bracket"];

function sampleState(): StatuslineState {
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    app: { cli_version: "0.173.0", display_mode: "standard" },
    config: { statusline_items: [] },
    account: {
      rate_limits: [
        {
          limit_id: "codex",
          limit_name: null,
          primary_limit: { used_percent: 68, window_minutes: 300, resets_at: nowSec + 9900 },
          secondary_limit: { used_percent: 28, window_minutes: 10080, resets_at: nowSec + 350_000 },
        },
      ],
    },
    thread: {
      id: "preview-v2-thread",
      name: "codex-cometix v2 preview",
      agent: { state: "working" },
      model: {
        id: "gpt-6.2-sol",
        display_name: "GPT-6.2-Sol",
        provider: "openai",
        reasoning_level: "xhigh",
      },
      workspace: { cwd: "D:/worktrees/PhasedddSkill/refactor-cometix-v2" },
      approval: { policy: "on-request", reviewer: "user" },
      permissions: {
        display_name: "default",
        type: "managed",
        file_system: { type: "restricted" },
        network: "restricted",
      },
      usage: {
        context: {
          context_window_size: 200_000,
          used_tokens: 124_000,
          used_percentage: 62,
        },
        total: {
          total_input_tokens: 124_000,
          cache_read_input_tokens: 114_080,
          cache_write_input_tokens: 0,
          other_input_tokens: 9_920,
          output_tokens: 8_420,
        },
        cost: { total_cost_usd: 1.42 },
      },
    },
  };
}

function buildSampleContext(config: UserConfig): RenderContext {
  const nowMs = Date.now();
  return {
    state: sampleState(),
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
      usedPct: 62,
      remainingPct: 38,
      usedTokens: 124_000,
      windowSize: 200_000,
    },
    cache: {
      hitPct: 92,
      cachedTokens: 114_080,
      totalInputTokens: 124_000,
    },
    quotas: [
      {
        label: "5h",
        usedPct: 68,
        remainingPct: 32,
        elapsedPct: 45,
        windowMinutes: 300,
        resetsAt: Math.floor(nowMs / 1000) + 9900,
        resetText: "14:30",
        paceDeltaPct: 23,
      },
      {
        label: "7d",
        usedPct: 28,
        remainingPct: 72,
        elapsedPct: 42,
        windowMinutes: 10080,
        resetsAt: Math.floor(nowMs / 1000) + 350_000,
        resetText: "Thu 09:00",
        paceDeltaPct: -14,
      },
    ],
    cost: {
      sessionUsd: 1.42,
      todayUsd: 6.51,
      estimated: false,
    },
    timing: {
      turnElapsedSec: 47,
      sessionElapsedSec: 812,
    },
    animationTick: 0,
  };
}

function printCard(title: string, config: UserConfig, width: number): void {
  const ctx = buildSampleContext(config);
  const tree = renderStatusline(ctx);
  const stats = inspectUiTree(tree);
  const palette = getPalette(config.palette);
  const bg = palette.surface.startsWith("#") ? palette.surface : null;
  const ansi = renderUiTreeToAnsi(tree, width, bg);

  console.log(
    `\x1b[1m${title}\x1b[0m  \x1b[2m[nodes ${stats.nodes}/256 · depth ${stats.maxDepth}/16 · ${stats.jsonBytes}B · valid=${stats.valid}]\x1b[0m`,
  );
  console.log(ansi);
  console.log();
}

export async function runPreview(baseConfig: UserConfig, options: PreviewOptions = {}): Promise<void> {
  const width = options.width ?? Math.max(84, Math.min(124, process.stdout.columns || 116));
  const eggLink =
    options.eggLabel && options.eggHref
      ? { label: options.eggLabel, href: options.eggHref }
      : baseConfig.eggLink;

  const merged: UserConfig = {
    ...baseConfig,
    preset: options.preset ?? baseConfig.preset,
    skin: options.skin ?? baseConfig.skin,
    palette: options.palette ?? baseConfig.palette,
    glyphs: options.glyphs ?? baseConfig.glyphs,
    contextWidget: options.contextWidget ?? baseConfig.contextWidget,
    eggLink,
  };

  console.log(`\n\x1b[1mcodex-cometix v2 preview\x1b[0m  (width=${width})\n`);

  if (options.allSkins) {
    for (const skin of ALL_SKINS) {
      printCard(`skin=${skin} · palette=${merged.palette} · preset=${merged.preset}`, { ...merged, skin }, width);
    }
    return;
  }

  if (options.allPalettes) {
    for (const palette of PALETTE_IDS) {
      printCard(`palette=${palette} · skin=${merged.skin}`, { ...merged, palette }, width);
    }
    return;
  }

  printCard(
    `preset=${merged.preset} · skin=${merged.skin} · palette=${merged.palette} · ctx=${merged.contextWidget}`,
    merged,
    width,
  );
}
