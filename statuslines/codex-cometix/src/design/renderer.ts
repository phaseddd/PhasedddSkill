import {
  CODEX_LIMITS,
  inspectUiTree,
  isValidLinkHref,
  type QuotaMetric,
  type RenderContext,
  type UiElement,
  type UiTree,
} from "../protocol/types.js";
import { getGlyphs, pickGaugeGlyph } from "./glyphs.js";
import { getPalette, type Category } from "./palettes.js";
import {
  paintGroup,
  resolveEffectiveSkin,
  severityFromPct,
  type Metric,
  type PaintTheme,
  type Piece,
  type Severity,
  type TextRole,
} from "./painter.js";

/**
 * v2 Statusline Renderer:
 * - Metric projection -> Piece(Role) -> Painter(Palette + Skin) -> Codex 0.173.0 UiTree
 * - True independent flush-right alignment on BOTH lines via root row(justify: "between", wrap: "wrap")
 *   + zero-height forced group divider (gap: 65536, justify: "start", two empty text nodes).
 * - Run-length merged dual-line Pace bars (<= 9 nodes for any cell count).
 * - Automatic 3-tier node/byte budget safeguard.
 */

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const WIDE_RE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}\p{Emoji_Presentation}\ufe0f\u20e3]/u;

// Zero-height forced group divider verified against Codex rust-v0.173.0 ui_tree/render.rs.
const LINE_BREAK: UiElement = {
  type: "row",
  props: { gap: 65536, justify: "start" },
  children: [
    { type: "text", children: [] },
    { type: "text", children: [] },
  ],
};

type LineSpec = [left: Metric[], right: Metric[]];

function graphemeWidth(segment: string): number {
  return WIDE_RE.test(segment) ? 2 : 1;
}

export function displayWidth(text: string): number {
  if (/^[\x20-\x7e]*$/u.test(text)) return text.length;
  let width = 0;
  for (const { segment } of GRAPHEMES.segment(text)) {
    width += graphemeWidth(segment);
  }
  return width;
}

function cleanText(raw?: string | null): string {
  return (raw ?? "").replace(/[\p{Cc}\p{Cs}\s]+/gu, " ").trim();
}

function clipText(text: string, limit: number, ascii: boolean, keepTail = false): string {
  if (displayWidth(text) <= limit) return text;
  const mark = ascii ? "..." : "…";
  const segments = Array.from(GRAPHEMES.segment(text), ({ segment }) => segment);
  if (keepTail) segments.reverse();
  let kept = "";
  let w = mark.length;
  for (const seg of segments) {
    const sw = graphemeWidth(seg);
    if (w + sw > limit) break;
    w += sw;
    kept = keepTail ? seg + kept : kept + seg;
  }
  return keepTail ? mark + kept : kept + mark;
}

function isNonNegNum(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function clampCells(value: number, fallback: number, max: number): number {
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, max) : fallback;
}

function filledCells(pct: number, width: number): number {
  return Math.round((Math.min(100, Math.max(0, pct)) * width) / 100);
}

function makePiece(text: string, role: TextRole = "Text"): Piece {
  return { role, text };
}

function makeMetric(category: Category, pieces: Piece[], severity: Severity = "normal"): Metric {
  return { category, severity, pieces };
}

// ---------------------------------------------------------------------------
// Formatting Helpers
// ---------------------------------------------------------------------------

export function formatCompactTokens(tokens: number): string {
  const abs = Math.abs(tokens);
  const sign = tokens < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    const val = abs / 1_000_000;
    return `${sign}${val >= 10 ? val.toFixed(0) : Number(val.toFixed(1))}M`;
  }
  if (abs >= 1_000) {
    const val = abs / 1_000;
    return `${sign}${val >= 100 ? Math.round(val) : Number(val.toFixed(1))}k`;
  }
  return `${sign}${Math.round(abs)}`;
}

export function formatUsd(amount: number): string {
  if (amount >= 100) return `$${amount.toFixed(0)}`;
  if (amount >= 10) return `$${amount.toFixed(1)}`;
  if (amount >= 0.01) return `$${amount.toFixed(2)}`;
  if (amount > 0) return `$${amount.toFixed(3)}`;
  return "$0.00";
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return remS === 0 ? `${m}m` : `${m}m${String(remS).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h${String(remM).padStart(2, "0")}m`;
}

// ---------------------------------------------------------------------------
// Metric Projections (Pure Functions)
// ---------------------------------------------------------------------------

function buildPacePieces(usedPct: number, elapsedPct: number, width: number): Piece[] {
  const u = filledCells(usedPct, width);
  const e = filledCells(elapsedPct, width);
  const cuts = [0, Math.min(u, e), Math.max(u, e), width];
  const pieces: Piece[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const start = cuts[i]!;
    const length = cuts[i + 1]! - start;
    if (length > 0) {
      pieces.push({ role: "Pace", cells: length, used: start < u, elapsed: start < e });
    }
  }
  return pieces;
}

function projectModel(ctx: RenderContext, compact: boolean): Metric {
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const joiner = compact ? glyphs.dot : ` ${glyphs.dot} `;
  const model = ctx.state.thread?.model;
  const name = clipText(cleanText(model?.display_name ?? model?.id) || "Codex", compact ? 22 : 36, ascii);
  const effort = clipText(cleanText(model?.reasoning_level), 10, ascii);
  const rawTier = cleanText(model?.service_tier_display_name || model?.service_tier);
  const tier = rawTier && !/^(auto|default|normal|standard)$/i.test(rawTier) ? clipText(rawTier, 10, ascii) : "";

  const pieces: Piece[] = [makePiece(name, "Strong")];
  if (effort) pieces.push(makePiece(joiner, "Sep"), makePiece(effort, "Muted"));
  if (tier) pieces.push(makePiece(` ${tier}`, "Icon"));
  return makeMetric("identity", pieces);
}

function projectRunState(ctx: RenderContext): Metric | null {
  if (!ctx.config.modules.runState) return null;
  const state = ctx.state.thread?.agent.state;
  if (!state) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const icon = glyphs.runState[state];
  const textRole: TextRole = state === "ready" ? "Good" : "Text";
  const pieces: Piece[] =
    ctx.config.glyphs === "ascii"
      ? [makePiece(state, textRole)]
      : [makePiece(`${icon} `, "Icon"), makePiece(state, textRole)];
  return makeMetric("system", pieces);
}

function projectPermissions(ctx: RenderContext): Metric | null {
  if (!ctx.config.modules.permissions) return null;
  const thread = ctx.state.thread;
  const approval = thread?.approval;
  const perms = thread?.permissions;
  const unrestrictedFs = perms?.type === "managed" && perms.file_system.type === "unrestricted";
  const unsafe = perms?.type === "disabled" || unrestrictedFs;
  const fullAuto = approval?.policy === "never";
  if (!unsafe && !fullAuto) return null;

  const glyphs = getGlyphs(ctx.config.glyphs);
  const label = unsafe ? "UNSAFE" : "AUTO";
  return makeMetric("system", [makePiece(`${glyphs.warnIcon}${label}`, "Strong")], unsafe ? "crit" : "warn");
}

function projectDirectory(ctx: RenderContext, compact: boolean): Metric | null {
  if (!ctx.config.modules.dir) return null;
  const cwd = ctx.state.thread?.workspace.cwd;
  if (!cwd) return null;
  const norm = cwd.replace(/[\\/]+$/, "");
  const base = cleanText(norm.split(/[\\/]/).at(-1) || norm);
  if (!base) return null;
  const ascii = ctx.config.glyphs === "ascii";
  return makeMetric("workspace", [makePiece(clipText(base, compact ? (ascii ? 12 : 10) : 24, ascii))]);
}

function projectGit(ctx: RenderContext, compact: boolean, minimal: boolean): Metric | null {
  if (!ctx.config.modules.git) return null;
  const git = ctx.git;
  if (!git || !git.isRepo || !git.branch) return null;

  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const rawBranch = cleanText(git.branch) || "HEAD";
  const limit = compact ? 14 : 26;
  const prefix = ascii ? ".../" : "…/";
  const leaf = rawBranch.split("/").at(-1)!;
  const branch =
    displayWidth(rawBranch) > limit && leaf !== rawBranch && displayWidth(prefix + leaf) <= limit
      ? prefix + leaf
      : clipText(rawBranch, limit, ascii, true);

  const dirty = git.dirty || git.staged || git.untracked;
  const pieces: Piece[] = [
    makePiece(`${git.detached ? "@" : ""}${branch}${dirty ? glyphs.dirty : ""}`, "Strong"),
  ];

  if (git.worktree) {
    pieces.push(makePiece(` ${glyphs.worktree}`, "Icon"));
  }

  if (!minimal) {
    if (git.ahead > 0) pieces.push(makePiece(` ${glyphs.ahead}${formatCompactTokens(git.ahead)}`, "Muted"));
    if (git.behind > 0) pieces.push(makePiece(` ${glyphs.behind}${formatCompactTokens(git.behind)}`, "Muted"));
    if (ctx.config.modules.gitLines && (git.added > 0 || git.deleted > 0)) {
      pieces.push(makePiece(" ", "Sep"));
      if (git.added > 0) pieces.push(makePiece(`+${formatCompactTokens(git.added)}`, "Good"));
      if (git.added > 0 && git.deleted > 0) pieces.push(makePiece("/", "Sep"));
      if (git.deleted > 0) pieces.push(makePiece(`-${formatCompactTokens(git.deleted)}`, "Bad"));
    }
  }

  return makeMetric("vcs", pieces);
}

function projectContext(ctx: RenderContext, compact: boolean, minimal: boolean): Metric | null {
  const { usedPct, remainingPct, usedTokens } = ctx.context;
  if (!isNonNegNum(usedPct)) return null;

  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const displayPct =
    ctx.config.percentMode === "remaining" && isNonNegNum(remainingPct) ? remainingPct : usedPct;
  const sev = severityFromPct(usedPct);
  const pieces: Piece[] = [makePiece("ctx ", "Icon")];

  if (ctx.config.contextWidget === "gauge" && !ascii) {
    const ring = pickGaugeGlyph(displayPct, glyphs);
    if (ring) {
      pieces.push({ role: "Fill", text: ring, severity: sev }, makePiece(" ", "Sep"));
    }
  } else if (ctx.config.contextWidget === "bar" && !minimal) {
    const width = clampCells(ctx.config.barWidth, 8, compact ? 6 : 20);
    const active = filledCells(displayPct, width);
    if (active > 0) {
      pieces.push({ role: "Fill", text: glyphs.barFull.repeat(active), severity: sev, inset: true });
    }
    if (active < width) {
      pieces.push({ role: "Empty", text: glyphs.barEmpty.repeat(width - active), inset: true });
    }
    pieces.push(makePiece(" ", "Sep"));
  }

  pieces.push(makePiece(`${Math.round(displayPct)}%`, "Strong"));
  if (!minimal && isNonNegNum(usedTokens)) {
    pieces.push(makePiece(` ${glyphs.dot} `, "Sep"), makePiece(formatCompactTokens(usedTokens), "Muted"));
  }
  return makeMetric("context", pieces, sev);
}

function projectCache(ctx: RenderContext): Metric | null {
  if (!ctx.config.modules.cache) return null;
  if (!isNonNegNum(ctx.cache.hitPct)) return null;
  return makeMetric("cache", [
    makePiece(`${Math.round(ctx.cache.hitPct)}%`, "Strong"),
    makePiece(" hit", "Muted"),
  ]);
}

function projectQuota(q: QuotaMetric, ctx: RenderContext, compact: boolean, minimal: boolean): Metric {
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const pieces: Piece[] = [makePiece(q.label, "Icon")];

  if (!minimal && ctx.config.modules.paceBar && !ascii) {
    const elapsed = isNonNegNum(q.elapsedPct) ? q.elapsedPct : 0;
    const width = clampCells(ctx.config.quotaBarWidth, 6, compact ? 6 : 12);
    pieces.push(makePiece(" ", "Sep"), ...buildPacePieces(q.usedPct, elapsed, width));
  }

  const displayPct = ctx.config.percentMode === "remaining" ? q.remainingPct : q.usedPct;
  pieces.push(makePiece(` ${Math.round(displayPct)}%`, "Strong"));

  const reset = clipText(cleanText(q.resetText), 14, ascii);
  if (!minimal && reset) {
    pieces.push(makePiece(` ${reset}`, "Muted"));
  }

  if (q.paceDeltaPct !== null && Number.isFinite(q.paceDeltaPct)) {
    const delta = Math.round(q.paceDeltaPct);
    const sign = delta > 0 ? glyphs.paceFast : delta < 0 ? glyphs.paceSlow : glyphs.paceEven;
    const role: TextRole = delta > 0 ? "Bad" : delta < 0 ? "Good" : "Muted";
    const sep = minimal ? " " : compact ? " " : ` ${glyphs.dot} `;
    pieces.push(makePiece(sep, "Sep"), makePiece(`${sign}${Math.abs(delta)}%`, role));
  }

  return makeMetric("quota", pieces, severityFromPct(q.usedPct));
}

function projectCost(ctx: RenderContext, compact: boolean, minimal = false): Metric | null {
  const { modules } = ctx.config;
  const { sessionUsd, todayUsd, estimated } = ctx.cost;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const joiner = compact ? glyphs.dot : ` ${glyphs.dot} `;
  const pieces: Piece[] = [];

  if (modules.cost && isNonNegNum(sessionUsd)) {
    pieces.push(makePiece(`${estimated ? "~" : ""}${formatUsd(sessionUsd)}`, "Strong"));
  }
  const showToday = modules.todayCost && isNonNegNum(todayUsd) && todayUsd > 0 && (!minimal || pieces.length === 0);
  if (showToday) {
    if (pieces.length > 0) pieces.push(makePiece(joiner, "Sep"));
    pieces.push(makePiece(`${formatUsd(todayUsd)} day`, pieces.length > 0 ? "Muted" : "Strong"));
  }
  return pieces.length > 0 ? makeMetric("cost", pieces) : null;
}

function projectTiming(ctx: RenderContext): Metric | null {
  if (!ctx.config.modules.timer) return null;
  const state = ctx.state.thread?.agent.state;
  const isActive = state === "working" || state === "thinking";
  const seconds = isActive && isNonNegNum(ctx.timing.turnElapsedSec)
    ? ctx.timing.turnElapsedSec
    : ctx.timing.sessionElapsedSec;
  if (!isNonNegNum(seconds)) return null;
  if (seconds === 0 && !isActive) return null;
  return makeMetric("timing", [makePiece(formatDuration(seconds), isActive ? "Strong" : "Text")]);
}

function projectEggLink(ctx: RenderContext): Metric | null {
  const egg = ctx.config.eggLink;
  if (!egg) return null;
  const label = cleanText(egg.label);
  const cols = displayWidth(label);
  // Reserved 2-5 CJK chars slot (1..10 display columns allowed, silently skip invalid href)
  if (!label || cols < 1 || cols > 10) return null;
  if (!isValidLinkHref(egg.href)) return null;
  return makeMetric("custom", [{ role: "Text", text: label, href: egg.href }]);
}

function present(items: Array<Metric | null>): Metric[] {
  return items.filter((m): m is Metric => m !== null);
}

function projectLines(ctx: RenderContext, compact: boolean, trimSecondary = false): LineSpec[] {
  const minimal = ctx.config.preset === "minimal";
  const quotas = ctx.config.modules.quotas ? ctx.quotas : [];

  const gitCtx = trimSecondary
    ? { ...ctx, config: { ...ctx.config, modules: { ...ctx.config.modules, gitLines: false } } }
    : ctx;

  const line1Left = present([
    projectModel(ctx, compact),
    minimal ? null : projectRunState(ctx),
    minimal ? null : projectPermissions(ctx),
    trimSecondary && ctx.git?.isRepo ? null : projectDirectory(ctx, compact),
    projectGit(gitCtx, compact, minimal),
  ]);

  const context = projectContext(ctx, compact, minimal);

  if (minimal) {
    const primary = quotas.find((q) => q.label === "5h") ?? quotas[0];
    const minLeft = present([...line1Left, context]);
    const minRight = present([
      primary ? projectQuota(primary, ctx, compact, true) : null,
      projectCost(ctx, compact, true),
      projectEggLink(ctx),
    ]);
    return [[minLeft, minRight]];
  }

  const line1Right = present([projectCost(ctx, compact, false), projectTiming(ctx), projectEggLink(ctx)]);
  const line2Left = present([context, projectCache(ctx)]);
  const line2Right = quotas.map((q) => projectQuota(q, ctx, compact, false));

  const lines: LineSpec[] = [[line1Left, line1Right]];
  if (line2Left.length > 0 || line2Right.length > 0) {
    lines.push([line2Left, line2Right]);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Width Estimation & Root Dual-Line Flush-Right Assembly
// ---------------------------------------------------------------------------

function preferredWidth(node: UiTree): number {
  if (node === null) return 0;
  if (typeof node === "string") return displayWidth(node);
  let total = 0;
  let visible = 0;
  for (const child of node.children) {
    if (child === null) continue;
    total += preferredWidth(child);
    visible += 1;
  }
  if (node.type === "row" && visible > 1) {
    total += node.props.gap * (visible - 1);
  }
  return total;
}

function assembleTree(ctx: RenderContext, theme: PaintTheme, forceCompact = false): UiTree {
  const paintLines = (tight: boolean, trimSecondary = false) =>
    projectLines(ctx, tight, trimSecondary).map(
      ([l, r]) => [paintGroup(l, theme, tight, "left"), paintGroup(r, theme, tight, "right")] as const,
    );

  const lineWidth = ([l, r]: readonly [UiTree, UiTree]) =>
    preferredWidth(l) + preferredWidth(r) + (l && r ? 1 : 0);

  const normal = paintLines(forceCompact, false);
  const targetWidth = ctx.config.preset === "minimal" ? 98 : 116;
  let tightCache: ReturnType<typeof paintLines> | undefined;
  let trimmedCache: ReturnType<typeof paintLines> | undefined;
  const rootChildren: UiElement[] = [];

  for (let i = 0; i < normal.length; i++) {
    let chosen = normal[i]!;
    if (!forceCompact && lineWidth(chosen) > targetWidth) {
      tightCache ??= paintLines(true, false);
      chosen = tightCache[i] ?? chosen;
    }
    if (lineWidth(chosen) > targetWidth) {
      trimmedCache ??= paintLines(true, true);
      chosen = trimmedCache[i] ?? chosen;
    }
    const [left, right] = chosen;
    if (!left && !right) continue;

    if (rootChildren.length > 0) {
      rootChildren.push(LINE_BREAK);
    }
    if (left && right) {
      rootChildren.push(left, right);
    } else if (left) {
      rootChildren.push(left);
    } else if (right) {
      // Push single right-only line to the trailing edge using an empty left anchor.
      rootChildren.push({ type: "text", children: [] }, right);
    }
  }

  if (rootChildren.length === 0) return null;
  return {
    type: "row",
    props: { gap: 1, wrap: "wrap", justify: "between" },
    children: rootChildren,
  };
}

export function renderStatusline(ctx: RenderContext): UiTree {
  const { glyphs, palette, skin } = ctx.config;
  const theme: PaintTheme = {
    palette: getPalette(palette),
    skin: resolveEffectiveSkin(skin, glyphs),
    glyphs,
  };

  const fullTree = assembleTree(ctx, theme, false);
  if (inspectUiTree(fullTree).valid) return fullTree;

  // Tier 2 fallback: plain skin + compact density
  const compactTree = assembleTree(ctx, { ...theme, skin: "plain" }, true);
  if (inspectUiTree(compactTree).valid) return compactTree;

  // Tier 3 fallback: single-line summary text
  const ascii = glyphs === "ascii";
  const model = clipText(cleanText(ctx.state.thread?.model.display_name) || "Codex", 24, ascii);
  const pct = isNonNegNum(ctx.context.usedPct) ? `ctx ${Math.round(ctx.context.usedPct)}%` : "";
  const state = ctx.state.thread?.agent.state ?? "";
  const summary = [model, pct, state].filter(Boolean).join(ascii ? " | " : " · ");
  if (inspectUiTree(summary).nodes <= CODEX_LIMITS.MAX_NODES && inspectUiTree(summary).valid) {
    return summary;
  }
  return "Codex";
}
