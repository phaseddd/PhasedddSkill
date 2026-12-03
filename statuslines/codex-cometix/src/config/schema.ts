import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isValidLinkHref } from "../protocol/types.js";
import type { ContextWidget, GlyphMode, PaletteId, PercentMode, PresetId, SkinId, UserConfig } from "../protocol/types.js";
import { isModelPriceRate } from "./models-cache.js";

const PRESETS: readonly PresetId[] = ["default", "minimal"];
const SKINS: readonly SkinId[] = ["plain", "pill", "powerline", "bracket"];
const PALETTES: readonly PaletteId[] = [
  "terminal", "catppuccin-mocha", "catppuccin-latte", "tokyo-night", "rose-pine",
  "gruvbox-dark", "gruvbox-light", "nord", "cometix-dark", "cometix-light",
];
const GLYPHS: readonly GlyphMode[] = ["nerd", "unicode", "ascii"];
const PERCENT_MODES: readonly PercentMode[] = ["used", "remaining"];
const CONTEXT_WIDGETS: readonly ContextWidget[] = ["bar", "gauge", "text"];

export const DEFAULT_CONFIG: UserConfig = Object.freeze({
  preset: "default",
  skin: "plain",
  palette: "terminal",
  glyphs: "nerd",
  percentMode: "used",
  contextWidget: "bar",
  barWidth: 8,
  quotaBarWidth: 6,
  eggLink: null,
  modules: Object.freeze({
    runState: true,
    permissions: true,
    dir: true,
    git: true,
    gitLines: true,
    cache: true,
    quotas: true,
    paceBar: true,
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
    const { inputPerMillion, cachedInputPerMillion, outputPerMillion } = value;
    return [[key.trim(), { inputPerMillion, cachedInputPerMillion, outputPerMillion }]] as const;
  });
  const egg = object(config.eggLink);
  const label = typeof egg?.label === "string" ? egg.label.replace(/[\p{Cc}\p{Cs}\s]+/gu, " ").trim() : "";
  const href = egg?.href;
  const labelCols = [...label].reduce((sum, ch) => {
    const cp = ch.codePointAt(0) ?? 0;
    const wide =
      (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe10 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x20000 && cp <= 0x3fffd);
    return sum + (wide ? 2 : 1);
  }, 0);

  return {
    preset: select(config.preset, PRESETS, DEFAULT_CONFIG.preset),
    skin: select(config.skin, SKINS, DEFAULT_CONFIG.skin),
    palette: select(config.palette, PALETTES, DEFAULT_CONFIG.palette),
    glyphs: select(config.glyphs, GLYPHS, DEFAULT_CONFIG.glyphs),
    percentMode: select(config.percentMode, PERCENT_MODES, DEFAULT_CONFIG.percentMode),
    contextWidget: select(config.contextWidget, CONTEXT_WIDGETS, DEFAULT_CONFIG.contextWidget),
    barWidth: width(config.barWidth, DEFAULT_CONFIG.barWidth),
    quotaBarWidth: width(config.quotaBarWidth, DEFAULT_CONFIG.quotaBarWidth),
    eggLink: label && labelCols >= 1 && labelCols <= 10 && isValidLinkHref(href) ? { label, href } : null,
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
