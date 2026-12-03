import type { Color, UiElement, UiTree } from "../protocol/types.js";

/**
 * Faithful terminal ANSI truecolor renderer mirroring Codex CLI v0.173.0's UiTree layout engine:
 * - Root row receives the available viewport width; nested rows take at most their preferred width.
 * - RowProps.justify ("start" | "center" | "end" | "between") aligns each wrapped group independently.
 * - Zero-height forced group dividers (e.g. gap: 65536 with empty text children) emit 0 rendered rows.
 * - Supports #RRGGBB fg/bg, named ANSI/semantic colors, bold/italic/underline, links, and wide CJK glyphs.
 */

const ESC = "\x1b[";
const RESET = "\x1b[0m";

interface Paint {
  fg: Color | null;
  bg: Color | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

const DEFAULT_PAINT: Paint = {
  fg: null,
  bg: null,
  bold: false,
  italic: false,
  underline: false,
};

interface Cell {
  ch: string;
  width: number;
  paint: Paint;
}

const SEMANTIC_RGB: Record<string, [number, number, number]> = {
  primary: [205, 214, 244],
  surface: [30, 30, 46],
  accent: [137, 180, 250],
  black: [30, 30, 46],
  red: [243, 139, 168],
  green: [166, 227, 161],
  yellow: [249, 226, 175],
  blue: [137, 180, 250],
  magenta: [203, 166, 247],
  cyan: [137, 220, 235],
  white: [205, 214, 244],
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

function parseColor(color: Color | null): [number, number, number] | null {
  if (!color) return null;
  if (color.startsWith("#") && color.length === 7) {
    const r = Number.parseInt(color.slice(1, 3), 16);
    const g = Number.parseInt(color.slice(3, 5), 16);
    const b = Number.parseInt(color.slice(5, 7), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return SEMANTIC_RGB[color] ?? null;
}

function charDisplayWidth(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp === 0) return 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

function paintToAnsi(paint: Paint): string {
  const codes: string[] = ["0"];
  if (paint.bold) codes.push("1");
  if (paint.italic) codes.push("3");
  if (paint.underline) codes.push("4");
  const fg = parseColor(paint.fg);
  if (fg) codes.push(`38;2;${fg[0]};${fg[1]};${fg[2]}`);
  const bg = parseColor(paint.bg);
  if (bg) codes.push(`48;2;${bg[0]};${bg[1]};${bg[2]}`);
  return `${ESC}${codes.join(";")}m`;
}

function samePaint(a: Paint, b: Paint): boolean {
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
    out.push({ ch: " ", width: 1, paint });
  }
  return out;
}

function cellsWidth(cells: Cell[]): number {
  return cells.reduce((sum, c) => sum + c.width, 0);
}

function measurePreferred(node: UiElement | null): number {
  if (node === null) return 0;
  if (typeof node === "string") {
    let maxW = 0;
    for (const line of node.split("\n")) {
      let w = 0;
      for (const ch of line) {
        w += charDisplayWidth(ch === "\u00A0" ? " " : ch);
      }
      if (w > maxW) maxW = w;
    }
    return maxW;
  }
  if (node.type === "row") {
    const kids = node.children.filter((c): c is UiElement => c !== null);
    if (kids.length === 0) return 0;
    const gap = node.props.gap;
    let sum = 0;
    for (let i = 0; i < kids.length; i++) {
      if (i > 0) sum += gap;
      sum += measurePreferred(kids[i]!);
    }
    return sum;
  }
  let sum = 0;
  for (const child of node.children) {
    sum += measurePreferred(child);
  }
  return sum;
}

function layoutNode(
  node: UiElement | null,
  availWidth: number,
  isRoot: boolean,
  paint: Paint,
): Cell[][] {
  if (node === null) return [];

  if (typeof node === "string") {
    if (node.length === 0) return [];
    return node.split("\n").map((line) => {
      const cells: Cell[] = [];
      for (const ch of line) {
        const display = ch === "\u00A0" ? " " : ch;
        cells.push({ ch: display, width: charDisplayWidth(display), paint });
      }
      return cells;
    });
  }

  if (node.type === "bold") {
    return layoutInline(node.children, availWidth, { ...paint, bold: true });
  }
  if (node.type === "italic") {
    return layoutInline(node.children, availWidth, { ...paint, italic: true });
  }
  if (node.type === "underline" || node.type === "link") {
    return layoutInline(node.children, availWidth, { ...paint, underline: true });
  }
  if (node.type === "text") {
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
    return layoutInline(node.children, availWidth, nextPaint);
  }

  // Row node: root receives full viewport width; nested row receives min(avail, preferred).
  const gap = node.props.gap;
  const wrap = node.props.wrap ?? "nowrap";
  const justify = node.props.justify;
  const nextPaint: Paint = { ...paint, bg: node.props.background ?? paint.bg };
  const rawKids = node.children.filter((c): c is UiElement => c !== null);
  if (rawKids.length === 0) return [];

  // Codex 0.173.0 groups adjacent bare strings into one item when justify is explicit.
  const kids: UiElement[] = [];
  if (justify) {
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
  } else {
    kids.push(...rawKids);
  }

  const pref = measurePreferred(node);
  const boxW = isRoot ? availWidth : Math.min(availWidth, pref);

  const groups: UiElement[][] = [];
  if (wrap === "wrap") {
    let cur: UiElement[] = [];
    let curW = 0;
    for (const kid of kids) {
      const kw = measurePreferred(kid);
      if (cur.length > 0 && curW + gap + kw > boxW) {
        groups.push(cur);
        cur = [kid];
        curW = kw;
      } else {
        if (cur.length > 0) curW += gap;
        cur.push(kid);
        curW += kw;
      }
    }
    if (cur.length > 0) groups.push(cur);
  } else {
    groups.push(kids);
  }

  const outRows: Cell[][] = [];
  for (const grp of groups) {
    const rendered = grp.map((k) => layoutNode(k, boxW, false, nextPaint));
    const maxH = Math.max(0, ...rendered.map((r) => r.length));
    if (maxH === 0) continue; // Zero-height group (e.g. gap:65536 divider) renders 0 rows.

    const widths = rendered.map((r) => Math.max(0, ...r.map(cellsWidth)));
    const totalKidsW = widths.reduce((sum, w) => sum + w, 0);
    const totalBaseGap = gap * Math.max(0, grp.length - 1);
    const spare = Math.max(0, boxW - totalKidsW - totalBaseGap);

    let lead = 0;
    const gaps = Array<number>(Math.max(0, grp.length - 1)).fill(gap);
    if (justify === "center") {
      lead = Math.floor(spare / 2);
    } else if (justify === "end") {
      lead = spare;
    } else if (justify === "between" && gaps.length > 0) {
      let prev = 0;
      for (let i = 0; i < gaps.length; i++) {
        const nextCum = Math.round(((i + 1) * spare) / gaps.length);
        gaps[i] = gaps[i]! + (nextCum - prev);
        prev = nextCum;
      }
    }

    for (let y = 0; y < maxH; y++) {
      const line: Cell[] = [];
      if (lead > 0) line.push(...makeSpaces(lead, nextPaint));
      for (let i = 0; i < rendered.length; i++) {
        if (i > 0 && gaps[i - 1]! > 0) {
          line.push(...makeSpaces(gaps[i - 1]!, nextPaint));
        }
        const rowCells = rendered[i]![y] ?? [];
        line.push(...rowCells);
        const padW = widths[i]! - cellsWidth(rowCells);
        if (padW > 0 && i < rendered.length - 1) {
          line.push(...makeSpaces(padW, nextPaint));
        }
      }
      outRows.push(line);
    }
  }
  return outRows;
}

function layoutInline(children: Array<UiElement | null>, availWidth: number, paint: Paint): Cell[][] {
  const kids = children.filter((c): c is UiElement => c !== null);
  if (kids.length === 0) return [];
  const rows: Cell[][] = [[]];
  let anyContent = false;
  for (const child of kids) {
    const sub = layoutNode(child, availWidth, false, paint);
    if (sub.length === 0) continue;
    anyContent = true;
    for (let i = 0; i < sub.length; i++) {
      if (i > 0) rows.push([]);
      rows[rows.length - 1]!.push(...sub[i]!);
    }
  }
  return anyContent ? rows : [];
}

export function renderUiTreeToPlainLines(tree: UiTree, width = 112): string[] {
  if (tree === null) return [];
  const rows = layoutNode(tree, width, true, DEFAULT_PAINT);
  return rows.map((cells) => {
    let out = "";
    let col = 0;
    for (const cell of cells) {
      if (col + cell.width > width) {
        out += "…";
        break;
      }
      out += cell.ch;
      col += cell.width;
    }
    return out;
  });
}

export function renderUiTreeToAnsi(tree: UiTree, width = 112, canvasBg: Color | null = null): string {
  if (tree === null) return "";
  const basePaint: Paint = { ...DEFAULT_PAINT, bg: canvasBg };
  const rows = layoutNode(tree, width, true, basePaint);
  const lines: string[] = [];

  for (const cells of rows) {
    let out = "";
    let active: Paint | null = null;
    let col = 0;

    for (const cell of cells) {
      if (col + cell.width > width) {
        out += "…";
        break;
      }
      if (!active || !samePaint(active, cell.paint)) {
        out += paintToAnsi(cell.paint);
        active = cell.paint;
      }
      out += cell.ch;
      col += cell.width;
    }
    if (canvasBg && col < width) {
      if (!active || !samePaint(active, basePaint)) {
        out += paintToAnsi(basePaint);
        active = basePaint;
      }
      out += " ".repeat(width - col);
    }
    if (active) out += RESET;
    lines.push(out);
  }
  return lines.join("\n");
}
