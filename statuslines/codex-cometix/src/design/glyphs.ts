import type { GlyphMode, RunState } from "../protocol/types.js";

/**
 * Curated glyph tiers aligned to ncdeng/agy-zh-pack (main @ 43594d2d)
 * and Haleclipse/CCometixLine (master @ 1749ff85).
 * Every Nerd Font codepoint is single-cell width and verified in Maple Mono NF CN / NF v3.
 */

export interface ModelIcons {
  default: string;
  sol: string;
  luna: string;
  terra: string;
  astra: string;
}

export interface GlyphSet {
  mode: GlyphMode;
  sep: string;
  dot: string;
  model: string;
  modelIcons: ModelIcons;
  dir: string;
  git: string;
  cache: string;
  cost: string;
  today: string;
  timer: string;
  quota5h: string;
  quota7d: string;
  ahead: string;
  behind: string;
  dirty: string;
  barFull: string;
  barEmpty: string;
  thinFull: string;
  thinEmpty: string;
  shapeFull: string;
  shapeEmpty: string;
  paceUpper: string;
  paceLower: string;
  paceEmpty: string;
  paceFast: string;
  paceSlow: string;
  warnIcon: string;
  pillLeft: string;
  pillRight: string;
  powerlineRight: string;
  powerlineRightThin: string;
  powerlineLeft: string;
  powerlineLeftThin: string;
  runState: Record<RunState, string>;
  gaugeSteps: readonly string[];
}

const NERD_GAUGE = [
  "\u{f0a9e}",
  "\u{f0a9f}",
  "\u{f0aa0}",
  "\u{f0aa1}",
  "\u{f0aa2}",
  "\u{f0aa3}",
  "\u{f0aa4}",
  "\u{f0aa5}",
] as const;

const UNICODE_GAUGE = ["○", "◔", "◑", "◕", "●"] as const;

const GLYPH_SETS: Record<GlyphMode, GlyphSet> = {
  nerd: {
    mode: "nerd",
    sep: "│",
    dot: "·",
    model: "✦",            // Fallback sparkle for non-celestial models
    modelIcons: {
      default: "✦",
      sol: "\u{f0599}",    // md-white_balance_sunny (Sol = Sun, verified 8 contours, 1.21x in MapleMono NF CN)
      luna: "\u{f0594}",   // md-weather_night (Luna = Moon, verified 4 contours, 1.36x)
      terra: "\u{f01e7}",  // md-earth (Terra = Earth, verified 3 contours, 1.39x)
      astra: "\u{f0674}",  // md-creation (Astra = Stars/sparkles, verified 3 contours, 1.53x)
    },
    dir: "\u{f024b}",      // md-folder (CCometixLine & Maple Mono NF CN verified)
    git: "\u{f02a2}",      // md-git (CCometixLine & Maple Mono NF CN verified)
    cache: "\u{f1c0}",     // fa-database (CCometixLine & agy-zh-pack)
    cost: "\u{f0114}",     // md-cash (verified 3 contours, 1.25x in MapleMono NF CN Regular+Bold, zero overlap)
    today: "\u{f073}",     // fa-calendar (CCometixLine & agy-zh-pack calendar_month)
    timer: "\u{f251}",     // fa-hourglass-start (matches agy-zh-pack hourglass_top, 1.15x)
    quota5h: "\u{f0954}",  // md-clock (Material clock matching agy-zh-pack schedule, 1.39x)
    quota7d: "\u{f073}",   // fa-calendar (matches agy-zh-pack event)
    ahead: "↑",
    behind: "↓",
    dirty: "*",
    barFull: "█",
    barEmpty: "░",
    thinFull: "━",
    thinEmpty: "─",
    shapeFull: "▰",
    shapeEmpty: "▱",
    paceUpper: "▀",
    paceLower: "▄",
    paceEmpty: "─",
    paceFast: "↑",
    paceSlow: "↓",
    warnIcon: "⚠",
    pillLeft: "\uE0B6",
    pillRight: "\uE0B4",
    powerlineRight: "\uE0B0",
    powerlineRightThin: "\uE0B1",
    powerlineLeft: "\uE0B2",
    powerlineLeftThin: "\uE0B3",
    runState: {
      starting: "…",
      ready: "●",
      working: "●",
      waiting: "◌",
      thinking: "●",
    },
    gaugeSteps: NERD_GAUGE,
  },
  unicode: {
    mode: "unicode",
    sep: "│",
    dot: "·",
    model: "✦",
    modelIcons: {
      default: "✦",
      sol: "☀",
      luna: "☽",
      terra: "♁",
      astra: "✦",
    },
    dir: "▣",
    git: "⎇",
    cache: "≋",
    cost: "$",
    today: "▦",
    timer: "⧗",
    quota5h: "◷",
    quota7d: "▤",
    ahead: "↑",
    behind: "↓",
    dirty: "*",
    barFull: "█",
    barEmpty: "░",
    thinFull: "━",
    thinEmpty: "─",
    shapeFull: "▰",
    shapeEmpty: "▱",
    paceUpper: "▀",
    paceLower: "▄",
    paceEmpty: "─",
    paceFast: "↑",
    paceSlow: "↓",
    warnIcon: "⚠",
    pillLeft: "",
    pillRight: "",
    powerlineRight: "",
    powerlineRightThin: "",
    powerlineLeft: "",
    powerlineLeftThin: "",
    runState: {
      starting: "…",
      ready: "●",
      working: "●",
      waiting: "◌",
      thinking: "●",
    },
    gaugeSteps: UNICODE_GAUGE,
  },
  ascii: {
    mode: "ascii",
    sep: "|",
    dot: ".",
    model: "",
    modelIcons: {
      default: "",
      sol: "",
      luna: "",
      terra: "",
      astra: "",
    },
    dir: "",
    git: "",
    cache: "",
    cost: "",
    today: "",
    timer: "",
    quota5h: "",
    quota7d: "",
    ahead: "+",
    behind: "-",
    dirty: "*",
    barFull: "=",
    barEmpty: "-",
    thinFull: "=",
    thinEmpty: "-",
    shapeFull: "=",
    shapeEmpty: "-",
    paceUpper: "=",
    paceLower: "_",
    paceEmpty: "-",
    paceFast: "+",
    paceSlow: "-",
    warnIcon: "!",
    pillLeft: "",
    pillRight: "",
    powerlineRight: "",
    powerlineRightThin: "",
    powerlineLeft: "",
    powerlineLeftThin: "",
    runState: {
      starting: "...",
      ready: "*",
      working: "~",
      waiting: "?",
      thinking: "~",
    },
    gaugeSteps: [],
  },
};

export function getGlyphs(mode: GlyphMode): GlyphSet {
  return GLYPH_SETS[mode] ?? GLYPH_SETS.nerd;
}

export function pickModelIcon(
  modelId: string | undefined,
  displayName: string | undefined,
  glyphs: GlyphSet,
): string {
  const probe = `${modelId ?? ""} ${displayName ?? ""}`.toLowerCase();
  if (/(?:^|[^a-z])sol(?:$|[^a-z])/.test(probe)) return glyphs.modelIcons.sol;
  if (/(?:^|[^a-z])luna(?:$|[^a-z])/.test(probe)) return glyphs.modelIcons.luna;
  if (/(?:^|[^a-z])terra(?:$|[^a-z])/.test(probe)) return glyphs.modelIcons.terra;
  if (/(?:^|[^a-z])astra(?:$|[^a-z])/.test(probe)) return glyphs.modelIcons.astra;
  return glyphs.modelIcons.default;
}

export function pickGaugeGlyph(percent: number, glyphs: GlyphSet): string | null {
  const steps = glyphs.gaugeSteps;
  if (steps.length === 0) return null;
  const clamped = Math.min(100, Math.max(0, percent));
  const idx = Math.min(steps.length - 1, Math.floor((clamped / 100) * steps.length));
  return steps[idx]!;
}
