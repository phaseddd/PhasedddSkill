import {
  cleanText,
  CODEX_LIMITS,
  displayWidth,
  graphemeWidth,
  inspectUiTree,
  normalizeEggLink,
  supportsNativeUiTree,
  type QuotaMetric,
  type RenderContext,
  type UiElement,
  type UiTree,
} from "../protocol/types.js";
import { getGlyphs, pickGaugeGlyph, pickModelIcon } from "./glyphs.js";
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
 * Statusline Renderer (Codex CLI v0.174.0+ / v0.175.0 native UiTree):
 * - Visually aligned to ncdeng/agy-zh-pack (two-line tight left-to-right flow, crisp icons on every
 *   segment, 70%/90% severity thresholds, pie-ring context gauge) + Haleclipse/CCometixLine (Nerd
 *   Font CLI workspace/git telemetry, sleek dual-line Pace quota bars, 4 skins).
 * - Native `col({ gap: 0 })` + child `row({ gap: 0 })` + `{ type: "spacer" }` + native `badge`/`icon`.
 * - ZERO `gap: 65536` hack, ZERO `\u00A0` NBSP hack.
 * - Honors `app.cli_version` gate (falls back to literal string if client < 0.174.0 or unknown).
 */

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

type LineSpec = [left: Metric[], right: Metric[]];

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

function prefixIcon(icon: string, pieces: Piece[]): void {
  if (icon) pieces.push(makePiece(`${icon} `, "Icon"));
}

function normalizeWorktreeName(name: string): string {
  return name.trim().toLowerCase().replace(/[\\/_\s-]+/g, "-").replace(/^-+|-+$/g, "");
}

function isRedundantWorktreeDir(cwd: string | undefined, branch: string | undefined): boolean {
  if (!cwd || !branch) return false;
  const norm = cwd.replace(/[\\/]+$/, "");
  const base = cleanText(norm.split(/[\\/]/).at(-1) || norm);
  if (!base) return false;
  const normBase = normalizeWorktreeName(base);
  const normBranch = normalizeWorktreeName(branch);
  if (!normBase || !normBranch) return false;
  if (normBase === normBranch) return true;
  const leaf = branch.split("/").at(-1);
  return Boolean(leaf && normBase === normalizeWorktreeName(leaf));
}

// ---------------------------------------------------------------------------
// Formatting Helpers (aligned to agy-zh-pack)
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
  if (!Number.isFinite(amount) || amount < 0.00005) return "$0.00";
  if (amount < 0.01) return "<$0.01";
  if (amount < 99.995) return `$${amount.toFixed(2)}`;
  return `$${Math.round(amount).toLocaleString("en-US")}`;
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

function buildSimpleBarPieces(
  pct: number,
  width: number,
  sev: Severity,
  fullChar: string,
  emptyChar: string,
  inset = false,
): Piece[] {
  const active = filledCells(pct, width);
  const pieces: Piece[] = [];
  if (active > 0) {
    pieces.push(
      inset
        ? { role: "Fill", text: fullChar.repeat(active), severity: sev, inset: true }
        : { role: "Fill", text: fullChar.repeat(active), severity: sev },
    );
  }
  if (active < width) {
    pieces.push(
      inset
        ? { role: "Empty", text: emptyChar.repeat(width - active), inset: true }
        : { role: "Empty", text: emptyChar.repeat(width - active) },
    );
  }
  return pieces;
}

function projectModel(ctx: RenderContext, compact: boolean): Metric {
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const joiner = compact ? " " : ` ${glyphs.dot} `;
  const model = ctx.state.thread?.model;
  const name = clipText(cleanText(model?.display_name ?? model?.id) || "Codex", compact ? 22 : 32, ascii);
  const effort = clipText(cleanText(model?.reasoning_level), 10, ascii);
  const rawTier = cleanText(model?.service_tier_display_name || model?.service_tier);
  const tier = rawTier && !/^(auto|default|normal|standard)$/i.test(rawTier) ? clipText(rawTier, 10, ascii) : "";

  const pieces: Piece[] = [];
  prefixIcon(pickModelIcon(model?.id, model?.display_name, glyphs), pieces);
  pieces.push(makePiece(name, "Strong"));
  if (effort) pieces.push(makePiece(joiner, "Sep"), makePiece(effort, "Muted"));
  if (tier) pieces.push(makePiece(` ${tier}`, "Icon"));
  return makeMetric("identity", pieces);
}

function projectContext(ctx: RenderContext, compact: boolean, minimal: boolean): Metric | null {
  const { usedPct, remainingPct, usedTokens } = ctx.context;
  if (!isNonNegNum(usedPct)) return null;

  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const remaining = ctx.config.percentMode === "remaining";
  const displayPct = remaining && isNonNegNum(remainingPct) ? remainingPct : usedPct;
  const sev = severityFromPct(usedPct);
  const pieces: Piece[] = [];

  if (ctx.config.contextWidget === "gauge" && !ascii) {
    const ring = pickGaugeGlyph(displayPct, glyphs);
    if (ring) {
      pieces.push({ role: "Fill", text: ring, severity: sev }, makePiece(" ", "Sep"));
    }
  } else if (ctx.config.contextWidget === "bar" && !minimal) {
    if (ascii) pieces.push(makePiece("ctx ", "Icon"));
    const width = clampCells(ctx.config.barWidth, 8, compact ? 6 : 20);
    pieces.push(
      ...buildSimpleBarPieces(displayPct, width, sev, glyphs.thinFull, glyphs.thinEmpty),
      makePiece(" ", "Sep"),
    );
  } else if (ascii) {
    pieces.push(makePiece("ctx ", "Icon"));
  } else {
    const ring = pickGaugeGlyph(displayPct, glyphs);
    if (ring) pieces.push({ role: "Fill", text: ring, severity: sev }, makePiece(" ", "Sep"));
  }

  const suffix = remaining ? "% left" : "%";
  pieces.push(makePiece(`${Math.round(displayPct)}${suffix}`, "Strong"));
  if (!minimal && isNonNegNum(usedTokens)) {
    const dot = compact ? " " : ` ${glyphs.dot} `;
    pieces.push(makePiece(dot, "Sep"), makePiece(formatCompactTokens(usedTokens), "Muted"));
  }
  return makeMetric("context", pieces, sev);
}

function projectCache(ctx: RenderContext): Metric | null {
  if (!ctx.config.modules.cache) return null;
  if (!isNonNegNum(ctx.cache.hitPct)) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const pieces: Piece[] = [];
  prefixIcon(glyphs.cache, pieces);
  pieces.push(makePiece(`${Math.round(ctx.cache.hitPct)}%`, "Strong"), makePiece(" hit", "Muted"));
  return makeMetric("cache", pieces);
}

function projectSessionCost(ctx: RenderContext): Metric | null {
  if (!ctx.config.modules.cost) return null;
  const { sessionUsd, estimated } = ctx.cost;
  if (!isNonNegNum(sessionUsd)) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const pieces: Piece[] = [];
  // Avoid double '$' in unicode mode where glyphs.cost is "$"
  if (glyphs.cost && glyphs.cost !== "$") {
    pieces.push(makePiece(`${glyphs.cost} `, "Icon"));
  }
  pieces.push(makePiece(`${estimated ? "~" : ""}${formatUsd(sessionUsd)}`, "Strong"));
  return makeMetric("cost", pieces);
}

function projectTodayCost(ctx: RenderContext, compact: boolean): Metric | null {
  if (!ctx.config.modules.todayCost) return null;
  const { todayUsd, todayEstimated } = ctx.cost;
  if (!isNonNegNum(todayUsd) || todayUsd <= 0) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const pieces: Piece[] = [];
  prefixIcon(glyphs.today, pieces);
  const label = compact ? "day" : "today";
  pieces.push(
    makePiece(`${todayEstimated ? "~" : ""}${formatUsd(todayUsd)}`, "Strong"),
    makePiece(` ${label}`, "Muted"),
  );
  return makeMetric("today", pieces);
}

function projectRunState(ctx: RenderContext): Metric | null {
  if (!ctx.config.modules.runState) return null;
  const state = ctx.state.thread?.agent.state;
  if (!state) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const icon = glyphs.runState[state];
  const isWaiting = state === "waiting";
  const isStarting = state === "starting";
  const role: TextRole = isWaiting ? "Warn" : isStarting ? "Muted" : "Good";
  const pieces: Piece[] =
    ctx.config.glyphs === "ascii"
      ? [makePiece(state, role)]
      : [makePiece(`${icon} `, role), makePiece(state, role)];
  return makeMetric("run", pieces);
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

  const label = unsafe ? "UNSAFE" : "AUTO";
  const badge: UiElement = {
    type: "badge",
    props: { color: unsafe ? "danger" : "warning" },
    children: [{ type: "icon", props: { name: "warning" } }, label],
  };
  return makeMetric("system", [{ role: "Node", node: badge }], unsafe ? "crit" : "warn");
}

function projectEggLink(ctx: RenderContext): Metric | null {
  const egg = normalizeEggLink(ctx.config.eggLink);
  if (!egg) return null;
  return makeMetric("custom", [
    { role: "Text", text: egg.label, href: egg.href, title: egg.label },
  ]);
}

function projectDirectory(ctx: RenderContext, compact: boolean): Metric | null {
  if (!ctx.config.modules.dir) return null;
  const cwd = ctx.state.thread?.workspace.cwd;
  if (!cwd) return null;
  const norm = cwd.replace(/[\\/]+$/, "");
  let base = cleanText(norm.split(/[\\/]/).at(-1) || norm);

  // In a linked worktree whose folder name mirrors the git branch (e.g.
  // D:/worktrees/PhasedddSkill/refactor-cometix-v2 on branch refactor/cometix-v2),
  // show the parent repository's project name (`PhasedddSkill`) instead of dropping the project!
  if (
    ctx.config.modules.git &&
    ctx.git?.isRepo &&
    ctx.git.worktree &&
    isRedundantWorktreeDir(cwd, ctx.git.branch)
  ) {
    const repo = cleanText(ctx.git.repoName);
    if (repo && !isRedundantWorktreeDir(repo, ctx.git.branch)) {
      base = repo;
    } else {
      return null;
    }
  }

  if (!base) return null;
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const pieces: Piece[] = [];
  prefixIcon(glyphs.dir, pieces);
  pieces.push(makePiece(clipText(base, compact ? 16 : 24, ascii)));
  return makeMetric("workspace", pieces);
}

function projectGit(ctx: RenderContext, compact: boolean, minimal: boolean): Metric | null {
  if (!ctx.config.modules.git) return null;
  const git = ctx.git;
  if (!git || !git.isRepo || !git.branch) return null;

  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const rawBranch = cleanText(git.branch) || "HEAD";
  const limit = compact ? 16 : 28;
  const prefix = ascii ? ".../" : "…/";
  const leaf = rawBranch.split("/").at(-1)!;
  const branch =
    displayWidth(rawBranch) > limit && leaf !== rawBranch && displayWidth(prefix + leaf) <= limit
      ? prefix + leaf
      : clipText(rawBranch, limit, ascii, true);

  const dirty = git.dirty || git.staged || git.untracked;
  const pieces: Piece[] = [];
  prefixIcon(glyphs.git, pieces);
  pieces.push(makePiece(`${git.detached ? "@" : ""}${branch}${dirty ? glyphs.dirty : ""}`, "Strong"));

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

function projectTiming(ctx: RenderContext): Metric | null {
  if (!ctx.config.modules.timer) return null;
  const state = ctx.state.thread?.agent.state;
  const isActive = state === "working" || state === "thinking";
  const seconds =
    isActive && isNonNegNum(ctx.timing.turnElapsedSec)
      ? ctx.timing.turnElapsedSec
      : ctx.timing.sessionElapsedSec;
  if (!isNonNegNum(seconds)) return null;
  if (seconds === 0 && !isActive) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const pieces: Piece[] = [];
  prefixIcon(glyphs.timer, pieces);
  pieces.push(makePiece(formatDuration(seconds), isActive ? "Strong" : "Text"));
  return makeMetric("timing", pieces);
}

function projectQuota(q: QuotaMetric, ctx: RenderContext, compact: boolean, minimal: boolean): Metric {
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const sev = severityFromPct(q.usedPct);
  const icon = q.label === "5h" ? glyphs.quota5h : glyphs.quota7d;
  const pieces: Piece[] = [];
  if (icon) {
    pieces.push(makePiece(`${icon} `, "Icon"));
  }
  pieces.push(makePiece(q.label, "Muted"));

  const style = ctx.config.quotaBar;
  if (!minimal && style !== "none") {
    const width = clampCells(ctx.config.quotaBarWidth, 6, compact ? 5 : 12);
    const barPct = Math.min(100, Math.max(0, q.usedPct));
    pieces.push(makePiece(" ", "Sep"));
    if (style === "pace" && q.elapsedPct !== null && !q.expired) {
      pieces.push(...buildPacePieces(barPct, q.elapsedPct, width));
    } else if (style === "shapes" && !ascii) {
      pieces.push(...buildSimpleBarPieces(barPct, width, sev, glyphs.shapeFull, glyphs.shapeEmpty));
    } else if (style === "blocks") {
      pieces.push(...buildSimpleBarPieces(barPct, width, sev, glyphs.barFull, glyphs.barEmpty, true));
    } else {
      // "thin" (agy-zh-pack hairline) or pace fallback when elapsedPct is unknown/expired
      pieces.push(...buildSimpleBarPieces(barPct, width, sev, glyphs.thinFull, glyphs.thinEmpty));
    }
  }

  const remaining = ctx.config.percentMode === "remaining";
  const displayPct = remaining ? q.remainingPct : q.usedPct;
  const pctText = `${Math.round(displayPct)}%${remaining ? " left" : ""}`;
  pieces.push(makePiece(` ${pctText}`, "Strong"));

  const sepDot = compact ? " " : ` ${glyphs.dot} `;
  if (!minimal) {
    if (q.expired) {
      pieces.push(makePiece(sepDot, "Sep"), makePiece("stale", "Muted"));
    } else {
      const reset = clipText(cleanText(q.resetText), 14, ascii);
      if (reset) {
        pieces.push(makePiece(sepDot, "Sep"), makePiece(reset, "Muted"));
      }
    }
  }

  if (!q.expired && q.paceDeltaPct !== null && Number.isFinite(q.paceDeltaPct)) {
    const delta = Math.round(q.paceDeltaPct);
    if (delta !== 0) {
      const sign = delta > 0 ? glyphs.paceFast : glyphs.paceSlow;
      // agy-zh-pack: faster pace uses Warn (amber), slower pace uses Good (green); 0% omitted.
      const role: TextRole = delta > 0 ? "Warn" : "Good";
      const sep = minimal ? " " : sepDot;
      pieces.push(makePiece(sep, "Sep"), makePiece(`${sign}${Math.abs(delta)}%`, role));
    }
  }

  return makeMetric("quota", pieces, sev);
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

  if (minimal) {
    const primary = quotas.find((q) => q.label === "5h") ?? quotas[0];
    const minLeft = present([
      projectModel(ctx, compact),
      projectGit(gitCtx, compact, true) ?? projectDirectory(ctx, compact),
      projectContext(ctx, compact, true),
      primary ? projectQuota(primary, ctx, compact, true) : null,
      projectSessionCost(ctx) ?? projectTodayCost(ctx, compact),
    ]);
    const minRight = present([projectPermissions(ctx), projectEggLink(ctx)]);
    return [[minLeft, minRight]];
  }

  // Plan A (balanced ~113 vs ~98 cols):
  // Line 1: developer context & workspace (model | dir | git | context | cache | runState) + rightmost badge/eggLink via spacer
  const line1Left = present([
    projectModel(ctx, compact),
    trimSecondary && ctx.git?.isRepo ? null : projectDirectory(ctx, compact),
    projectGit(gitCtx, compact, false),
    projectContext(ctx, compact, false),
    projectCache(ctx),
    projectRunState(ctx),
  ]);
  const line1Right = present([projectPermissions(ctx), projectEggLink(ctx)]);

  // Line 2: spend, elapsed timing, and 5h/7d quota meters
  const line2Left = present([
    projectSessionCost(ctx),
    projectTodayCost(ctx, compact),
    projectTiming(ctx),
    ...quotas.map((q) => projectQuota(q, ctx, compact, false)),
  ]);

  const lines: LineSpec[] = [[line1Left, line1Right]];
  if (line2Left.length > 0) {
    lines.push([line2Left, []]);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Width Estimation & Native Codex 0.174/0.175 `col` + `row` + `spacer` Assembly
// ---------------------------------------------------------------------------

function preferredWidth(node: UiTree): number {
  if (node === null) return 0;
  if (typeof node === "string") return displayWidth(node);
  if (node.type === "spacer") return 0;
  if (node.type === "icon") return node.props.name === "code" ? 3 : 1;
  if (node.type === "badge") {
    let w = 2; // leading + trailing space
    for (let i = 0; i < node.children.length; i++) {
      if (i > 0) w += 1;
      const c = node.children[i]!;
      w += typeof c === "string" ? displayWidth(c) : c.props.name === "code" ? 3 : 1;
    }
    return w;
  }
  if (node.type === "col" || (node.type === "box" && node.props.direction !== "row") || node.type === "list") {
    let maxW = 0;
    for (const child of node.children) {
      const cw = preferredWidth(child);
      if (cw > maxW) maxW = cw;
    }
    return maxW;
  }
  let total = 0;
  let visible = 0;
  for (const child of node.children) {
    if (child === null) continue;
    total += preferredWidth(child);
    visible += 1;
  }
  if ((node.type === "row" || (node.type === "box" && node.props.direction === "row")) && visible > 1) {
    total += node.props.gap * (visible - 1);
  }
  return total;
}

function buildRow(left: UiTree, right: UiTree): UiElement | null {
  if (!left && !right) return null;
  if (left && right) {
    return {
      type: "row",
      props: { gap: 1, wrap: "nowrap" },
      children: [left, { type: "spacer" }, right],
    };
  }
  if (left) {
    return {
      type: "row",
      props: { gap: 0, wrap: "nowrap" },
      children: [left],
    };
  }
  return {
    type: "row",
    props: { gap: 1, wrap: "nowrap" },
    children: [{ type: "spacer" }, right],
  };
}

function assembleTree(ctx: RenderContext, theme: PaintTheme, forceCompact = false): UiTree {
  const paintLines = (tight: boolean, trimSecondary = false) =>
    projectLines(ctx, tight, trimSecondary).map(
      ([l, r]) => [paintGroup(l, theme, tight, "left"), paintGroup(r, theme, tight, "right")] as const,
    );

  const lineWidth = ([l, r]: readonly [UiTree, UiTree]) =>
    preferredWidth(l) + preferredWidth(r) + (l && r ? 2 : 0);

  const normal = paintLines(forceCompact, false);
  const isFilledSkin = theme.skin === "pill" || theme.skin === "powerline";
  const targetWidth =
    ctx.config.preset === "minimal" ? 104 : isFilledSkin ? 132 : 122;
  let tightCache: ReturnType<typeof paintLines> | undefined;
  let trimmedCache: ReturnType<typeof paintLines> | undefined;
  const rows: UiElement[] = [];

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
    const row = buildRow(chosen[0], chosen[1]);
    if (row) rows.push(row);
  }

  if (rows.length === 0) return null;
  if (rows.length === 1) return rows[0]!;
  return {
    type: "col",
    props: { gap: 0 },
    children: rows,
  };
}

function buildLiteralFallback(ctx: RenderContext): string {
  const ascii = ctx.config.glyphs === "ascii";
  const model = clipText(cleanText(ctx.state.thread?.model.display_name ?? ctx.state.thread?.model.id) || "Codex", 24, ascii);
  const remaining = ctx.config.percentMode === "remaining";
  const pctVal = remaining ? ctx.context.remainingPct : ctx.context.usedPct;
  const pct = isNonNegNum(pctVal)
    ? `${Math.round(pctVal)}%${remaining ? " left" : ""}`
    : "";
  const state = ctx.state.thread?.agent.state ?? "";
  const summary = [model, pct, state].filter(Boolean).join(ascii ? " | " : " · ");
  if (inspectUiTree(summary).nodes <= CODEX_LIMITS.MAX_NODES && inspectUiTree(summary).valid) {
    return summary;
  }
  return "Codex";
}

export function renderStatusline(ctx: RenderContext): UiTree {
  // Codex SKILL.md contract: if client CLI version is absent, unknown, or < 0.174.0, return a literal string.
  if (!supportsNativeUiTree(ctx.state.app?.cli_version)) {
    return buildLiteralFallback(ctx);
  }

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

  // Tier 3 fallback: single-line literal string respecting percentMode
  return buildLiteralFallback(ctx);
}
