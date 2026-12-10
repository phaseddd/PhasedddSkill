import type { Color, GlyphMode, SkinId, UiElement, UiTree } from "../protocol/types.js";
import { getGlyphs, type GlyphSet } from "./glyphs.js";
import {
  apcaContrast,
  calibrateContrast,
  DARK_SHADER_BACKDROP,
  ensureReadable,
  isHexColor,
  mixColor,
  oklabDistance,
  type Category,
  type Palette,
} from "./palettes.js";

/**
 * Three-layer painting engine aligned to agy-zh-pack (main @ 43594d2d)
 * and Haleclipse/CCometixLine (master @ 1749ff85) on native Codex 0.174/0.175 UiTree:
 * - Metric(Category, Severity, Piece[]) -> Painter(Palette, Skin, GlyphTier) -> UiTree
 * - Uses native `TextProps.preserveWhitespace: true` (ZERO `\u00A0` NBSP hacks).
 * - Severity thresholds match agy-zh-pack: < 70% Normal (retains signature hue), 70-89% Warn, >= 90% Crit.
 * - Dual-line Pace bar uses transparent track in plain skin (no opaque grey brick behind unused cells).
 */

export type Severity = "normal" | "warn" | "crit";

export type TextRole =
  | "Icon"
  | "Text"
  | "Strong"
  | "Muted"
  | "Sep"
  | "Empty"
  | "Good"
  | "Warn"
  | "Bad";

export interface TextPiece {
  role: TextRole;
  text: string;
  inset?: true;
  href?: string;
  title?: string;
}

export interface FillPiece {
  role: "Fill";
  text: string;
  severity: Severity;
  inset?: true;
}

export interface PacePiece {
  role: "Pace";
  cells: number;
  used: boolean;
  elapsed: boolean;
}

export interface RawNodePiece {
  role: "Node";
  node: UiElement;
}

export type Piece = TextPiece | FillPiece | PacePiece | RawNodePiece;

export interface Metric {
  category: Category;
  severity: Severity;
  pieces: readonly Piece[];
}

export interface PaintTheme {
  palette: Palette;
  skin: SkinId;
  glyphs: GlyphMode;
}

interface PaintRun {
  text: string;
  fg: Color;
  bg?: Color;
  strong?: boolean;
  href?: string;
  title?: string;
}

/**
 * agy-zh-pack severity thresholds:
 * Normal (< 70%) keeps the metric's own signature palette hue instead of washing out at 50%.
 */
export function severityFromPct(usedPct: number): Severity {
  if (usedPct >= 90) return "crit";
  if (usedPct >= 70) return "warn";
  return "normal";
}

function needsWhitespacePreserve(text: string): boolean {
  return /^ | $|  |\t/.test(text);
}

function makeSpan(text: string, color?: Color, strong = false): UiElement {
  const preserve = needsWhitespacePreserve(text);
  const props: { color?: Color; weight?: "bold"; preserveWhitespace?: boolean } = {};
  if (color) props.color = color;
  if (strong) props.weight = "bold";
  if (preserve) props.preserveWhitespace = true;
  return Object.keys(props).length > 0
    ? { type: "text", props, children: [text] }
    : { type: "text", children: [text] };
}

function makeSpace(count = 1): UiElement {
  return {
    type: "text",
    props: { preserveWhitespace: true },
    children: [" ".repeat(count)],
  };
}

function makeSurface(background: Color, children: UiElement[]): UiElement {
  return {
    type: "row",
    props: { gap: 0, background },
    children,
  };
}

/**
 * Pill & powerline caps require Nerd Font PUA glyphs (`\uE0B0` / `\uE0B4` / `\uE0B6`).
 * Degrade to clean `[bracket]` whenever `glyphs !== "nerd"` so Unicode mode never emits PUA boxes.
 */
export function resolveEffectiveSkin(skin: SkinId, glyphs: GlyphMode): SkinId {
  if (glyphs !== "nerd" && (skin === "pill" || skin === "powerline")) {
    return "bracket";
  }
  return skin;
}

/**
 * Renders one Metric's Pieces into minimal UiElements with adjacent identical style run-merging.
 * A dual-line Pace bar of any width compresses to at most 3 runs.
 */
export function paintMetricPieces(
  item: Metric,
  theme: PaintTheme,
  glyphSet: GlyphSet,
  segmentBg?: Color,
): UiElement[] {
  const p = theme.palette;
  const baseColor = p.categories[item.category];
  const hue = item.severity === "normal" ? baseColor : p[item.severity];
  const isPowerlineFill = theme.skin === "powerline" && segmentBg !== undefined;

  // In powerline skin, segmentBg IS the vibrant category fill and text uses `onFill` (`pl-ink`).
  const fg = isPowerlineFill
    ? ensureReadable(p.onFill, segmentBg, 55)
    : ensureReadable(hue, segmentBg, 52);

  // Perceptual APCA-calibrated visual hierarchy:
  // Primary (fg >= 55 Lc) > Muted (~46-52 Lc) > Dot (~37-41 Lc) > Track/Divider (~29-34 Lc).
  let track: Color;
  let elapsedTone: Color;
  let quiet: Color;
  let dotColor: Color;

  if (segmentBg && isHexColor(segmentBg) && isHexColor(fg)) {
    const fgLc = Math.abs(apcaContrast(fg, segmentBg) ?? 65);
    const mutedHi = Math.min(56, Math.max(46, fgLc - 9));
    const mutedLo = Math.max(42, mutedHi - 6);
    const mutedSeed = mixColor(segmentBg, isPowerlineFill ? fg : p.ink, 0.72) ?? fg;
    quiet = calibrateContrast(mutedSeed, segmentBg, fg, segmentBg, mutedLo, mutedHi);
    dotColor = calibrateContrast(
      mixColor(segmentBg, quiet, 0.78) ?? quiet,
      segmentBg,
      fg,
      segmentBg,
      Math.max(32, mutedLo - 8),
      Math.max(38, mutedHi - 10),
    );
    track = calibrateContrast(
      mixColor(segmentBg, fg, 0.42) ?? fg,
      segmentBg,
      fg,
      segmentBg,
      28,
      34,
    );
    const elapsedLo = Math.min(40, Math.max(35, fgLc - 20));
    const elapsedHi = Math.min(46, Math.max(41, fgLc - 12));
    elapsedTone = calibrateContrast(
      mixColor(segmentBg, fg, 0.60) ?? fg,
      segmentBg,
      fg,
      segmentBg,
      elapsedLo,
      elapsedHi,
    );
  } else if (segmentBg) {
    // Non-hex semantic ANSI palette inside a filled skin
    track = p.muted;
    elapsedTone = p.muted;
    quiet = fg;
    dotColor = fg;
  } else if (!p.light && isHexColor(p.ink) && isHexColor(p.surface)) {
    // Transparent dark terminal (including dark emerald shader backdrop):
    // strictly preserve primary > quiet > dot > track hierarchy without inverting or disappearing.
    const fgLc = Math.abs(apcaContrast(fg, DARK_SHADER_BACKDROP) ?? 62);
    const mutedHi = Math.min(52, Math.max(44, fgLc - 8));
    const mutedLo = Math.max(42, mutedHi - 4);
    quiet = calibrateContrast(p.muted, DARK_SHADER_BACKDROP, p.ink, p.surface, mutedLo, mutedHi);
    dotColor = calibrateContrast(p.muted, DARK_SHADER_BACKDROP, p.ink, p.surface, 36, 40);
    track = calibrateContrast(p.cellOff, DARK_SHADER_BACKDROP, p.ink, p.surface, 30, 35);
    elapsedTone = calibrateContrast(p.muted, DARK_SHADER_BACKDROP, p.ink, p.surface, 40, 44);
  } else {
    // Light palette on light terminal or ANSI terminal semantic palette
    track = p.cellOff;
    elapsedTone = p.muted;
    quiet = p.muted;
    dotColor = p.muted;
  }

  const roleColor: Record<TextRole, Color> = {
    Icon: isPowerlineFill ? fg : ensureReadable(hue, segmentBg, 52),
    Text: fg,
    Strong: fg,
    Empty: track,
    Muted: quiet,
    Sep: dotColor,
    Good: isPowerlineFill ? fg : ensureReadable(p.good, segmentBg, 52),
    Warn: isPowerlineFill ? fg : ensureReadable(p.warn, segmentBg, 52),
    Bad: isPowerlineFill ? fg : ensureReadable(p.crit, segmentBg, 52),
  };

  const elements: UiElement[] = [];
  const runs: PaintRun[] = [];

  const flushRuns = () => {
    for (const run of runs) {
      if (!run.href && !run.bg && /^ +$/.test(run.text)) {
        elements.push(makeSpace(run.text.length));
        continue;
      }
      const span = makeSpan(run.text, run.fg, run.strong);
      if (run.href) {
        elements.push({
          type: "link",
          props: run.title ? { href: run.href, title: run.title } : { href: run.href },
          children: [span],
        });
      } else {
        elements.push(run.bg ? makeSurface(run.bg, [span]) : span);
      }
    }
    runs.length = 0;
  };

  for (const part of item.pieces) {
    if (part.role === "Node") {
      flushRuns();
      elements.push(part.node);
      continue;
    }

    let run: PaintRun;
    if (part.role === "Pace") {
      if (part.cells <= 0) continue;
      const isAscii = theme.glyphs === "ascii";
      if (isAscii) {
        const ch = part.used ? glyphSet.paceUpper : part.elapsed ? glyphSet.paceLower : glyphSet.paceEmpty;
        run = {
          text: ch.repeat(part.cells),
          fg: part.used ? fg : part.elapsed ? elapsedTone : track,
          bg: segmentBg,
        };
      } else if (part.used && part.elapsed) {
        // Dual-line active: top half = used accent, bottom half = subtle elapsed tone.
        run = {
          text: glyphSet.paceUpper.repeat(part.cells),
          fg,
          bg: elapsedTone,
        };
      } else if (part.used) {
        // Ahead of elapsed: crisp top half only, transparent bottom (inherits terminal/segment bg).
        run = {
          text: glyphSet.paceUpper.repeat(part.cells),
          fg,
        };
      } else if (part.elapsed) {
        // Behind elapsed: crisp bottom half only, transparent top.
        run = {
          text: glyphSet.paceLower.repeat(part.cells),
          fg: elapsedTone,
        };
      } else {
        // Unfilled track: sleek hairline `─` in subtle `cellOff`, zero opaque background brick!
        run = {
          text: glyphSet.paceEmpty.repeat(part.cells),
          fg: track,
        };
      }
    } else {
      if (!part.text) continue;
      const insetBg = part.inset && segmentBg ? track : undefined;
      const resolvedFg =
        part.role === "Fill"
          ? isPowerlineFill
            ? fg
            : ensureReadable(part.severity === "normal" ? baseColor : p[part.severity], insetBg ?? segmentBg, 52)
          : roleColor[part.role];
      run = {
        text: part.text,
        fg: insetBg && part.role === "Empty" ? insetBg : resolvedFg,
        bg: insetBg,
        strong: part.role === "Strong",
        href: part.role === "Fill" ? undefined : part.href,
        title: part.role === "Fill" ? undefined : part.title,
      };
    }

    const prev = runs.at(-1);
    if (
      prev &&
      prev.fg === run.fg &&
      prev.bg === run.bg &&
      prev.strong === run.strong &&
      prev.href === run.href &&
      prev.title === run.title
    ) {
      prev.text += run.text;
    } else {
      runs.push(run);
    }
  }

  flushRuns();
  return elements;
}

function segmentBgFor(item: Metric, theme: PaintTheme, previousBg?: Color): Color | undefined {
  if (item.category === "custom" || item.category === "system") return undefined;
  if (theme.skin !== "pill" && theme.skin !== "powerline") return undefined;
  const p = theme.palette;
  const accent = item.severity === "normal" ? p.categories[item.category] : p[item.severity];
  // Powerline uses true solid vibrant category color + APCA-verified `onFill` (`pl-ink`) text,
  // with automatic subtle tone stepping whenever adjacent blocks fall within ΔE_OK < 0.068.
  if (theme.skin === "powerline") {
    return separatePowerlineBg(accent, previousBg, p);
  }
  // Pill uses soft tinted backdrop + bright colored text.
  if (isHexColor(p.surface) && isHexColor(accent)) {
    return mixColor(p.surface, accent, p.light ? 0.16 : 0.24) ?? p.surface;
  }
  return "surface";
}

/**
 * Prevents adjacent Powerline blocks (e.g., 5h -> 7d, cost -> today, Rosé Pine dir -> git)
 * from visually fusing and swallowing the `` arrow by applying the smallest perceptible
 * tone step (ΔE_OK >= 0.072) that preserves strong `onFill` legibility.
 */
function separatePowerlineBg(bg: Color, previousBg: Color | undefined, p: Palette): Color {
  if (!previousBg || !isHexColor(bg) || !isHexColor(previousBg)) return bg;
  const dist = oklabDistance(previousBg, bg);
  if (dist === null || dist >= 0.068) return bg;

  const directions: Color[] = p.light
    ? [p.surface, p.ink]
    : [p.surface, p.ink];
  let bestFallback: Color = bg;
  let bestFallbackDist = dist;

  for (const t of [0.16, 0.22, 0.28, 0.34]) {
    for (const toward of directions) {
      if (!isHexColor(toward)) continue;
      const cand = mixColor(bg, toward, t);
      if (!cand) continue;
      const d = oklabDistance(previousBg, cand) ?? 0;
      const onFillLc = Math.abs(apcaContrast(p.onFill, cand) ?? 0);
      if (d >= 0.072 && onFillLc >= 52) {
        return cand;
      }
      if (d > bestFallbackDist && Math.abs(apcaContrast(ensureReadable(p.onFill, cand, 52), cand) ?? 0) >= 52) {
        bestFallback = cand;
        bestFallbackDist = d;
      }
    }
  }
  return bestFallback;
}

function isPowerlineTooClose(a: Color, b: Color): boolean {
  if (a === b) return true;
  if (isHexColor(a) && isHexColor(b)) {
    return (oklabDistance(a, b) ?? 1) < 0.055;
  }
  return false;
}

function powerlineThinEdge(glyph: string, bg: Color, p: Palette): UiElement {
  const ink = ensureReadable(p.onFill, bg, 55);
  const subtleEdge = isHexColor(bg) && isHexColor(ink)
    ? calibrateContrast(mixColor(bg, ink, 0.6) ?? ink, bg, ink, bg, 38, 46)
    : ink;
  return makeSurface(bg, [makeSpan(glyph, subtleEdge)]);
}

function plainSeparatorColor(p: Palette): Color {
  if (!p.light && isHexColor(p.separator) && isHexColor(p.ink) && isHexColor(p.surface)) {
    return calibrateContrast(p.separator, DARK_SHADER_BACKDROP, p.ink, p.surface, 31, 36);
  }
  return p.separator;
}

/**
 * Paints a horizontal group of metrics as a compact `row(gap: 0)` using native `preserveWhitespace`.
 */
export function paintGroup(
  items: readonly Metric[],
  theme: PaintTheme,
  compact: boolean,
  side: "left" | "right",
): UiTree {
  if (items.length === 0) return null;
  const glyphs = getGlyphs(theme.glyphs);
  const { skin, palette: p } = theme;
  const children: UiElement[] = [];

  if (skin === "powerline" && side === "right") {
    let previousBg: Color | undefined;
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const bg = segmentBgFor(item, theme, previousBg);
      const content = paintMetricPieces(item, theme, glyphs, bg);
      if (bg) {
        if (previousBg && isPowerlineTooClose(previousBg, bg)) {
          children.push(powerlineThinEdge(glyphs.powerlineLeftThin, bg, p));
        } else {
          const cap = makeSpan(glyphs.powerlineLeft, bg);
          children.push(previousBg ? makeSurface(previousBg, [cap]) : cap);
        }
        children.push(makeSurface(bg, [makeSpace(1), ...content, makeSpace(1)]));
      } else {
        if (i > 0 && !previousBg) children.push(makeSpace(1));
        children.push(...content);
      }
      previousBg = bg;
    }
    return { type: "row", props: { gap: 0 }, children };
  }

  let previousBg: Color | undefined;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const bg = segmentBgFor(item, theme, previousBg);
    const isNativeNode = item.pieces.length === 1 && item.pieces[0]?.role === "Node";
    const isCustom = item.category === "custom";

    if (skin === "powerline" && previousBg) {
      if (bg && isPowerlineTooClose(previousBg, bg)) {
        children.push(powerlineThinEdge(glyphs.powerlineRightThin, bg, p));
      } else {
        const edge = makeSpan(glyphs.powerlineRight, previousBg);
        children.push(bg ? makeSurface(bg, [edge]) : edge);
      }
    }

    if (i > 0 && !(skin === "powerline" && previousBg && bg)) {
      if (skin === "plain") {
        children.push(makeSpan(` ${glyphs.sep} `, plainSeparatorColor(p)));
      } else {
        children.push(makeSpace(1));
      }
    }

    const content = paintMetricPieces(item, theme, glyphs, bg);
    if (!bg) {
      if (!isCustom && !isNativeNode && skin === "bracket") {
        children.push(makeSpan("[", plainSeparatorColor(p)), ...content, makeSpan("]", plainSeparatorColor(p)));
      } else {
        children.push(...content);
      }
    } else if (skin === "pill") {
      children.push(makeSpan(glyphs.pillLeft, bg));
      children.push(makeSurface(bg, [makeSpace(1), ...content, makeSpace(1)]));
      children.push(makeSpan(glyphs.pillRight, bg));
    } else {
      children.push(makeSurface(bg, [makeSpace(1), ...content, makeSpace(1)]));
    }

    previousBg = skin === "powerline" ? bg : undefined;
  }

  if (skin === "powerline" && previousBg) {
    children.push(makeSpan(glyphs.powerlineRight, previousBg));
  }

  return { type: "row", props: { gap: 0 }, children };
}
