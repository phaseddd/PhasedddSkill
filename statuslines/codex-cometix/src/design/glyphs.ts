import type { GlyphMode, RunState } from "../protocol/types.js";

/**
 * Glyph tiers aligned to Haleclipse/CCometixLine (master @ 1749ff85):
 * - nerd: Nerd Font v3 PUA icons + 8-slice gauge rings + powerline/pill caps
 * - unicode: Universal single-cell symbols + 5-slice gauge rings
 * - ascii: Pure 7-bit ASCII (zero font requirements)
 */

export interface GlyphSet {
  mode: GlyphMode;
  sep: string;
  dot: string;
  worktree: string;
  ahead: string;
  behind: string;
  dirty: string;
  barFull: string;
  barEmpty: string;
  paceCell: string;
  paceFast: string;
  paceSlow: string;
  paceEven: string;
  warnIcon: string;
  pillLeft: string;
  pillRight: string;
  powerlineRight: string;
  powerlineLeft: string;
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
    worktree: "\u{f1bb}",
    ahead: "↑",
    behind: "↓",
    dirty: "*",
    barFull: "█",
    barEmpty: "░",
    paceCell: "▀",
    paceFast: "⇡",
    paceSlow: "⇣",
    paceEven: "±",
    warnIcon: "⚠",
    pillLeft: "\uE0B6",
    pillRight: "\uE0B4",
    powerlineRight: "\uE0B0",
    powerlineLeft: "\uE0B2",
    runState: {
      starting: "…",
      ready: "●",
      working: "✧",
      waiting: "◌",
      thinking: "✧",
    },
    gaugeSteps: NERD_GAUGE,
  },
  unicode: {
    mode: "unicode",
    sep: "│",
    dot: "·",
    worktree: "⑂",
    ahead: "↑",
    behind: "↓",
    dirty: "*",
    barFull: "█",
    barEmpty: "░",
    paceCell: "▀",
    paceFast: "⇡",
    paceSlow: "⇣",
    paceEven: "±",
    warnIcon: "⚠",
    pillLeft: "\uE0B6",
    pillRight: "\uE0B4",
    powerlineRight: "\uE0B0",
    powerlineLeft: "\uE0B2",
    runState: {
      starting: "…",
      ready: "●",
      working: "✧",
      waiting: "◌",
      thinking: "✧",
    },
    gaugeSteps: UNICODE_GAUGE,
  },
  ascii: {
    mode: "ascii",
    sep: "|",
    dot: ".",
    worktree: "wt",
    ahead: "+",
    behind: "-",
    dirty: "*",
    barFull: "=",
    barEmpty: "-",
    paceCell: "=",
    paceFast: "+",
    paceSlow: "-",
    paceEven: "",
    warnIcon: "!",
    pillLeft: "",
    pillRight: "",
    powerlineRight: "",
    powerlineLeft: "",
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

export function pickGaugeGlyph(percent: number, glyphs: GlyphSet): string | null {
  const steps = glyphs.gaugeSteps;
  if (steps.length === 0) return null;
  const clamped = Math.min(100, Math.max(0, percent));
  const idx = Math.min(steps.length - 1, Math.floor((clamped / 100) * steps.length));
  return steps[idx]!;
}
