import {
  graphemeWidth,
  type BadgeColor,
  type Color,
  type IconName,
  type RowProps,
  type UiElement,
  type UiTree,
} from "../protocol/types.js";
import { mixColor } from "../design/palettes.js";

/**
 * Faithful terminal ANSI truecolor renderer mirroring Codex CLI v0.174.0 / v0.175.0 UiTree engine:
 * - Supports ALL native elements: col, row, box, spacer, icon, badge, list, list-item, code,
 *   text (with preserveWhitespace & maxLines), link (real OSC 8 hyperlinks!), bold, italic, underline.
 * - Matches codex-rs/tui/src/ui_tree/render/flex.rs: root col passes full width W to every child row;
 *   spacer consumes spare columns before justify; row.gap applies on both sides of spacer.
 * - Uses grapheme clusters (Intl.Segmenter) matching displayWidth() and zero-clobber transparent canvas.
 */

const ESC = "\x1b[";
const RESET = "\x1b[0m";
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const ICON_GLYPHS: Record<IconName, string> = {
  check: "✓",
  x: "✗",
  error: "!",
  warning: "⚠",
  info: "ⓘ",
  clock: "◷",
  circle: "●",
  "empty-circle": "○",
  "circle-dashed": "◌",
  "arrow-up": "↑",
  "arrow-down": "↓",
  "arrow-left": "←",
  "arrow-right": "→",
  timer: "⏱",
  branch: "⑂",
  code: "</>",
};

const BADGE_FG: Record<BadgeColor, Color> = {
  secondary: "#a6adc8",
  info: "#89b4fa",
  success: "#a6e3a1",
  warning: "#f9e2af",
  danger: "#f38ba8",
};

interface Paint {
  fg: Color | null;
  bg: Color | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  href: string | null;
}

const DEFAULT_PAINT: Paint = {
  fg: null,
  bg: null,
  bold: false,
  italic: false,
  underline: false,
  href: null,
};

interface Cell {
  ch: string;
  width: number;
  paint: Paint;
}

const ANSI_FG_CODE: Record<string, string> = {
  black: "30",
  red: "31",
  green: "32",
  yellow: "33",
  blue: "34",
  magenta: "35",
  cyan: "36",
  white: "37",
};

const ANSI_BG_CODE: Record<string, string> = {
  black: "40",
  red: "41",
  green: "42",
  yellow: "43",
  blue: "44",
  magenta: "45",
  cyan: "46",
  white: "47",
};

const SEMANTIC_RGB: Record<string, [number, number, number]> = {
  primary: [205, 214, 244],
  surface: [30, 30, 46],
  accent: [137, 180, 250],
  "status-model": [137, 180, 250],
  "status-path": [166, 227, 161],
  "status-branch": [137, 220, 235],
  "status-state": [249, 226, 175],
  "status-usage": [203, 166, 247],
  "status-limit": [250, 179, 135],
  "status-metadata": [127, 132, 156],
  "status-mode": [243, 139, 168],
  "status-thread": [205, 214, 244],
  "status-progress": [166, 227, 161],
};

function parseHex(color: Color | null): [number, number, number] | null {
  if (!color || !color.startsWith("#") || color.length !== 7) return null;
  const r = Number.parseInt(color.slice(1, 3), 16);
  const g = Number.parseInt(color.slice(3, 5), 16);
  const b = Number.parseInt(color.slice(5, 7), 16);
  return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
}

function paintToAnsi(paint: Paint): string {
  const codes: string[] = ["0"];
  if (paint.bold) codes.push("1");
  if (paint.italic) codes.push("3");
  if (paint.underline) codes.push("4");
  if (paint.fg) {
    const rgb = parseHex(paint.fg) ?? SEMANTIC_RGB[paint.fg];
    if (rgb) codes.push(`38;2;${rgb[0]};${rgb[1]};${rgb[2]}`);
    else if (ANSI_FG_CODE[paint.fg]) codes.push(ANSI_FG_CODE[paint.fg]!);
  }
  if (paint.bg) {
    const rgb = parseHex(paint.bg) ?? SEMANTIC_RGB[paint.bg];
    if (rgb) codes.push(`48;2;${rgb[0]};${rgb[1]};${rgb[2]}`);
    else if (ANSI_BG_CODE[paint.bg]) codes.push(ANSI_BG_CODE[paint.bg]!);
  }
  return `${ESC}${codes.join(";")}m`;
}

function sameSgr(a: Paint, b: Paint): boolean {
  return (
    a.fg === b.fg &&
    a.bg === b.bg &&
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline
  );
}

function makeSpaces(count: number, paint: Paint): Cell[] {
  const out: Cell[] = [];
  for (let i = 0; i < count; i++) {
    out.push({ ch: " ", width: 1, paint: { ...paint, href: null, underline: false } });
  }
  return out;
}

function cellsWidth(cells: readonly Cell[]): number {
  let total = 0;
  for (const c of cells) total += c.width;
  return total;
}

function textToCells(text: string, paint: Paint): Cell[] {
  const cells: Cell[] = [];
  for (const { segment } of GRAPHEMES.segment(text)) {
    cells.push({ ch: segment, width: graphemeWidth(segment), paint });
  }
  return cells;
}

function expandTabs(line: string): string {
  let out = "";
  let col = 0;
  for (const { segment } of GRAPHEMES.segment(line)) {
    if (segment === "\t") {
      const step = 8 - (col % 8);
      out += " ".repeat(step);
      col += step;
    } else {
      out += segment;
      col += graphemeWidth(segment);
    }
  }
  return out;
}

function measureString(text: string, preserveWhitespace: boolean): number {
  let maxW = 0;
  const source = preserveWhitespace ? text : text.replace(/[ \t]+/g, " ");
  for (const line of source.split("\n")) {
    const expanded = preserveWhitespace ? expandTabs(line) : line;
    let w = 0;
    for (const { segment } of GRAPHEMES.segment(expanded)) {
      w += graphemeWidth(segment);
    }
    if (w > maxW) maxW = w;
  }
  return maxW;
}

function measurePreferred(node: UiElement | null, preserveWhitespace = false): number {
  if (node === null) return 0;
  if (typeof node === "string") return measureString(node, preserveWhitespace);
  switch (node.type) {
    case "spacer":
      return 0;
    case "icon":
      return measureString(ICON_GLYPHS[node.props.name] ?? "?", true);
    case "badge": {
      const parts = node.children.map((c) =>
        typeof c === "string"
          ? c.replace(/\s+/g, " ").trim()
          : ICON_GLYPHS[c.props.name] ?? "?",
      ).filter(Boolean);
      return measureString(` ${parts.join(" ")} `, true);
    }
    case "col": {
      let maxW = 0;
      for (const c of node.children) {
        const w = measurePreferred(c, preserveWhitespace);
        if (w > maxW) maxW = w;
      }
      return maxW;
    }
    case "box": {
      if (node.props.direction === "row") {
        return measureRow(node.children, node.props.gap, preserveWhitespace);
      }
      let maxW = 0;
      for (const c of node.children) {
        const w = measurePreferred(c, preserveWhitespace);
        if (w > maxW) maxW = w;
      }
      return maxW;
    }
    case "row":
      return measureRow(node.children, node.props.gap, preserveWhitespace);
    case "list": {
      const marker = node.props?.marker ?? "bullet";
      let maxW = 0;
      for (let i = 0; i < node.children.length; i++) {
        const prefix = marker === "none" ? 0 : marker === "number" ? `${i + 1}. `.length : 2;
        const w = prefix + measurePreferred(node.children[i]!, preserveWhitespace);
        if (w > maxW) maxW = w;
      }
      return maxW;
    }
    case "text": {
      const pw = Boolean(node.props?.preserveWhitespace && !node.props?.maxLines);
      let sum = 0;
      for (const c of node.children) sum += measurePreferred(c, pw);
      return sum;
    }
    case "code": {
      let sum = 0;
      for (const c of node.children) sum += measurePreferred(c, true);
      return sum;
    }
    default: {
      let sum = 0;
      for (const c of node.children) sum += measurePreferred(c, preserveWhitespace);
      return sum;
    }
  }
}

function measureRow(children: Array<UiElement | null>, gap: number, preserveWhitespace: boolean): number {
  const kids = children.filter((c): c is UiElement => c !== null);
  if (kids.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < kids.length; i++) {
    if (i > 0) sum += gap;
    sum += measurePreferred(kids[i]!, preserveWhitespace);
  }
  return sum;
}

function normalizeRowChildren(rawKids: UiElement[], groupStrings: boolean): UiElement[] {
  if (!groupStrings) return rawKids;
  const kids: UiElement[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (buf.length > 0) {
      kids.push({ type: "text", children: buf });
      buf = [];
    }
  };
  for (const c of rawKids) {
    if (typeof c === "string") buf.push(c);
    else {
      flush();
      kids.push(c);
    }
  }
  flush();
  return kids;
}

function shareDistribution(space: number, count: number): number[] {
  if (count <= 0) return [];
  const out: number[] = [];
  let prev = 0;
  for (let i = 0; i < count; i++) {
    const next = Math.floor(((i + 1) * space + Math.floor(count / 2)) / count);
    out.push(next - prev);
    prev = next;
  }
  return out;
}

function clampRows(rows: Cell[][], maxLines: number, availWidth: number): Cell[][] {
  if (rows.length <= maxLines) return rows;
  const kept = rows.slice(0, maxLines);
  const last = kept[kept.length - 1] ?? [];
  const ellipsis: Cell = {
    ch: "…",
    width: 1,
    paint: { ...(last.at(-1)?.paint ?? DEFAULT_PAINT), href: null, underline: false },
  };
  const trimmed: Cell[] = [];
  let w = 0;
  for (const cell of last) {
    if (w + cell.width + 1 > availWidth) break;
    trimmed.push(cell);
    w += cell.width;
  }
  trimmed.push(ellipsis);
  kept[kept.length - 1] = trimmed;
  return kept;
}

function layoutRowNode(
  children: Array<UiElement | null>,
  props: RowProps,
  availWidth: number,
  fullWidth: boolean,
  paint: Paint,
  preserveWhitespace: boolean,
  groupStringsByDefault = false,
): Cell[][] {
  const gap = Math.min(props.gap, availWidth + 1);
  const wrap = props.wrap ?? "nowrap";
  const justify = props.justify;
  const nextPaint: Paint = { ...paint, bg: props.background ?? paint.bg };
  const rawKids = children.filter((c): c is UiElement => c !== null);
  if (rawKids.length === 0) return [];

  const hasSpacer = rawKids.some((c) => typeof c !== "string" && c.type === "spacer");
  const kids = normalizeRowChildren(rawKids, groupStringsByDefault || Boolean(justify) || hasSpacer);

  const pref = measureRow(kids, gap, preserveWhitespace);
  const boxW = fullWidth ? availWidth : Math.min(availWidth, pref);

  const bands: UiElement[][] = [];
  if (wrap === "wrap") {
    let cur: UiElement[] = [];
    let curW = 0;
    for (const kid of kids) {
      const kw = measurePreferred(kid, preserveWhitespace);
      if (cur.length > 0 && curW + gap + kw > boxW) {
        bands.push(cur);
        cur = [kid];
        curW = kw;
      } else {
        if (cur.length > 0) curW += gap;
        cur.push(kid);
        curW += kw;
      }
    }
    if (cur.length > 0) bands.push(cur);
  } else {
    bands.push(kids);
  }

  const outRows: Cell[][] = [];
  for (const band of bands) {
    const spacerIndices: number[] = [];
    const rendered: Cell[][][] = [];
    const widths: number[] = [];

    for (let i = 0; i < band.length; i++) {
      const child = band[i]!;
      if (typeof child !== "string" && child.type === "spacer") {
        spacerIndices.push(i);
        rendered.push([]);
        widths.push(0);
      } else {
        const sub = layoutNode(child, boxW, false, nextPaint, preserveWhitespace);
        rendered.push(sub);
        widths.push(Math.max(0, ...sub.map(cellsWidth)));
      }
    }

    const maxH = Math.max(0, ...rendered.map((r) => r.length));
    if (maxH === 0) continue;

    const totalKidsW = widths.reduce((sum, w) => sum + w, 0);
    const totalBaseGap = gap * Math.max(0, band.length - 1);
    const rawSpare = Math.max(0, boxW - totalKidsW - totalBaseGap);

    // Match codex-rs flex.rs: spacers consume spare width BEFORE justify!
    const spacerWidths = new Map<number, number>();
    let spare = rawSpare;
    if (spacerIndices.length > 0) {
      const shares = shareDistribution(rawSpare, spacerIndices.length);
      for (let idx = 0; idx < spacerIndices.length; idx++) {
        spacerWidths.set(spacerIndices[idx]!, shares[idx]!);
      }
      spare = 0;
    }

    let lead = 0;
    const gaps = Array<number>(Math.max(0, band.length - 1)).fill(gap);
    if (justify === "center") {
      lead = Math.floor(spare / 2);
    } else if (justify === "end") {
      lead = spare;
    } else if (justify === "between" && gaps.length > 0) {
      const shares = shareDistribution(spare, gaps.length);
      for (let i = 0; i < gaps.length; i++) {
        gaps[i] = gaps[i]! + shares[i]!;
      }
    }

    for (let y = 0; y < maxH; y++) {
      const line: Cell[] = [];
      if (lead > 0) line.push(...makeSpaces(lead, nextPaint));
      for (let i = 0; i < band.length; i++) {
        if (i > 0 && gaps[i - 1]! > 0) {
          line.push(...makeSpaces(gaps[i - 1]!, nextPaint));
        }
        if (spacerWidths.has(i)) {
          const sw = spacerWidths.get(i)!;
          if (sw > 0) line.push(...makeSpaces(sw, nextPaint));
        } else {
          const rowCells = rendered[i]![y] ?? [];
          line.push(...rowCells);
          const padW = widths[i]! - cellsWidth(rowCells);
          if (padW > 0 && i < band.length - 1) {
            line.push(...makeSpaces(padW, nextPaint));
          }
        }
      }
      outRows.push(line);
    }
  }
  return outRows;
}

function layoutColNode(
  children: Array<UiElement | null>,
  gap: number,
  availWidth: number,
  fullWidth: boolean,
  paint: Paint,
  preserveWhitespace: boolean,
): Cell[][] {
  const kids = children.filter((c): c is UiElement => c !== null);
  const out: Cell[][] = [];
  for (let i = 0; i < kids.length; i++) {
    if (i > 0 && gap > 0) {
      for (let b = 0; b < gap; b++) out.push([]);
    }
    const child = kids[i]!;
    if (typeof child !== "string" && child.type === "spacer") {
      // Matches codex-rs flex::column: a spacer occupies a slot so `gap` applies before and after it.
      continue;
    }
    // Match codex-rs flex::column: passes full available width down to every direct child!
    const sub = layoutNode(child, availWidth, fullWidth, paint, preserveWhitespace);
    out.push(...sub);
  }
  return out;
}

function layoutInline(
  children: Array<UiElement | null>,
  availWidth: number,
  paint: Paint,
  preserveWhitespace: boolean,
): Cell[][] {
  const kids = children.filter((c): c is UiElement => c !== null);
  if (kids.length === 0) return [];
  const rows: Cell[][] = [[]];
  let anyContent = false;
  for (const child of kids) {
    const sub = layoutNode(child, availWidth, false, paint, preserveWhitespace);
    if (sub.length === 0) continue;
    anyContent = true;
    for (let i = 0; i < sub.length; i++) {
      if (i > 0) rows.push([]);
      rows[rows.length - 1]!.push(...sub[i]!);
    }
  }
  return anyContent ? rows : [];
}

function layoutNode(
  node: UiElement | null,
  availWidth: number,
  fullWidth: boolean,
  paint: Paint,
  preserveWhitespace: boolean,
): Cell[][] {
  if (node === null) return [];

  if (typeof node === "string") {
    if (node.length === 0) return [];
    const normalized = preserveWhitespace ? node : node.replace(/[ \t]+/g, " ");
    return normalized.split("\n").map((line) => {
      const expanded = preserveWhitespace ? expandTabs(line) : line;
      return textToCells(expanded, paint);
    });
  }

  switch (node.type) {
    case "spacer":
      return [];
    case "icon":
      return [textToCells(ICON_GLYPHS[node.props.name] ?? "?", paint)];
    case "badge": {
      const fg = BADGE_FG[node.props?.color ?? "secondary"];
      const baseBg: Color = paint.bg ?? "#1e1e2e";
      const bg = mixColor(baseBg, fg, 0.15) ?? paint.bg;
      const badgePaint: Paint = { ...paint, fg, bg, bold: false, underline: false };
      const parts = node.children
        .map((c) =>
          typeof c === "string"
            ? c.replace(/\s+/g, " ").trim()
            : ICON_GLYPHS[c.props.name] ?? "?",
        )
        .filter(Boolean);
      return [textToCells(` ${parts.join(" ")} `, badgePaint)];
    }
    case "bold":
      return layoutInline(node.children, availWidth, { ...paint, bold: true }, preserveWhitespace);
    case "italic":
      return layoutInline(node.children, availWidth, { ...paint, italic: true }, preserveWhitespace);
    case "underline":
      return layoutInline(node.children, availWidth, { ...paint, underline: true }, preserveWhitespace);
    case "link":
      return layoutInline(
        node.children,
        availWidth,
        { ...paint, underline: true, href: node.props.href },
        preserveWhitespace,
      );
    case "code":
      return layoutInline(node.children, availWidth, { ...paint, fg: paint.fg ?? "accent" }, true);
    case "text": {
      const nextPaint: Paint = {
        ...paint,
        fg: node.props?.color ?? paint.fg,
        bold:
          node.props?.weight === "bold"
            ? true
            : node.props?.weight === "normal"
              ? false
              : paint.bold,
        italic: node.props?.italic ?? paint.italic,
        underline: node.props?.underline ?? paint.underline,
      };
      const maxLines = node.props?.maxLines;
      const nextPreserve = maxLines ? false : Boolean(node.props?.preserveWhitespace ?? preserveWhitespace);
      const rows = layoutInline(node.children, availWidth, nextPaint, nextPreserve);
      return maxLines ? clampRows(rows, maxLines, availWidth) : rows;
    }
    case "col":
      return layoutColNode(node.children, node.props.gap, availWidth, fullWidth, paint, preserveWhitespace);
    case "row":
      return layoutRowNode(node.children, node.props, availWidth, fullWidth, paint, preserveWhitespace, false);
    case "box":
      if (node.props.direction === "row") {
        return layoutRowNode(node.children, node.props, availWidth, fullWidth, paint, preserveWhitespace, true);
      }
      return layoutColNode(node.children, node.props.gap, availWidth, fullWidth, paint, preserveWhitespace);
    case "list": {
      const marker = node.props?.marker ?? "bullet";
      const out: Cell[][] = [];
      for (let i = 0; i < node.children.length; i++) {
        const prefix = marker === "none" ? "" : marker === "number" ? `${i + 1}. ` : "• ";
        const prefixW = prefix.length;
        const sub = layoutNode(node.children[i]!, Math.max(1, availWidth - prefixW), false, paint, preserveWhitespace);
        if (sub.length === 0) continue;
        for (let r = 0; r < sub.length; r++) {
          const lead = r === 0 ? textToCells(prefix, paint) : makeSpaces(prefixW, paint);
          out.push([...lead, ...sub[r]!]);
        }
      }
      return out;
    }
    case "list-item":
      return layoutInline(node.children, availWidth, paint, preserveWhitespace);
  }
}

function clampWidth(width: number): number {
  if (!Number.isFinite(width) || width < 1) return 112;
  return Math.min(500, Math.floor(width));
}

export function renderUiTreeToPlainLines(tree: UiTree, width = 112): string[] {
  if (tree === null) return [];
  const safeWidth = clampWidth(width);
  const rows = layoutNode(tree, safeWidth, true, DEFAULT_PAINT, false);
  return rows.map((cells) => {
    let out = "";
    let col = 0;
    for (const cell of cells) {
      if (col + cell.width > safeWidth) {
        out += "…";
        break;
      }
      out += cell.ch;
      col += cell.width;
    }
    return out;
  });
}

function osc8Open(href: string): string {
  return `\x1b]8;;${href}\x1b\\`;
}

const OSC8_CLOSE = "\x1b]8;;\x1b\\";

export function renderUiTreeToAnsi(tree: UiTree, width = 112, canvasBg: Color | null = null): string {
  if (tree === null) return "";
  const safeWidth = clampWidth(width);
  const basePaint: Paint = { ...DEFAULT_PAINT, bg: canvasBg };
  const rows = layoutNode(tree, safeWidth, true, basePaint, false);
  const lines: string[] = [];

  for (const cells of rows) {
    let out = "";
    let activeSgr: Paint | null = null;
    let activeHref: string | null = null;
    let col = 0;

    for (const cell of cells) {
      if (col + cell.width > safeWidth) {
        if (activeHref) {
          out += OSC8_CLOSE;
          activeHref = null;
        }
        out += "…";
        break;
      }
      if (cell.paint.href !== activeHref) {
        if (activeHref) out += OSC8_CLOSE;
        if (cell.paint.href) out += osc8Open(cell.paint.href);
        activeHref = cell.paint.href;
      }
      if (!activeSgr || !sameSgr(activeSgr, cell.paint)) {
        out += paintToAnsi(cell.paint);
        activeSgr = cell.paint;
      }
      out += cell.ch;
      col += cell.width;
    }

    if (activeHref) {
      out += OSC8_CLOSE;
      activeHref = null;
    }
    if (canvasBg && col < safeWidth) {
      if (!activeSgr || !sameSgr(activeSgr, basePaint)) {
        out += paintToAnsi(basePaint);
        activeSgr = basePaint;
      }
      out += " ".repeat(safeWidth - col);
    }
    if (activeSgr) out += RESET;
    lines.push(out);
  }
  return lines.join("\n");
}
