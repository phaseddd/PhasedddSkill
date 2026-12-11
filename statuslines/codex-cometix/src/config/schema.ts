import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { normalizeEggLink } from "../protocol/types.js";
import type {
  ContextWidget, GlyphMode, ModelPriceRate, PaletteId, PercentMode, PresetId, QuotaBarStyle, SkinId, UserConfig,
} from "../protocol/types.js";
import { isModelPriceRate } from "./models-cache.js";

const PRESETS: readonly PresetId[] = ["default", "minimal"];
const SKINS: readonly SkinId[] = ["plain", "pill", "powerline", "bracket"];
const PALETTES: readonly PaletteId[] = [
  "cometix", "cometix-light", "catppuccin-mocha", "catppuccin-latte", "tokyo-night", "tokyo-night-day",
  "rose-pine", "rose-pine-dawn", "gruvbox-dark", "gruvbox-light", "nord", "nord-light",
  "dracula", "dracula-light", "mono-dark", "mono-light", "terminal",
];
const GLYPHS: readonly GlyphMode[] = ["nerd", "unicode", "ascii"];
const PERCENT_MODES: readonly PercentMode[] = ["used", "remaining"];
const CONTEXT_WIDGETS: readonly ContextWidget[] = ["bar", "gauge", "text"];
const QUOTA_BARS: readonly QuotaBarStyle[] = ["pace", "thin", "shapes", "blocks", "none"];

export const DEFAULT_CONFIG: UserConfig = Object.freeze({
  preset: "default",
  skin: "plain",
  palette: "cometix",
  glyphs: "nerd",
  percentMode: "used",
  contextWidget: "gauge",
  quotaBar: "thin",
  barWidth: 8,
  quotaBarWidth: 6,
  eggLink: null,
  autoSyncPrices: true,
  modules: Object.freeze({
    runState: true,
    permissions: true,
    dir: true,
    git: true,
    gitLines: true,
    cache: true,
    quotas: true,
    cost: true,
    todayCost: true,
    timer: true,
  }),
  pricingOverrides: Object.freeze({}),
});

export function getConfigPath(): string {
  return process.env.CODEX_COMETIX_CONFIG
    || join(process.env.CODEX_HOME || join(homedir(), ".codex"), "cometix-statusline.json");
}

function object(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function select<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find((candidate) => candidate === value) ?? fallback;
}

function width(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

export function normalizeConfig(raw: unknown): UserConfig {
  const config = object(raw);
  if (!config) return DEFAULT_CONFIG;

  const rawModules = object(config.modules);
  const modules = { ...DEFAULT_CONFIG.modules };
  for (const key of Object.keys(modules) as (keyof typeof modules)[]) {
    const enabled = rawModules?.[key];
    if (typeof enabled === "boolean") modules[key] = enabled;
  }

  const overrides = Object.entries(object(config.pricingOverrides) ?? {}).flatMap(([key, value]) => {
    if (!key.trim() || !isModelPriceRate(value)) return [];
    const { inputPerMillion, cachedInputPerMillion, cacheWritePerMillion, outputPerMillion } = value;
    const rate: ModelPriceRate = cacheWritePerMillion !== undefined
      ? { inputPerMillion, cachedInputPerMillion, cacheWritePerMillion, outputPerMillion }
      : { inputPerMillion, cachedInputPerMillion, outputPerMillion };
    return [[key.trim(), rate]] as const;
  });
  const quotaBarDefault = !Object.hasOwn(config, "quotaBar") && rawModules?.paceBar === false
    ? "none" : DEFAULT_CONFIG.quotaBar;
  const palette = config.palette === "cometix-dark" ? "cometix" : config.palette;

  return {
    preset: select(config.preset, PRESETS, DEFAULT_CONFIG.preset),
    skin: select(config.skin, SKINS, DEFAULT_CONFIG.skin),
    palette: select(palette, PALETTES, DEFAULT_CONFIG.palette),
    glyphs: select(config.glyphs, GLYPHS, DEFAULT_CONFIG.glyphs),
    percentMode: select(config.percentMode, PERCENT_MODES, DEFAULT_CONFIG.percentMode),
    contextWidget: select(config.contextWidget, CONTEXT_WIDGETS, DEFAULT_CONFIG.contextWidget),
    quotaBar: select(config.quotaBar, QUOTA_BARS, quotaBarDefault),
    barWidth: width(config.barWidth, DEFAULT_CONFIG.barWidth),
    quotaBarWidth: width(config.quotaBarWidth, DEFAULT_CONFIG.quotaBarWidth),
    eggLink: normalizeEggLink(config.eggLink),
    autoSyncPrices: typeof config.autoSyncPrices === "boolean"
      ? config.autoSyncPrices : DEFAULT_CONFIG.autoSyncPrices,
    modules,
    pricingOverrides: Object.fromEntries(overrides),
  };
}

export class ConfigLoader {
  private readonly filePath: string;
  private fileVersion: string | undefined;
  private config = DEFAULT_CONFIG;

  constructor(filePath = getConfigPath()) {
    this.filePath = filePath;
  }

  get(): UserConfig {
    try {
      const stat = statSync(this.filePath, { bigint: true, throwIfNoEntry: false });
      if (stat?.isFile()) {
        const version = `${stat.mtimeNs}/${stat.ctimeNs}/${stat.ino}/${stat.size}`;
        if (version !== this.fileVersion) {
          const json = readFileSync(this.filePath, "utf8").replace(/^\uFEFF/, "");
          this.config = normalizeConfig(JSON.parse(json));
          this.fileVersion = version;
        }
        return this.config;
      }
    } catch {
      // Serve the last good configuration and retry this file version next time.
      return this.config;
    }
    this.fileVersion = undefined;
    this.config = DEFAULT_CONFIG;
    return this.config;
  }
}
