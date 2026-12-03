import type { Color, GlyphMode, SkinId, UiElement, UiTree } from "../protocol/types.js";
import { getGlyphs, type GlyphSet } from "./glyphs.js";
import { ensureReadable, mixColor, type Category, type Palette } from "./palettes.js";

/**
 * Three-layer painting engine aligned to Haleclipse/CCometixLine:
 * Metric(Category, Severity, Piece[]) -> Painter(Palette, Skin, GlyphTier) -> UiTree
 */

export type Severity = "normal" | "warn" | "crit";

export type TextRole = "Icon" | "Text" | "Strong" | "Muted" | "Sep" | "Empty" | "Good" | "Bad";

export interface TextPiece {
  role: TextRole;
  text: string;
  inset?: true;
  href?: string;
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

export type Piece = TextPiece | FillPiece | PacePiece;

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
}

const NBSP = "\u00A0";

export function severityFromPct(usedPct: number): Severity {
  if (usedPct >= 80) return "crit";
  if (usedPct >= 50) return "warn";
  return "normal";
}

function preserveEdgeSpaces(text: string): string {
  return text.replace(/^ +| +$/g, (spaces) => NBSP.repeat(spaces.length));
}

function makeSpan(text: string, color: Color, strong = false): UiElement {
  return {
    type: "text",
    props: strong ? { color, weight: "bold" } : { color },
    children: [preserveEdgeSpaces(text)],
  };
}

function makeSurface(background: Color, children: UiElement[]): UiElement {
  return {
    type: "row",
    props: { gap: 0, background },
    children,
  };
}

export function resolveEffectiveSkin(skin: SkinId, glyphs: GlyphMode): SkinId {
  if (glyphs === "ascii" && (skin === "pill" || skin === "powerline")) {
    return "bracket";
  }
  return skin;
}

/**
 * Renders one Metric's Pieces into minimal UiElements with adjacent identical style run-merging.
 * A dual-line Pace bar of any width (6..12 cells) compresses to at most 3 Pace pieces (~8-9 nodes).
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
  const fg = ensureReadable(hue, segmentBg);

  // Track and elapsed-time tones follow CCometixLine's inset & Pace formulas.
  const track: Color = segmentBg ? (mixColor(segmentBg, fg, 0.22) ?? p.muted) : p.muted;
  const elapsedTone: Color =
    (segmentBg ? mixColor(segmentBg, fg, 0.5) : mixColor(p.muted, p.ink, 0.5)) ?? "white";
  const quiet: Color = segmentBg ? ensureReadable(mixColor(segmentBg, p.ink, 0.5) ?? p.muted, segmentBg) : p.muted;

  const roleColor: Record<TextRole, Color> = {
    Icon: ensureReadable(baseColor, segmentBg),
    Text: fg,
    Strong: fg,
    Empty: quiet,
    Muted: quiet,
    Sep: segmentBg ? quiet : p.separator,
    Good: ensureReadable(p.good, segmentBg),
    Bad: ensureReadable(p.crit, segmentBg),
  };

  const runs: PaintRun[] = [];
  for (const part of item.pieces) {
    let run: PaintRun;
    if (part.role === "Pace") {
      if (part.cells <= 0) continue;
      const bottom = part.elapsed ? elapsedTone : track;
      const isAscii = theme.glyphs === "ascii";
      const top = isAscii
        ? ensureReadable(part.used ? fg : p.ink, bottom)
        : part.used
          ? fg
          : track;
      const ch = isAscii ? (part.used ? "=" : "-") : glyphSet.paceCell;
      run = { text: ch.repeat(part.cells), fg: top, bg: bottom };
    } else {
      if (!part.text) continue;
      const insetBg = part.inset && segmentBg ? track : undefined;
      const resolvedFg =
        part.role === "Fill"
          ? ensureReadable(part.severity === "normal" ? baseColor : p[part.severity], insetBg ?? segmentBg)
          : roleColor[part.role];
      run = {
        text: part.text,
        fg: insetBg && part.role === "Empty" ? insetBg : resolvedFg,
        bg: insetBg,
        strong: part.role === "Strong",
        href: part.role === "Fill" ? undefined : part.href,
      };
    }

    const prev = runs.at(-1);
    if (
      prev &&
      prev.fg === run.fg &&
      prev.bg === run.bg &&
      prev.strong === run.strong &&
      prev.href === run.href
    ) {
      prev.text += run.text;
    } else {
      runs.push(run);
    }
  }

  return runs.map((run) => {
    if (!run.href && !run.bg && /^ +$/.test(run.text)) {
      return NBSP.repeat(run.text.length);
    }
    const span = makeSpan(run.text, run.fg, run.strong);
    if (run.href) {
      return { type: "link", props: { href: run.href }, children: [span] };
    }
    return run.bg ? makeSurface(run.bg, [span]) : span;
  });
}

function segmentBgFor(item: Metric, theme: PaintTheme): Color | undefined {
  if (item.category === "custom") return undefined;
  if (theme.skin !== "pill" && theme.skin !== "powerline") return undefined;
  const p = theme.palette;
  const accent = item.severity === "normal" ? p.categories[item.category] : p[item.severity];
  return mixColor(p.surface, accent, p.light ? 0.16 : 0.22) ?? "black";
}

/**
 * Paints a horizontal group of metrics (left or right side of a row) as a single compact row(gap: 0).
 * Using row(gap: 0) avoids nesting row nodes inside text nodes and keeps preferred width exact.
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
    // Right-hand powerline points left (E0B2) into each colored segment, ending clean at the right edge.
    let previousBg: Color | undefined;
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const bg = segmentBgFor(item, theme);
      const content = paintMetricPieces(item, theme, glyphs, bg);
      if (bg) {
        const cap = makeSpan(glyphs.powerlineLeft, bg);
        children.push(previousBg ? makeSurface(previousBg, [cap]) : cap);
        children.push(makeSurface(bg, [NBSP, ...content, NBSP]));
      } else {
        // Only add a spacer if the previous item did not already end with a padded colored block.
        if (i > 0 && !previousBg) children.push(NBSP);
        children.push(...content);
      }
      previousBg = bg;
    }
    return { type: "row", props: { gap: 0 }, children };
  }

  let previousBg: Color | undefined;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const bg = segmentBgFor(item, theme);
    const isCustom = item.category === "custom";

    if (skin === "powerline" && previousBg) {
      const edge = makeSpan(glyphs.powerlineRight, previousBg);
      children.push(bg ? makeSurface(bg, [edge]) : edge);
    }

    if (i > 0 && !(skin === "powerline" && previousBg && bg)) {
      if (skin === "plain") {
        children.push(makeSpan(compact ? glyphs.sep : ` ${glyphs.sep} `, p.separator));
      } else {
        children.push(NBSP);
      }
    }

    const content = paintMetricPieces(item, theme, glyphs, bg);
    if (!bg) {
      if (!isCustom && skin === "bracket") {
        children.push(makeSpan("[", p.separator), ...content, makeSpan("]", p.separator));
      } else {
        children.push(...content);
      }
    } else if (skin === "pill") {
      children.push(makeSpan(glyphs.pillLeft, bg));
      children.push(makeSurface(bg, [NBSP, ...content, NBSP]));
      children.push(makeSpan(glyphs.pillRight, bg));
    } else {
      // Left-hand powerline
      children.push(makeSurface(bg, [NBSP, ...content, NBSP]));
    }

    previousBg = skin === "powerline" ? bg : undefined;
  }

  if (skin === "powerline" && previousBg) {
    children.push(makeSpan(glyphs.powerlineRight, previousBg));
  }

  return { type: "row", props: { gap: 0 }, children };
}
