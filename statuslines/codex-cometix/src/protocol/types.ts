/**
 * Exact Codex CLI v0.174.0 / v0.175.0 custom statusline wire contract (pure MCP 2026-07-28)
 * plus shared internal interfaces and validators across protocol, collectors, config, design, and CLI.
 */

// ---------------------------------------------------------------------------
// Codex Wire Types (1:1 mirror of create-statusline/references/statusline.d.ts @ rust-v0.175.0)
// ---------------------------------------------------------------------------

export type HexRgb = `#${string}`;

export type ThemeColor = "primary" | "surface" | "accent";

export type AnsiColor =
  | "black"
  | "red"
  | "green"
  | "yellow"
  | "blue"
  | "magenta"
  | "cyan"
  | "white";

export type StatusColor =
  | "status-model"
  | "status-path"
  | "status-branch"
  | "status-state"
  | "status-usage"
  | "status-limit"
  | "status-metadata"
  | "status-mode"
  | "status-thread"
  | "status-progress";

export type Color = ThemeColor | AnsiColor | StatusColor | HexRgb;

export type TextWeight = "normal" | "bold";
export type RowWrap = "nowrap" | "wrap";
export type RowJustify = "start" | "center" | "end" | "between";
export type ListMarker = "bullet" | "number" | "none";
export type BadgeColor = "secondary" | "info" | "success" | "warning" | "danger";

export type IconName =
  | "check"
  | "x"
  | "error"
  | "warning"
  | "info"
  | "clock"
  | "circle"
  | "empty-circle"
  | "circle-dashed"
  | "arrow-up"
  | "arrow-down"
  | "arrow-left"
  | "arrow-right"
  | "timer"
  | "branch"
  | "code";

export interface TextProps {
  color?: Color | null;
  weight?: TextWeight | null;
  italic?: boolean | null;
  underline?: boolean | null;
  preserveWhitespace?: boolean;
  maxLines?: number;
}

export interface LinkProps {
  href: string;
  title?: string | null;
}

export interface RowProps {
  gap: number;
  background?: Color | null;
  wrap?: RowWrap;
  justify?: RowJustify;
}

export interface ColProps {
  gap: number;
}

export type BoxColumnProps = ColProps & {
  background?: never;
  wrap?: never;
  justify?: never;
};

export type BoxProps =
  | ({ direction: "row" } & RowProps)
  | ({ direction?: "col" } & BoxColumnProps);

export interface ListProps {
  marker?: ListMarker;
}

export interface IconProps {
  name: IconName;
  inline?: boolean;
}

export interface IconElement {
  type: "icon";
  props: IconProps;
  children?: [];
}

export type BadgeChildren =
  | [string]
  | [IconElement]
  | [IconElement, string]
  | [string, IconElement];

export interface BadgeProps {
  color?: BadgeColor;
}

export interface BadgeElement {
  type: "badge";
  props?: BadgeProps;
  children: BadgeChildren;
}

export interface SpacerElement {
  type: "spacer";
  children?: [];
}

export type UiElement =
  | { type: "text"; props?: TextProps; children: Array<UiElement | null> }
  | { type: "link"; props: LinkProps; children: Array<UiElement | null> }
  | { type: "row"; props: RowProps; children: Array<UiElement | null> }
  | { type: "col"; props: ColProps; children: Array<UiElement | null> }
  | { type: "box"; props: BoxProps; children: Array<UiElement | null> }
  | { type: "list"; props?: ListProps; children: Array<UiElement> }
  | { type: "list-item"; children: Array<UiElement | null> }
  | SpacerElement
  | IconElement
  | BadgeElement
  | { type: "bold"; children: Array<UiElement | null> }
  | { type: "italic"; children: Array<UiElement | null> }
  | { type: "underline"; children: Array<UiElement | null> }
  | { type: "code"; children: Array<UiElement | null> }
  | string;

export type UiTree = UiElement | null;

export type RunState = "starting" | "ready" | "working" | "waiting" | "thinking";

export type ApprovalPolicy = "untrusted" | "on-request" | "granular" | "never";
export type ApprovalReviewer = "user" | "auto-review";

export interface Approval {
  policy: ApprovalPolicy;
  reviewer: ApprovalReviewer;
}

export type FileSystemAccess = { type: "restricted" } | { type: "unrestricted" };

export type Permissions =
  | {
      display_name: string;
      profile_id?: string;
      type: "managed";
      file_system: FileSystemAccess;
      network: "restricted" | "enabled";
    }
  | {
      display_name: string;
      profile_id?: string;
      type: "disabled";
    }
  | {
      display_name: string;
      profile_id?: string;
      type: "external";
      network: "restricted" | "enabled";
    };

export interface RateLimitWindow {
  /** Percentage of allowance consumed during the window. Can exceed 100. */
  used_percent: number;
  window_minutes: number | null;
  resets_at: number | null;
}

export interface RateLimitSnapshot {
  limit_id: string;
  limit_name: string | null;
  primary_limit: RateLimitWindow | null;
  secondary_limit: RateLimitWindow | null;
}

export interface Account {
  rate_limits: RateLimitSnapshot[];
  workspace?: { headline: string };
}

export interface ModelInfo {
  access_program?: "standard" | "daybreak_blue" | "daybreak_red";
  display_name: string;
  id?: string;
  provider: string;
  reasoning_level?: string;
  service_tier?: string;
  service_tier_display_name?: string;
}

export interface ContextUsage {
  context_window_size?: number;
  used_tokens?: number;
  used_percentage?: number;
}

export interface TokenUsage {
  total_input_tokens: number;
  cache_read_input_tokens: number;
  cache_write_input_tokens: number;
  other_input_tokens: number;
  output_tokens: number;
}

export interface CostUsage {
  total_cost_usd?: number;
  total_credits?: number;
}

export interface UsageInfo {
  context: ContextUsage;
  total?: TokenUsage;
  cost?: CostUsage;
}

export interface ThreadState {
  id: string;
  name: string | null;
  agent: { state: RunState };
  model: ModelInfo;
  workspace: { cwd: string };
  usage: UsageInfo;
  approval?: Approval;
  permissions?: Permissions;
}

export interface StatuslineState {
  account?: Account;
  app?: { cli_version: string; display_mode: "standard" | "raw" };
  config?: { statusline_items: string[]; profile?: string };
  thread?: ThreadState;
}

// ---------------------------------------------------------------------------
// Codex Protocol Constants & Shared Text / Version / Tree Validators
// ---------------------------------------------------------------------------

export const CODEX_LIMITS = {
  MAX_JSON_BYTES: 64 * 1024,
  MAX_TEXT_BYTES: 16 * 1024,
  MAX_NODES: 256,
  MAX_DEPTH: 16,
  MAX_LINK_HREF_BYTES: 8 * 1024,
} as const;

export const ENTRYPOINTS = {
  SERVER_NAME: "codex-cometix",
  TOOL_NAME: "statusline",
  TOOL_TITLE: "Cometix · Statusline",
  RESOURCE_URI: "ui://codex-cometix/statusline",
} as const;

/** Strictly MCP 2026-07-28 (no legacy 2025-06-18 compatibility). */
export const MCP_PROTOCOL_VERSION = "2026-07-28" as const;

export const CODEX_MIN_NATIVE_UITREE_VERSION = "0.174.0" as const;

const NAMED_COLORS: ReadonlySet<string> = new Set([
  "primary",
  "surface",
  "accent",
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "status-model",
  "status-path",
  "status-branch",
  "status-state",
  "status-usage",
  "status-limit",
  "status-metadata",
  "status-mode",
  "status-thread",
  "status-progress",
]);

const VALID_WEIGHT: ReadonlySet<string> = new Set(["normal", "bold"]);
const VALID_WRAP: ReadonlySet<string> = new Set(["nowrap", "wrap"]);
const VALID_JUSTIFY: ReadonlySet<string> = new Set(["start", "center", "end", "between"]);
const VALID_MARKER: ReadonlySet<string> = new Set(["bullet", "number", "none"]);
const VALID_BADGE_COLOR: ReadonlySet<string> = new Set([
  "secondary",
  "info",
  "success",
  "warning",
  "danger",
]);
export const VALID_ICON_NAMES: ReadonlySet<string> = new Set([
  "check",
  "x",
  "error",
  "warning",
  "info",
  "clock",
  "circle",
  "empty-circle",
  "circle-dashed",
  "arrow-up",
  "arrow-down",
  "arrow-left",
  "arrow-right",
  "timer",
  "branch",
  "code",
]);

const HEX_RGB_RE = /^#[0-9a-fA-F]{6}$/;
const LONE_SURROGATE_RE = /\p{Cs}/u;

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const WIDE_RE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}\p{Emoji_Presentation}\ufe0f\u20e3]/u;

export function graphemeWidth(segment: string): number {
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

export function cleanText(raw?: unknown): string {
  return typeof raw === "string" ? raw.replace(/[\p{Cc}\p{Cs}\s]+/gu, " ").trim() : "";
}

export function isValidColor(value: unknown): value is Color {
  return typeof value === "string" && (NAMED_COLORS.has(value) || HEX_RGB_RE.test(value));
}

export function isValidLinkHref(href: unknown): href is string {
  if (typeof href !== "string" || !href) return false;
  if (Buffer.byteLength(href, "utf8") > CODEX_LIMITS.MAX_LINK_HREF_BYTES) return false;
  if (/[\p{Cc}\p{Cs}]/u.test(href)) return false;
  try {
    const parsed = new URL(href);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Single source of truth for eggLink validation across schema, renderer, and CLI preview.
 * Reserved slot: 2-5 CJK chars (2..10 terminal display columns) + valid absolute http(s) URL.
 */
export function normalizeEggLink(raw: unknown): EggLinkConfig | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const label = cleanText(obj.label);
  const cols = displayWidth(label);
  if (!label || cols < 2 || cols > 10) return null;
  if (!isValidLinkHref(obj.href)) return null;
  return { label, href: obj.href };
}

/**
 * Checks whether Codex CLI version supports 0.174.0+ native UiTree (`col`, `spacer`, `icon`, `badge`, `preserveWhitespace`).
 */
export function supportsNativeUiTree(cliVersion?: string | null): boolean {
  if (typeof cliVersion !== "string") return false;
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(cliVersion.trim());
  if (!match) return false;
  const major = Number.parseInt(match[1]!, 10);
  const minor = Number.parseInt(match[2]!, 10);
  const patch = Number.parseInt(match[3]!, 10);
  if (major !== 0) return major > 0;
  if (minor !== 174) return minor > 174;
  return patch >= 0;
}

export interface TreeStats {
  nodes: number;
  maxDepth: number;
  textBytes: number;
  jsonBytes: number;
  valid: boolean;
  reason?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function checkAllowedKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  label: string,
): string | null {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) return `Unexpected property "${key}" on ${label}`;
  }
  return null;
}

const NODE_KEYS_PROPS_CHILDREN = new Set(["type", "props", "children"]);
const NODE_KEYS_CHILDREN_ONLY = new Set(["type", "children"]);
const TEXT_PROP_KEYS = new Set([
  "color",
  "weight",
  "italic",
  "underline",
  "preserveWhitespace",
  "maxLines",
]);
const LINK_PROP_KEYS = new Set(["href", "title"]);
const ROW_PROP_KEYS = new Set(["gap", "background", "wrap", "justify"]);
const COL_PROP_KEYS = new Set(["gap"]);
const BOX_ROW_PROP_KEYS = new Set(["direction", "gap", "background", "wrap", "justify"]);
const BOX_COL_PROP_KEYS = new Set(["direction", "gap"]);
const LIST_PROP_KEYS = new Set(["marker"]);
const ICON_PROP_KEYS = new Set(["name", "inline"]);
const BADGE_PROP_KEYS = new Set(["color"]);

function validateGap(gap: unknown, label: string): string | null {
  if (typeof gap !== "number" || !Number.isSafeInteger(gap) || gap < 0) {
    return `Invalid ${label}.gap: ${String(gap)}`;
  }
  return null;
}

function validateRowProps(props: Record<string, unknown>, allowed: ReadonlySet<string>, label: string): string | null {
  const extra = checkAllowedKeys(props, allowed, label);
  if (extra) return extra;
  const gapErr = validateGap(props.gap, label);
  if (gapErr) return gapErr;
  if (props.background !== undefined && props.background !== null && !isValidColor(props.background)) {
    return `Invalid ${label}.background: ${String(props.background)}`;
  }
  if (props.wrap !== undefined && (typeof props.wrap !== "string" || !VALID_WRAP.has(props.wrap))) {
    return `Invalid ${label}.wrap: ${String(props.wrap)}`;
  }
  if (props.justify !== undefined && (typeof props.justify !== "string" || !VALID_JUSTIFY.has(props.justify))) {
    return `Invalid ${label}.justify: ${String(props.justify)}`;
  }
  return null;
}

function validateIconNode(node: Record<string, unknown>): string | null {
  const extra = checkAllowedKeys(node, NODE_KEYS_PROPS_CHILDREN, "icon");
  if (extra) return extra;
  if (node.children !== undefined && (!Array.isArray(node.children) || node.children.length !== 0)) {
    return "icon.children must be omitted or empty []";
  }
  if (!isPlainObject(node.props)) return "icon requires props object";
  const propErr = checkAllowedKeys(node.props, ICON_PROP_KEYS, "icon.props");
  if (propErr) return propErr;
  if (typeof node.props.name !== "string" || !VALID_ICON_NAMES.has(node.props.name)) {
    return `Invalid icon name: ${String(node.props.name)}`;
  }
  if (node.props.inline !== undefined && typeof node.props.inline !== "boolean") {
    return "icon.props.inline must be boolean";
  }
  return null;
}

/**
 * Strict runtime validator matching Codex rust-v0.175.0 `ui_tree/decode.rs`.
 */
export function inspectUiTree(tree: unknown): TreeStats {
  let json: string;
  try {
    json = JSON.stringify(tree);
  } catch {
    return { nodes: 0, maxDepth: 0, textBytes: 0, jsonBytes: 0, valid: false, reason: "Unserializable UI tree" };
  }
  if (typeof json !== "string") {
    return { nodes: 0, maxDepth: 0, textBytes: 0, jsonBytes: 0, valid: false, reason: "Undefined UI tree" };
  }
  const jsonBytes = Buffer.byteLength(json, "utf8");
  if (jsonBytes > CODEX_LIMITS.MAX_JSON_BYTES) {
    return { nodes: 0, maxDepth: 0, textBytes: 0, jsonBytes, valid: false, reason: `JSON ${jsonBytes}B > 64KiB` };
  }
  if (tree === null) {
    return { nodes: 0, maxDepth: 0, textBytes: 0, jsonBytes, valid: true };
  }

  let nodes = 0;
  let maxDepth = 0;
  let textBytes = 0;

  const fail = (reason: string): TreeStats => ({
    nodes,
    maxDepth,
    textBytes,
    jsonBytes,
    valid: false,
    reason,
  });

  const stack: Array<{ node: unknown; depth: number }> = [{ node: tree, depth: 0 }];

  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    if (depth > maxDepth) maxDepth = depth;
    if (depth > CODEX_LIMITS.MAX_DEPTH) {
      return fail(`Depth ${depth} > ${CODEX_LIMITS.MAX_DEPTH}`);
    }

    if (typeof node === "string") {
      nodes += 1;
      if (nodes > CODEX_LIMITS.MAX_NODES) return fail(`Nodes ${nodes} > ${CODEX_LIMITS.MAX_NODES}`);
      if (LONE_SURROGATE_RE.test(node)) return fail("Invalid lone surrogate in text leaf");
      textBytes += Buffer.byteLength(node, "utf8");
      if (textBytes > CODEX_LIMITS.MAX_TEXT_BYTES) {
        return fail(`Text ${textBytes}B > ${CODEX_LIMITS.MAX_TEXT_BYTES}B`);
      }
      continue;
    }

    if (!isPlainObject(node) || typeof node.type !== "string") {
      return fail("UI node must be a string or typed object");
    }

    nodes += 1;
    if (nodes > CODEX_LIMITS.MAX_NODES) return fail(`Nodes ${nodes} > ${CODEX_LIMITS.MAX_NODES}`);

    const pushNullableChildren = (raw: unknown, label: string): string | null => {
      if (!Array.isArray(raw)) return `${label}.children must be an array`;
      for (let i = raw.length - 1; i >= 0; i--) {
        const child = raw[i];
        if (child !== null) {
          stack.push({ node: child, depth: depth + 1 });
        }
      }
      return null;
    };

    switch (node.type) {
      case "spacer": {
        const extra = checkAllowedKeys(node, NODE_KEYS_CHILDREN_ONLY, "spacer");
        if (extra) return fail(extra);
        if (node.children !== undefined && (!Array.isArray(node.children) || node.children.length !== 0)) {
          return fail("spacer.children must be omitted or empty []");
        }
        break;
      }
      case "icon": {
        const err = validateIconNode(node);
        if (err) return fail(err);
        break;
      }
      case "badge": {
        const extra = checkAllowedKeys(node, NODE_KEYS_PROPS_CHILDREN, "badge");
        if (extra) return fail(extra);
        if (node.props !== undefined) {
          if (!isPlainObject(node.props)) return fail("badge.props must be an object");
          const pErr = checkAllowedKeys(node.props, BADGE_PROP_KEYS, "badge.props");
          if (pErr) return fail(pErr);
          if (
            node.props.color !== undefined &&
            (typeof node.props.color !== "string" || !VALID_BADGE_COLOR.has(node.props.color))
          ) {
            return fail(`Invalid badge.props.color: ${String(node.props.color)}`);
          }
        }
        if (!Array.isArray(node.children) || node.children.length < 1 || node.children.length > 2) {
          return fail("badge.children must have 1 or 2 items");
        }
        const childDepth = depth + 1;
        if (childDepth > maxDepth) maxDepth = childDepth;
        if (childDepth > CODEX_LIMITS.MAX_DEPTH) return fail(`Depth ${childDepth} > ${CODEX_LIMITS.MAX_DEPTH}`);
        let sawText = false;
        let sawIcon = false;
        for (const item of node.children) {
          nodes += 1;
          if (nodes > CODEX_LIMITS.MAX_NODES) return fail(`Nodes ${nodes} > ${CODEX_LIMITS.MAX_NODES}`);
          if (typeof item === "string") {
            if (sawText) return fail("badge.children may contain at most one string");
            if (LONE_SURROGATE_RE.test(item)) return fail("Invalid lone surrogate in badge label");
            sawText = true;
            textBytes += Buffer.byteLength(item, "utf8");
            if (textBytes > CODEX_LIMITS.MAX_TEXT_BYTES) {
              return fail(`Text ${textBytes}B > ${CODEX_LIMITS.MAX_TEXT_BYTES}B`);
            }
          } else if (isPlainObject(item) && item.type === "icon") {
            if (sawIcon) return fail("badge.children may contain at most one icon");
            const iErr = validateIconNode(item);
            if (iErr) return fail(iErr);
            sawIcon = true;
          } else {
            return fail("badge.children items must be a string or an icon element");
          }
        }
        break;
      }
      case "text": {
        const extra = checkAllowedKeys(node, NODE_KEYS_PROPS_CHILDREN, "text");
        if (extra) return fail(extra);
        if (node.props !== undefined) {
          if (!isPlainObject(node.props)) return fail("text.props must be an object");
          const pErr = checkAllowedKeys(node.props, TEXT_PROP_KEYS, "text.props");
          if (pErr) return fail(pErr);
          if (node.props.color !== undefined && node.props.color !== null && !isValidColor(node.props.color)) {
            return fail(`Invalid text.props.color: ${String(node.props.color)}`);
          }
          if (
            node.props.weight !== undefined &&
            node.props.weight !== null &&
            (typeof node.props.weight !== "string" || !VALID_WEIGHT.has(node.props.weight))
          ) {
            return fail(`Invalid text.props.weight: ${String(node.props.weight)}`);
          }
          if (node.props.italic !== undefined && node.props.italic !== null && typeof node.props.italic !== "boolean") {
            return fail("text.props.italic must be boolean or null");
          }
          if (
            node.props.underline !== undefined &&
            node.props.underline !== null &&
            typeof node.props.underline !== "boolean"
          ) {
            return fail("text.props.underline must be boolean or null");
          }
          if (node.props.preserveWhitespace !== undefined && typeof node.props.preserveWhitespace !== "boolean") {
            return fail("text.props.preserveWhitespace must be boolean");
          }
          if (
            node.props.maxLines !== undefined &&
            (typeof node.props.maxLines !== "number" ||
              !Number.isSafeInteger(node.props.maxLines) ||
              node.props.maxLines < 1)
          ) {
            return fail(`Invalid text.props.maxLines: ${String(node.props.maxLines)}`);
          }
        }
        const cErr = pushNullableChildren(node.children, "text");
        if (cErr) return fail(cErr);
        break;
      }
      case "link": {
        const extra = checkAllowedKeys(node, NODE_KEYS_PROPS_CHILDREN, "link");
        if (extra) return fail(extra);
        if (!isPlainObject(node.props)) return fail("link requires props object");
        const pErr = checkAllowedKeys(node.props, LINK_PROP_KEYS, "link.props");
        if (pErr) return fail(pErr);
        if (!isValidLinkHref(node.props.href)) return fail(`Invalid link href: ${String(node.props.href)}`);
        if (node.props.title !== undefined && node.props.title !== null) {
          if (typeof node.props.title !== "string" || LONE_SURROGATE_RE.test(node.props.title)) {
            return fail("Invalid link.props.title");
          }
        }
        const cErr = pushNullableChildren(node.children, "link");
        if (cErr) return fail(cErr);
        break;
      }
      case "row": {
        const extra = checkAllowedKeys(node, NODE_KEYS_PROPS_CHILDREN, "row");
        if (extra) return fail(extra);
        if (!isPlainObject(node.props)) return fail("row requires props object");
        const pErr = validateRowProps(node.props, ROW_PROP_KEYS, "row.props");
        if (pErr) return fail(pErr);
        const cErr = pushNullableChildren(node.children, "row");
        if (cErr) return fail(cErr);
        break;
      }
      case "col": {
        const extra = checkAllowedKeys(node, NODE_KEYS_PROPS_CHILDREN, "col");
        if (extra) return fail(extra);
        if (!isPlainObject(node.props)) return fail("col requires props object");
        const pErr = checkAllowedKeys(node.props, COL_PROP_KEYS, "col.props");
        if (pErr) return fail(pErr);
        const gapErr = validateGap(node.props.gap, "col.props");
        if (gapErr) return fail(gapErr);
        const cErr = pushNullableChildren(node.children, "col");
        if (cErr) return fail(cErr);
        break;
      }
      case "box": {
        const extra = checkAllowedKeys(node, NODE_KEYS_PROPS_CHILDREN, "box");
        if (extra) return fail(extra);
        if (!isPlainObject(node.props)) return fail("box requires props object");
        const dir = node.props.direction;
        if (dir === "row") {
          const pErr = validateRowProps(node.props, BOX_ROW_PROP_KEYS, "box.props");
          if (pErr) return fail(pErr);
        } else if (dir === undefined || dir === "col") {
          const pErr = checkAllowedKeys(node.props, BOX_COL_PROP_KEYS, "box.props");
          if (pErr) return fail(pErr);
          const gapErr = validateGap(node.props.gap, "box.props");
          if (gapErr) return fail(gapErr);
        } else {
          return fail(`Invalid box.props.direction: ${String(dir)}`);
        }
        const cErr = pushNullableChildren(node.children, "box");
        if (cErr) return fail(cErr);
        break;
      }
      case "list": {
        const extra = checkAllowedKeys(node, NODE_KEYS_PROPS_CHILDREN, "list");
        if (extra) return fail(extra);
        if (node.props !== undefined) {
          if (!isPlainObject(node.props)) return fail("list.props must be an object");
          const pErr = checkAllowedKeys(node.props, LIST_PROP_KEYS, "list.props");
          if (pErr) return fail(pErr);
          if (
            node.props.marker !== undefined &&
            (typeof node.props.marker !== "string" || !VALID_MARKER.has(node.props.marker))
          ) {
            return fail(`Invalid list.props.marker: ${String(node.props.marker)}`);
          }
        }
        if (!Array.isArray(node.children)) return fail("list.children must be an array");
        for (let i = node.children.length - 1; i >= 0; i--) {
          if (node.children[i] === null) return fail("list.children cannot contain null");
          stack.push({ node: node.children[i], depth: depth + 1 });
        }
        break;
      }
      case "list-item":
      case "bold":
      case "italic":
      case "underline":
      case "code": {
        const extra = checkAllowedKeys(node, NODE_KEYS_CHILDREN_ONLY, node.type);
        if (extra) return fail(extra);
        const cErr = pushNullableChildren(node.children, node.type);
        if (cErr) return fail(cErr);
        break;
      }
      default:
        return fail(`Unknown UiElement type: ${node.type}`);
    }
  }

  return { nodes, maxDepth, textBytes, jsonBytes, valid: true };
}

// ---------------------------------------------------------------------------
// Shared Configuration & Collector Contracts (v2.1 — Codex 0.175.0 + agy-zh-pack / CCometixLine)
// ---------------------------------------------------------------------------

export type PresetId = "default" | "minimal";

export type SkinId = "plain" | "pill" | "powerline" | "bracket";

export type PaletteId =
  | "cometix"
  | "cometix-light"
  | "catppuccin-mocha"
  | "catppuccin-latte"
  | "tokyo-night"
  | "tokyo-night-day"
  | "rose-pine"
  | "rose-pine-dawn"
  | "gruvbox-dark"
  | "gruvbox-light"
  | "nord"
  | "nord-light"
  | "dracula"
  | "dracula-light"
  | "mono-dark"
  | "mono-light"
  | "terminal";

export type GlyphMode = "nerd" | "unicode" | "ascii";
export type PercentMode = "used" | "remaining";
export type ContextWidget = "gauge" | "bar" | "text";
export type QuotaBarStyle = "pace" | "thin" | "shapes" | "blocks" | "none";

export interface EggLinkConfig {
  label: string;
  href: string;
}

export interface ModelPriceRate {
  inputPerMillion: number;
  cachedInputPerMillion: number;
  /** Optional 5m cache-write rate ($/1M tokens, matching agy-zh-pack `cw`); defaults to `inputPerMillion` when omitted. */
  cacheWritePerMillion?: number;
  outputPerMillion: number;
}

export interface UserConfig {
  preset: PresetId;
  skin: SkinId;
  palette: PaletteId;
  glyphs: GlyphMode;
  percentMode: PercentMode;
  contextWidget: ContextWidget;
  quotaBar: QuotaBarStyle;
  barWidth: number;
  quotaBarWidth: number;
  eggLink: EggLinkConfig | null;
  autoSyncPrices: boolean;
  modules: {
    runState: boolean;
    permissions: boolean;
    dir: boolean;
    git: boolean;
    gitLines: boolean;
    cache: boolean;
    quotas: boolean;
    cost: boolean;
    todayCost: boolean;
    timer: boolean;
  };
  pricingOverrides: Record<string, ModelPriceRate>;
}

export interface GitSnapshot {
  isRepo: boolean;
  branch: string;
  detached: boolean;
  dirty: boolean;
  staged: boolean;
  untracked: boolean;
  ahead: number;
  behind: number;
  added: number;
  deleted: number;
  worktree: boolean;
  /** Parent repository name derived from `git-common-dir` (especially useful inside linked worktrees). */
  repoName?: string;
  updatedAt: number;
}

export interface QuotaMetric {
  label: "5h" | "7d";
  /** Unclamped upstream used_percent (>= 0, may exceed 100). */
  usedPct: number;
  /** Clamped remaining allowance in 0..100. */
  remainingPct: number;
  /** Elapsed fraction of window in 0..100, or null when window/resetsAt unavailable. */
  elapsedPct: number | null;
  /** True when resetsAt <= nowMs (stale/rolling over window). */
  expired: boolean;
  windowMinutes: number;
  resetsAt: number | null;
  resetText: string | null;
  /** Signed difference vs uniform elapsed fraction: +12 means 12pp faster than uniform pace. */
  paceDeltaPct: number | null;
}

export type CostSource = "native" | "estimated";

export interface CostMetric {
  sessionUsd: number | null;
  todayUsd: number | null;
  estimated: boolean;
  todayEstimated: boolean;
}

export interface RenderContext {
  state: StatuslineState;
  config: UserConfig;
  nowMs: number;
  git: GitSnapshot | null;
  context: {
    usedPct: number | null;
    remainingPct: number | null;
    usedTokens: number | null;
    windowSize: number | null;
  };
  cache: {
    hitPct: number | null;
    cachedTokens: number;
    totalInputTokens: number;
  };
  quotas: QuotaMetric[];
  cost: CostMetric;
  timing: {
    turnElapsedSec: number | null;
    sessionElapsedSec: number;
  };
}

export type StatuslineRenderer = (ctx: RenderContext) => UiTree;
