#!/usr/bin/env node

// src/index.ts
import path from "node:path";
import { fileURLToPath } from "node:url";

// src/config/schema.ts
import { readFileSync as readFileSync2, statSync as statSync2 } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { join as join2 } from "node:path";

// src/protocol/types.ts
var CODEX_LIMITS = {
  MAX_JSON_BYTES: 64 * 1024,
  MAX_TEXT_BYTES: 16 * 1024,
  MAX_NODES: 256,
  MAX_DEPTH: 16,
  MAX_LINK_HREF_BYTES: 8 * 1024
};
var ENTRYPOINTS = {
  SERVER_NAME: "codex-cometix",
  TOOL_NAME: "statusline",
  TOOL_TITLE: "Cometix \xB7 Statusline",
  RESOURCE_URI: "ui://codex-cometix/statusline"
};
var MCP_PROTOCOL_VERSION = "2026-07-28";
var NAMED_COLORS = /* @__PURE__ */ new Set([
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
  "status-progress"
]);
var VALID_WEIGHT = /* @__PURE__ */ new Set(["normal", "bold"]);
var VALID_WRAP = /* @__PURE__ */ new Set(["nowrap", "wrap"]);
var VALID_JUSTIFY = /* @__PURE__ */ new Set(["start", "center", "end", "between"]);
var VALID_MARKER = /* @__PURE__ */ new Set(["bullet", "number", "none"]);
var VALID_BADGE_COLOR = /* @__PURE__ */ new Set([
  "secondary",
  "info",
  "success",
  "warning",
  "danger"
]);
var VALID_ICON_NAMES = /* @__PURE__ */ new Set([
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
  "code"
]);
var HEX_RGB_RE = /^#[0-9a-fA-F]{6}$/;
var LONE_SURROGATE_RE = new RegExp("\\p{Cs}", "u");
var GRAPHEMES = new Intl.Segmenter(void 0, { granularity: "grapheme" });
var WIDE_RE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}\p{Emoji_Presentation}\ufe0f\u20e3]/u;
function graphemeWidth(segment) {
  return WIDE_RE.test(segment) ? 2 : 1;
}
function displayWidth(text) {
  if (/^[\x20-\x7e]*$/u.test(text)) return text.length;
  let width2 = 0;
  for (const { segment } of GRAPHEMES.segment(text)) {
    width2 += graphemeWidth(segment);
  }
  return width2;
}
function cleanText(raw) {
  return typeof raw === "string" ? raw.replace(/[\p{Cc}\p{Cs}\s]+/gu, " ").trim() : "";
}
function isValidColor(value) {
  return typeof value === "string" && (NAMED_COLORS.has(value) || HEX_RGB_RE.test(value));
}
function isValidLinkHref(href) {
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
function normalizeEggLink(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw;
  const label = cleanText(obj.label);
  const cols = displayWidth(label);
  if (!label || cols < 2 || cols > 10) return null;
  if (!isValidLinkHref(obj.href)) return null;
  return { label, href: obj.href };
}
function supportsNativeUiTree(cliVersion) {
  if (typeof cliVersion !== "string") return false;
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(cliVersion.trim());
  if (!match) return false;
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  if (major !== 0) return major > 0;
  if (minor !== 174) return minor > 174;
  return patch >= 0;
}
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function checkAllowedKeys(obj, allowed, label) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) return `Unexpected property "${key}" on ${label}`;
  }
  return null;
}
var NODE_KEYS_PROPS_CHILDREN = /* @__PURE__ */ new Set(["type", "props", "children"]);
var NODE_KEYS_CHILDREN_ONLY = /* @__PURE__ */ new Set(["type", "children"]);
var TEXT_PROP_KEYS = /* @__PURE__ */ new Set([
  "color",
  "weight",
  "italic",
  "underline",
  "preserveWhitespace",
  "maxLines"
]);
var LINK_PROP_KEYS = /* @__PURE__ */ new Set(["href", "title"]);
var ROW_PROP_KEYS = /* @__PURE__ */ new Set(["gap", "background", "wrap", "justify"]);
var COL_PROP_KEYS = /* @__PURE__ */ new Set(["gap"]);
var BOX_ROW_PROP_KEYS = /* @__PURE__ */ new Set(["direction", "gap", "background", "wrap", "justify"]);
var BOX_COL_PROP_KEYS = /* @__PURE__ */ new Set(["direction", "gap"]);
var LIST_PROP_KEYS = /* @__PURE__ */ new Set(["marker"]);
var ICON_PROP_KEYS = /* @__PURE__ */ new Set(["name", "inline"]);
var BADGE_PROP_KEYS = /* @__PURE__ */ new Set(["color"]);
function validateGap(gap, label) {
  if (typeof gap !== "number" || !Number.isSafeInteger(gap) || gap < 0) {
    return `Invalid ${label}.gap: ${String(gap)}`;
  }
  return null;
}
function validateRowProps(props, allowed, label) {
  const extra = checkAllowedKeys(props, allowed, label);
  if (extra) return extra;
  const gapErr = validateGap(props.gap, label);
  if (gapErr) return gapErr;
  if (props.background !== void 0 && props.background !== null && !isValidColor(props.background)) {
    return `Invalid ${label}.background: ${String(props.background)}`;
  }
  if (props.wrap !== void 0 && (typeof props.wrap !== "string" || !VALID_WRAP.has(props.wrap))) {
    return `Invalid ${label}.wrap: ${String(props.wrap)}`;
  }
  if (props.justify !== void 0 && (typeof props.justify !== "string" || !VALID_JUSTIFY.has(props.justify))) {
    return `Invalid ${label}.justify: ${String(props.justify)}`;
  }
  return null;
}
function validateIconNode(node) {
  const extra = checkAllowedKeys(node, NODE_KEYS_PROPS_CHILDREN, "icon");
  if (extra) return extra;
  if (node.children !== void 0 && (!Array.isArray(node.children) || node.children.length !== 0)) {
    return "icon.children must be omitted or empty []";
  }
  if (!isPlainObject(node.props)) return "icon requires props object";
  const propErr = checkAllowedKeys(node.props, ICON_PROP_KEYS, "icon.props");
  if (propErr) return propErr;
  if (typeof node.props.name !== "string" || !VALID_ICON_NAMES.has(node.props.name)) {
    return `Invalid icon name: ${String(node.props.name)}`;
  }
  if (node.props.inline !== void 0 && typeof node.props.inline !== "boolean") {
    return "icon.props.inline must be boolean";
  }
  return null;
}
function inspectUiTree(tree) {
  let json;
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
  const fail = (reason) => ({
    nodes,
    maxDepth,
    textBytes,
    jsonBytes,
    valid: false,
    reason
  });
  const stack = [{ node: tree, depth: 0 }];
  while (stack.length > 0) {
    const { node, depth } = stack.pop();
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
    const pushNullableChildren = (raw, label) => {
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
        if (node.children !== void 0 && (!Array.isArray(node.children) || node.children.length !== 0)) {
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
        if (node.props !== void 0) {
          if (!isPlainObject(node.props)) return fail("badge.props must be an object");
          const pErr = checkAllowedKeys(node.props, BADGE_PROP_KEYS, "badge.props");
          if (pErr) return fail(pErr);
          if (node.props.color !== void 0 && (typeof node.props.color !== "string" || !VALID_BADGE_COLOR.has(node.props.color))) {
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
        if (node.props !== void 0) {
          if (!isPlainObject(node.props)) return fail("text.props must be an object");
          const pErr = checkAllowedKeys(node.props, TEXT_PROP_KEYS, "text.props");
          if (pErr) return fail(pErr);
          if (node.props.color !== void 0 && node.props.color !== null && !isValidColor(node.props.color)) {
            return fail(`Invalid text.props.color: ${String(node.props.color)}`);
          }
          if (node.props.weight !== void 0 && node.props.weight !== null && (typeof node.props.weight !== "string" || !VALID_WEIGHT.has(node.props.weight))) {
            return fail(`Invalid text.props.weight: ${String(node.props.weight)}`);
          }
          if (node.props.italic !== void 0 && node.props.italic !== null && typeof node.props.italic !== "boolean") {
            return fail("text.props.italic must be boolean or null");
          }
          if (node.props.underline !== void 0 && node.props.underline !== null && typeof node.props.underline !== "boolean") {
            return fail("text.props.underline must be boolean or null");
          }
          if (node.props.preserveWhitespace !== void 0 && typeof node.props.preserveWhitespace !== "boolean") {
            return fail("text.props.preserveWhitespace must be boolean");
          }
          if (node.props.maxLines !== void 0 && (typeof node.props.maxLines !== "number" || !Number.isSafeInteger(node.props.maxLines) || node.props.maxLines < 1)) {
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
        if (node.props.title !== void 0 && node.props.title !== null) {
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
        } else if (dir === void 0 || dir === "col") {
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
        if (node.props !== void 0) {
          if (!isPlainObject(node.props)) return fail("list.props must be an object");
          const pErr = checkAllowedKeys(node.props, LIST_PROP_KEYS, "list.props");
          if (pErr) return fail(pErr);
          if (node.props.marker !== void 0 && (typeof node.props.marker !== "string" || !VALID_MARKER.has(node.props.marker))) {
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

// src/config/models-cache.ts
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
function normalizeModelKey(value) {
  return value.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/(claude-(?:opus|sonnet|haiku)-\d+)\.(?=\d)/g, "$1-");
}
function isNonNegNum(v) {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}
function isModelPriceRate(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const rate = value;
  return isNonNegNum(rate.inputPerMillion) && isNonNegNum(rate.cachedInputPerMillion) && isNonNegNum(rate.outputPerMillion) && (rate.cacheWritePerMillion === void 0 || isNonNegNum(rate.cacheWritePerMillion));
}
function estimateTokenCostUsd(usage, rate) {
  if (!usage || !isModelPriceRate(rate)) return null;
  const tokens = (value) => isNonNegNum(value) ? value : 0;
  const otherInput = tokens(usage.other_input_tokens) / 1e6;
  const cacheWrite = tokens(usage.cache_write_input_tokens) / 1e6;
  const cached = tokens(usage.cache_read_input_tokens) / 1e6;
  const output = tokens(usage.output_tokens) / 1e6;
  if (otherInput === 0 && cacheWrite === 0 && cached === 0 && output === 0) return null;
  const cacheWriteRate = isNonNegNum(rate.cacheWritePerMillion) ? rate.cacheWritePerMillion : rate.inputPerMillion;
  const usd = otherInput * rate.inputPerMillion + cacheWrite * cacheWriteRate + cached * rate.cachedInputPerMillion + output * rate.outputPerMillion;
  return Number.isFinite(usd) ? usd : null;
}
function extractPriceRate(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const obj = raw;
  if (isModelPriceRate(obj)) {
    const out = {
      inputPerMillion: obj.inputPerMillion,
      cachedInputPerMillion: obj.cachedInputPerMillion,
      outputPerMillion: obj.outputPerMillion
    };
    if (isNonNegNum(obj.cacheWritePerMillion)) {
      out.cacheWritePerMillion = obj.cacheWritePerMillion;
    }
    return out;
  }
  const input = obj.input_per_million ?? obj.input_cost_per_million ?? obj.in;
  const cached = obj.cached_input_per_million ?? obj.cache_read_per_million ?? obj.cache ?? input;
  const cacheWrite = obj.cache_write_per_million ?? obj.cache_write_input_per_million ?? obj.cw;
  const output = obj.output_per_million ?? obj.output_cost_per_million ?? obj.out;
  if (isNonNegNum(input) && isNonNegNum(cached) && isNonNegNum(output)) {
    const out = {
      inputPerMillion: input,
      cachedInputPerMillion: cached,
      outputPerMillion: output
    };
    if (isNonNegNum(cacheWrite)) {
      out.cacheWritePerMillion = cacheWrite;
    }
    return out;
  }
  return void 0;
}
function parsePriceTiers(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
  const obj = entry;
  const direct = extractPriceRate(obj);
  if (direct) return [{ untilDate: null, rate: direct }];
  const tiers = [];
  if (Array.isArray(obj.t)) {
    for (const tier of obj.t) {
      if (!Array.isArray(tier) || tier.length < 2) continue;
      const [untilDate, rawRates] = tier;
      const rate = extractPriceRate(rawRates);
      if (rate && (untilDate === null || typeof untilDate === "string")) {
        tiers.push({ untilDate, rate });
      }
    }
  }
  return tiers;
}
function pricingDateKey(nowMs) {
  const shifted = new Date(nowMs - 8 * 60 * 60 * 1e3);
  const valid = Number.isNaN(shifted.getTime()) ? /* @__PURE__ */ new Date() : shifted;
  return valid.toISOString().slice(0, 10);
}
function codexHomeDir() {
  return process.env.CODEX_HOME || join(homedir(), ".codex");
}
function getCodexModelsCachePath() {
  return process.env.CODEX_MODELS_CACHE_PATH || join(codexHomeDir(), "models_cache.json");
}
function getExternalPricesPath() {
  return process.env.CODEX_COMETIX_PRICES || join(codexHomeDir(), "cometix-prices.json");
}
function getSyncedPricesPath() {
  return process.env.CODEX_COMETIX_PRICES_CACHE || join(codexHomeDir(), "cometix-prices-cache.json");
}
function isModelKeyBoundary(ch) {
  return ch === void 0 || ch === "-" || ch === ".";
}
function modelKeyIndex(value, key) {
  if (!key) return -1;
  for (let index = value.indexOf(key); index !== -1; index = value.indexOf(key, index + 1)) {
    if (isModelKeyBoundary(value[index - 1]) && isModelKeyBoundary(value[index + key.length])) return index;
  }
  return -1;
}
function matchPrice(id, name, prices) {
  let best = null;
  let bestLength = 0;
  let bestRank = 0;
  for (const [key, rate] of prices) {
    const index = modelKeyIndex(id, key);
    const rank = id === key ? 4 : index === 0 ? 3 : index > 0 ? 2 : modelKeyIndex(name, key) >= 0 ? 1 : 0;
    if (rank === 0 || key.length < bestLength || key.length === bestLength && rank <= bestRank) continue;
    best = rate;
    bestLength = key.length;
    bestRank = rank;
  }
  return best;
}
function normalizedOverrides(overrides) {
  const prices = /* @__PURE__ */ new Map();
  for (const [rawKey, rate] of Object.entries(overrides ?? {})) {
    const key = normalizeModelKey(rawKey);
    if (key && isModelPriceRate(rate)) prices.set(key, rate);
  }
  return prices;
}
var LocalModelsRegistry = class {
  modelsCachePath;
  externalPricesPath;
  syncedPricesPath;
  modelsCacheVer;
  cachedModels = /* @__PURE__ */ new Map();
  externalCache = { ver: void 0, tiers: /* @__PURE__ */ new Map() };
  syncedCache = { ver: void 0, tiers: /* @__PURE__ */ new Map() };
  constructor(options = {}) {
    this.modelsCachePath = options.modelsCachePath;
    this.externalPricesPath = options.externalPricesPath;
    this.syncedPricesPath = options.syncedPricesPath !== void 0 ? options.syncedPricesPath : options.externalPricesPath !== void 0 ? null : void 0;
  }
  resolveModelsPath() {
    return this.modelsCachePath ?? getCodexModelsCachePath();
  }
  resolvePricesPath() {
    return this.externalPricesPath ?? getExternalPricesPath();
  }
  resolveSyncedPricesPath() {
    if (this.syncedPricesPath === null) return null;
    return this.syncedPricesPath ?? getSyncedPricesPath();
  }
  refreshModelsCache() {
    const filePath = this.resolveModelsPath();
    try {
      const stat3 = statSync(filePath, { bigint: true, throwIfNoEntry: false });
      if (!stat3?.isFile()) {
        this.modelsCacheVer = void 0;
        this.cachedModels.clear();
        return;
      }
      const ver = `${filePath}:${stat3.mtimeNs}/${stat3.ctimeNs}/${stat3.ino}/${stat3.size}`;
      if (ver === this.modelsCacheVer) return;
      const parsed = JSON.parse(readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
      const next = /* @__PURE__ */ new Map();
      if (Array.isArray(parsed?.models)) {
        for (const item of parsed.models) {
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const m = item;
          const slug = typeof m.slug === "string" ? m.slug.trim() : "";
          if (!slug) continue;
          const displayName = typeof m.display_name === "string" ? m.display_name.trim() : void 0;
          const contextWindow = typeof m.context_window === "number" && Number.isFinite(m.context_window) && m.context_window > 0 ? m.context_window : void 0;
          const effectiveContextWindowPercent = typeof m.effective_context_window_percent === "number" && Number.isFinite(m.effective_context_window_percent) ? m.effective_context_window_percent : void 0;
          const pricing = extractPriceRate(m.pricing ?? m.cost ?? m.billing);
          const meta = {
            slug,
            displayName,
            contextWindow,
            effectiveContextWindowPercent,
            pricing
          };
          next.set(normalizeModelKey(slug), meta);
          if (displayName) {
            next.set(normalizeModelKey(displayName), meta);
          }
        }
      }
      this.cachedModels = next;
      this.modelsCacheVer = ver;
    } catch {
    }
  }
  refreshPriceTiersFile(filePath, cache) {
    if (!filePath) {
      cache.ver = void 0;
      cache.tiers.clear();
      return;
    }
    try {
      const stat3 = statSync(filePath, { bigint: true, throwIfNoEntry: false });
      if (!stat3?.isFile()) {
        cache.ver = void 0;
        cache.tiers.clear();
        return;
      }
      const ver = `${filePath}:${stat3.mtimeNs}/${stat3.ctimeNs}/${stat3.ino}/${stat3.size}`;
      if (ver === cache.ver) return;
      const parsed = JSON.parse(readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
      const sourceMap = parsed && typeof parsed.models === "object" && parsed.models !== null && !Array.isArray(parsed.models) ? parsed.models : parsed;
      const next = /* @__PURE__ */ new Map();
      for (const [key, val] of Object.entries(sourceMap ?? {})) {
        const tiers = parsePriceTiers(val);
        if (tiers.length > 0) {
          next.set(normalizeModelKey(key), tiers);
        }
      }
      cache.tiers = next;
      cache.ver = ver;
    } catch {
    }
  }
  resolveModelMetadata(modelId, displayName) {
    this.refreshModelsCache();
    return this.findModelMetadata(modelId, displayName);
  }
  /** Resolve metadata and, when needed, pricing against the same model cache read. */
  resolveForRender(modelId, displayName, pricing) {
    if (!modelId && !displayName) return { model: null, price: null };
    this.refreshModelsCache();
    const model = this.findModelMetadata(modelId, displayName);
    if (!pricing) return { model, price: null };
    const id = typeof modelId === "string" ? normalizeModelKey(modelId) : "";
    const name = typeof displayName === "string" ? normalizeModelKey(displayName) : "";
    const price = matchPrice(id, name, normalizedOverrides(pricing.overrides)) ?? matchPrice(id, name, this.externalPrices(pricing.nowMs)) ?? matchPrice(id, name, this.syncedPrices(pricing.nowMs)) ?? matchPrice(id, name, this.modelPrices());
    return { model, price };
  }
  findModelMetadata(modelId, displayName) {
    for (const candidate of [modelId, displayName]) {
      if (typeof candidate !== "string" || !candidate) continue;
      const exact = this.cachedModels.get(normalizeModelKey(candidate));
      if (exact) return exact;
    }
    return null;
  }
  getMergedPricingOverrides(userOverrides, nowMs = Date.now()) {
    this.refreshModelsCache();
    return Object.fromEntries([
      ...this.modelPrices(),
      ...this.syncedPrices(nowMs),
      ...this.externalPrices(nowMs),
      ...normalizedOverrides(userOverrides)
    ]);
  }
  *modelPrices() {
    for (const [key, meta] of this.cachedModels.entries()) {
      if (meta.pricing) yield [key, meta.pricing];
    }
  }
  *tiersAsPrices(filePath, cache, nowMs) {
    this.refreshPriceTiersFile(filePath, cache);
    const todayKey = pricingDateKey(nowMs);
    for (const [key, tiers] of cache.tiers.entries()) {
      const active = tiers.find((t) => t.untilDate === null || todayKey < t.untilDate);
      if (key && active) yield [key, active.rate];
    }
  }
  externalPrices(nowMs) {
    return this.tiersAsPrices(this.resolvePricesPath(), this.externalCache, nowMs);
  }
  syncedPrices(nowMs) {
    return this.tiersAsPrices(this.resolveSyncedPricesPath(), this.syncedCache, nowMs);
  }
};

// src/config/schema.ts
var PRESETS = ["default", "minimal"];
var SKINS = ["plain", "pill", "powerline", "bracket"];
var PALETTES = [
  "cometix",
  "cometix-light",
  "catppuccin-mocha",
  "catppuccin-latte",
  "tokyo-night",
  "tokyo-night-day",
  "rose-pine",
  "rose-pine-dawn",
  "gruvbox-dark",
  "gruvbox-light",
  "nord",
  "nord-light",
  "dracula",
  "dracula-light",
  "mono-dark",
  "mono-light",
  "terminal"
];
var GLYPHS = ["nerd", "unicode", "ascii"];
var PERCENT_MODES = ["used", "remaining"];
var CONTEXT_WIDGETS = ["bar", "gauge", "text"];
var QUOTA_BARS = ["pace", "thin", "shapes", "blocks", "none"];
var DEFAULT_CONFIG = Object.freeze({
  preset: "default",
  skin: "plain",
  palette: "cometix",
  glyphs: "nerd",
  percentMode: "used",
  contextWidget: "gauge",
  quotaBar: "thin",
  barWidth: 8,
  quotaBarWidth: 6,
  eggLink: null,
  autoSyncPrices: true,
  modules: Object.freeze({
    runState: true,
    permissions: true,
    dir: true,
    git: true,
    gitLines: true,
    cache: true,
    quotas: true,
    cost: true,
    todayCost: true,
    timer: true
  }),
  pricingOverrides: Object.freeze({})
});
function getConfigPath() {
  return process.env.CODEX_COMETIX_CONFIG || join2(process.env.CODEX_HOME || join2(homedir2(), ".codex"), "cometix-statusline.json");
}
function object(value) {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value;
  }
  return void 0;
}
function select(value, allowed, fallback) {
  return allowed.find((candidate) => candidate === value) ?? fallback;
}
function width(value, fallback) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : fallback;
}
function normalizeConfig(raw) {
  const config = object(raw);
  if (!config) return DEFAULT_CONFIG;
  const rawModules = object(config.modules);
  const modules = { ...DEFAULT_CONFIG.modules };
  for (const key of Object.keys(modules)) {
    const enabled = rawModules?.[key];
    if (typeof enabled === "boolean") modules[key] = enabled;
  }
  const overrides = Object.entries(object(config.pricingOverrides) ?? {}).flatMap(([key, value]) => {
    if (!key.trim() || !isModelPriceRate(value)) return [];
    const { inputPerMillion, cachedInputPerMillion, cacheWritePerMillion, outputPerMillion } = value;
    const rate = cacheWritePerMillion !== void 0 ? { inputPerMillion, cachedInputPerMillion, cacheWritePerMillion, outputPerMillion } : { inputPerMillion, cachedInputPerMillion, outputPerMillion };
    return [[key.trim(), rate]];
  });
  const quotaBarDefault = !Object.hasOwn(config, "quotaBar") && rawModules?.paceBar === false ? "none" : DEFAULT_CONFIG.quotaBar;
  const palette = config.palette === "cometix-dark" ? "cometix" : config.palette;
  return {
    preset: select(config.preset, PRESETS, DEFAULT_CONFIG.preset),
    skin: select(config.skin, SKINS, DEFAULT_CONFIG.skin),
    palette: select(palette, PALETTES, DEFAULT_CONFIG.palette),
    glyphs: select(config.glyphs, GLYPHS, DEFAULT_CONFIG.glyphs),
    percentMode: select(config.percentMode, PERCENT_MODES, DEFAULT_CONFIG.percentMode),
    contextWidget: select(config.contextWidget, CONTEXT_WIDGETS, DEFAULT_CONFIG.contextWidget),
    quotaBar: select(config.quotaBar, QUOTA_BARS, quotaBarDefault),
    barWidth: width(config.barWidth, DEFAULT_CONFIG.barWidth),
    quotaBarWidth: width(config.quotaBarWidth, DEFAULT_CONFIG.quotaBarWidth),
    eggLink: normalizeEggLink(config.eggLink),
    autoSyncPrices: typeof config.autoSyncPrices === "boolean" ? config.autoSyncPrices : DEFAULT_CONFIG.autoSyncPrices,
    modules,
    pricingOverrides: Object.fromEntries(overrides)
  };
}
var ConfigLoader = class {
  filePath;
  fileVersion;
  config = DEFAULT_CONFIG;
  constructor(filePath = getConfigPath()) {
    this.filePath = filePath;
  }
  get() {
    try {
      const stat3 = statSync2(this.filePath, { bigint: true, throwIfNoEntry: false });
      if (stat3?.isFile()) {
        const version = `${stat3.mtimeNs}/${stat3.ctimeNs}/${stat3.ino}/${stat3.size}`;
        if (version !== this.fileVersion) {
          const json = readFileSync2(this.filePath, "utf8").replace(/^\uFEFF/, "");
          this.config = normalizeConfig(JSON.parse(json));
          this.fileVersion = version;
        }
        return this.config;
      }
    } catch {
      return this.config;
    }
    this.fileVersion = void 0;
    this.config = DEFAULT_CONFIG;
    return this.config;
  }
};

// src/collectors/git.ts
import { execFile } from "node:child_process";
import { basename, dirname, resolve } from "node:path";
import { promisify } from "node:util";
var execFileAsync = promisify(execFile);
var MAX_CACHED_CWDS = 64;
var IDLE_MS = 30 * 60 * 1e3;
var MAX_REFRESHES = 3;
var REPOSITORY_ENV = /* @__PURE__ */ new Set([
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_COMMON_DIR",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_SUPER_PREFIX"
]);
var activeRefreshes = 0;
var EMPTY_STATUS = {
  branch: "",
  detached: false,
  dirty: false,
  staged: false,
  untracked: false,
  ahead: 0,
  behind: 0
};
function parseGitPorcelainV2(stdout) {
  const status = { ...EMPTY_STATUS };
  const nulTerminated = stdout.includes("\0");
  let oid = "";
  let skipOriginalPath = false;
  for (const line of stdout.split(nulTerminated ? "\0" : /\r?\n/)) {
    if (skipOriginalPath) {
      skipOriginalPath = false;
    } else if (line.startsWith("# branch.head ")) {
      status.branch = line.slice(14).trimEnd();
      status.detached = status.branch === "(detached)";
    } else if (line.startsWith("# branch.oid ")) {
      oid = line.slice(13).trimEnd();
    } else if (line.startsWith("# branch.ab ")) {
      const counts = /\+(\d+) -(\d+)/.exec(line);
      if (counts) [status.ahead, status.behind] = [Number(counts[1]), Number(counts[2])];
    } else if (line.startsWith("? ")) {
      status.untracked = true;
    } else if (line.startsWith("u ")) {
      status.dirty = true;
    } else if (/^[12] [^ ]{2} /.test(line)) {
      status.staged ||= line[2] !== ".";
      status.dirty ||= line[3] !== ".";
      skipOriginalPath = nulTerminated && line[0] === "2";
    }
  }
  if (status.detached) status.branch = /^[0-9a-f]+$/i.test(oid) ? oid.slice(0, 7) : "HEAD";
  return status;
}
function parseGitShortStat(stdout) {
  return {
    added: Number(/(\d+) insertions?\(\+\)/.exec(stdout)?.[1] ?? 0),
    deleted: Number(/(\d+) deletions?\(-\)/.exec(stdout)?.[1] ?? 0)
  };
}
function deriveRepoName(commonDir) {
  const cleaned = commonDir.replace(/[\\/]+$/, "");
  if (!cleaned) return void 0;
  const leaf = basename(cleaned);
  if (leaf.toLowerCase() === ".git") {
    const parent = basename(dirname(cleaned));
    return parent || void 0;
  }
  const stripped = leaf.replace(/\.git$/i, "");
  return stripped || void 0;
}
var GitCollector = class {
  entries = /* @__PURE__ */ new Map();
  ttlMs;
  timeoutMs;
  disposed = false;
  constructor(options = {}) {
    this.ttlMs = options.ttlMs ?? 4e3;
    this.timeoutMs = options.timeoutMs ?? 1500;
  }
  get(cwd, nowMs) {
    if (typeof cwd !== "string" || !cwd || this.disposed) return null;
    const key = resolve(cwd);
    const now = nowMs ?? Date.now();
    for (const [path2, item] of this.entries) {
      if (!item.controller && now - item.lastUsedAt >= IDLE_MS) this.entries.delete(path2);
    }
    const entry = this.entries.get(key) ?? { snapshot: null, expiresAt: -Infinity, lastUsedAt: now };
    entry.lastUsedAt = now;
    this.entries.delete(key);
    this.entries.set(key, entry);
    if (this.entries.size > MAX_CACHED_CWDS) {
      for (const [path2, item] of this.entries) {
        if (item.controller) continue;
        this.entries.delete(path2);
        break;
      }
    }
    if (!entry.controller && now >= entry.expiresAt && activeRefreshes < MAX_REFRESHES) {
      const controller = new AbortController();
      entry.controller = controller;
      activeRefreshes += 1;
      const startedAt = Date.now();
      const clock = nowMs === void 0 ? Date.now : () => nowMs + Math.max(0, Date.now() - startedAt);
      setImmediate(() => {
        void this.refresh(key, entry, controller.signal, clock);
      });
    }
    return entry.snapshot;
  }
  dispose() {
    this.disposed = true;
    for (const entry of this.entries.values()) entry.controller?.abort();
    this.entries.clear();
  }
  async refresh(cwd, entry, signal, clock) {
    const env = { ...process.env, LC_ALL: "C", LANGUAGE: "C" };
    for (const key of Object.keys(env)) {
      if (REPOSITORY_ENV.has(key.toUpperCase())) delete env[key];
    }
    const run = async (...args) => {
      const { stdout } = await execFileAsync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args], {
        cwd,
        windowsHide: true,
        timeout: this.timeoutMs,
        signal,
        encoding: "utf8",
        maxBuffer: 4 * 1024 * 1024,
        env
      });
      return stdout;
    };
    try {
      if (signal.aborted) return;
      const stdout = await run("status", "--porcelain=v2", "--branch", "--untracked-files=normal", "-z");
      const status = parseGitPorcelainV2(stdout);
      const repoInfo = await run("rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir").then((paths) => {
        const [gitDir, commonDir] = paths.trimEnd().split(/\r?\n/);
        const resolvedGitDir = gitDir ? resolve(cwd, gitDir) : "";
        const resolvedCommonDir = commonDir ? resolve(cwd, commonDir) : "";
        return {
          worktree: Boolean(resolvedGitDir && resolvedCommonDir && resolvedGitDir !== resolvedCommonDir),
          repoName: resolvedCommonDir ? deriveRepoName(resolvedCommonDir) : void 0
        };
      }).catch(() => ({
        worktree: entry.snapshot?.worktree ?? false,
        repoName: entry.snapshot?.repoName
      }));
      if (signal.aborted) return;
      const previous = entry.snapshot;
      const sameBranch = previous?.isRepo && previous.branch === status.branch && previous.detached === status.detached;
      const changes = await this.collectChanges(run, stdout.includes("# branch.oid (initial)"), status).catch(() => sameBranch ? { added: previous.added, deleted: previous.deleted } : { added: 0, deleted: 0 });
      if (!signal.aborted) {
        entry.snapshot = {
          isRepo: true,
          ...status,
          ...changes,
          worktree: repoInfo.worktree,
          repoName: repoInfo.repoName,
          updatedAt: clock()
        };
      }
    } catch (error2) {
      const failure = error2;
      if (!signal.aborted && (!entry.snapshot || failure.code === "ENOENT" || failure.stderr?.includes("not a git repository"))) {
        entry.snapshot = {
          isRepo: false,
          ...EMPTY_STATUS,
          added: 0,
          deleted: 0,
          worktree: false,
          updatedAt: clock()
        };
      }
    } finally {
      entry.expiresAt = clock() + this.ttlMs;
      entry.controller = void 0;
      activeRefreshes -= 1;
    }
  }
  async collectChanges(run, unborn, status) {
    if (!status.dirty && !status.staged) return { added: 0, deleted: 0 };
    const diff = ["diff", "--no-ext-diff", "--no-textconv", "--shortstat"];
    if (!unborn) return parseGitShortStat(await run(...diff, "HEAD", "--"));
    const staged = status.staged ? parseGitShortStat(await run(...diff, "--cached", "--")) : { added: 0, deleted: 0 };
    const unstaged = status.dirty ? parseGitShortStat(await run(...diff, "--")) : { added: 0, deleted: 0 };
    return { added: staged.added + unstaged.added, deleted: staged.deleted + unstaged.deleted };
  }
};

// src/collectors/ledger.ts
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync as readFileSync3, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import { homedir as homedir3 } from "node:os";
import { basename as basename2, dirname as dirname2, join as join3, resolve as resolve2 } from "node:path";
var RESET_EPSILON = 1e-6;
var WRITE_DELAY_MS = 150;
var REFRESH_INTERVAL_MS = 4e3;
var STALE_LOCK_MS = 6e4;
var HISTORY_DAYS = 30;
var MAX_INACTIVE_BASELINES = 2048;
var DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
var OWNER_NAME = /^owner-(\d+)-[0-9a-f-]{36}$/i;
function getLedgerPath() {
  return process.env.CODEX_COMETIX_LEDGER || join3(process.env.CODEX_HOME || join3(homedir3(), ".codex"), "cometix-ledger-v2.json");
}
function localDateKey(nowMs = Date.now()) {
  const timestamp = new Date(nowMs);
  const date = Number.isNaN(timestamp.getTime()) ? /* @__PURE__ */ new Date() : timestamp;
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function isAmount(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function isNonNegInt(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function decodeCheckpoint(value) {
  if (isAmount(value)) return { legacy: value };
  if (!isObject(value)) return void 0;
  const native = isAmount(value.native) ? value.native : void 0;
  const nativeBanked = native !== void 0 && isAmount(value.nativeBanked) && value.nativeBanked > 0 ? value.nativeBanked : void 0;
  const nativeResets = native !== void 0 && isNonNegInt(value.nativeResets) && value.nativeResets > 0 ? value.nativeResets : void 0;
  const estimated = isAmount(value.estimated) ? value.estimated : void 0;
  const estimatedBanked = estimated !== void 0 && isAmount(value.estimatedBanked) && value.estimatedBanked > 0 ? value.estimatedBanked : void 0;
  const estimatedResets = estimated !== void 0 && isNonNegInt(value.estimatedResets) && value.estimatedResets > 0 ? value.estimatedResets : void 0;
  const legacy = isAmount(value.legacy) ? value.legacy : void 0;
  if (native === void 0 && estimated === void 0 && legacy === void 0) return void 0;
  const out = {};
  if (native !== void 0) out.native = native;
  if (nativeBanked !== void 0) out.nativeBanked = nativeBanked;
  if (nativeResets !== void 0) out.nativeResets = nativeResets;
  if (estimated !== void 0) out.estimated = estimated;
  if (estimatedBanked !== void 0) out.estimatedBanked = estimatedBanked;
  if (estimatedResets !== void 0) out.estimatedResets = estimatedResets;
  if (legacy !== void 0) out.legacy = legacy;
  return out;
}
function higher(a, b) {
  return a === void 0 ? b : b === void 0 ? a : Math.max(a, b);
}
function mergeSourceTrack(prevVal, prevBanked, prevResets, incVal, incBanked, incResets) {
  if (prevVal === void 0) return { val: incVal, banked: incBanked, resets: incResets };
  if (incVal === void 0) return { val: prevVal, banked: prevBanked, resets: prevResets };
  const pr = prevResets ?? 0;
  const ir = incResets ?? 0;
  if (ir > pr) return { val: incVal, banked: incBanked, resets: incResets };
  if (pr > ir) return { val: prevVal, banked: prevBanked, resets: prevResets };
  const val = Math.max(prevVal, incVal);
  const banked = higher(prevBanked, incBanked);
  return { val, banked: banked && banked > 0 ? banked : void 0, resets: pr > 0 ? pr : void 0 };
}
function mergeAmounts(previous, incoming) {
  if (!previous) return incoming;
  const nat = mergeSourceTrack(
    previous.native,
    previous.nativeBanked,
    previous.nativeResets,
    incoming.native,
    incoming.nativeBanked,
    incoming.nativeResets
  );
  const est = mergeSourceTrack(
    previous.estimated,
    previous.estimatedBanked,
    previous.estimatedResets,
    incoming.estimated,
    incoming.estimatedBanked,
    incoming.estimatedResets
  );
  const legacy = higher(previous.legacy, incoming.legacy);
  if (nat.val === previous.native && nat.banked === previous.nativeBanked && nat.resets === previous.nativeResets && est.val === previous.estimated && est.banked === previous.estimatedBanked && est.resets === previous.estimatedResets && legacy === previous.legacy) {
    return previous;
  }
  const out = {};
  if (nat.val !== void 0) out.native = nat.val;
  if (nat.banked !== void 0) out.nativeBanked = nat.banked;
  if (nat.resets !== void 0) out.nativeResets = nat.resets;
  if (est.val !== void 0) out.estimated = est.val;
  if (est.banked !== void 0) out.estimatedBanked = est.banked;
  if (est.resets !== void 0) out.estimatedResets = est.resets;
  if (legacy !== void 0) out.legacy = legacy;
  return out;
}
function advanceEarlier(earlier, laterDayAmounts) {
  if (!earlier) {
    const init = {};
    if (laterDayAmounts.native !== void 0) init.native = laterDayAmounts.native;
    if (laterDayAmounts.estimated !== void 0) init.estimated = laterDayAmounts.estimated;
    if (laterDayAmounts.legacy !== void 0) init.legacy = laterDayAmounts.legacy;
    return init;
  }
  const native = laterDayAmounts.native !== void 0 ? laterDayAmounts.native : earlier.native;
  const estimated = laterDayAmounts.estimated !== void 0 ? laterDayAmounts.estimated : earlier.estimated;
  const legacy = laterDayAmounts.legacy !== void 0 ? laterDayAmounts.legacy : earlier.legacy;
  if (native === earlier.native && estimated === earlier.estimated && legacy === earlier.legacy) return earlier;
  const out = {};
  if (native !== void 0) out.native = native;
  if (estimated !== void 0) out.estimated = estimated;
  if (legacy !== void 0) out.legacy = legacy;
  return out;
}
function codeOf(error2) {
  return error2?.code;
}
function ownerHasExited(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error2) {
    return codeOf(error2) === "ESRCH";
  }
}
function readOptional(action, fallback) {
  try {
    return action();
  } catch (error2) {
    if (codeOf(error2) !== "ENOENT") throw error2;
    return fallback;
  }
}
async function readOptionalAsync(action, fallback) {
  try {
    return await action();
  } catch (error2) {
    if (codeOf(error2) !== "ENOENT") throw error2;
    return fallback;
  }
}
function quiet(action) {
  try {
    action();
  } catch {
  }
}
var CostLedger = class {
  filePath;
  directory;
  lockPath;
  pendingPrefix;
  legacyImportPath;
  days = /* @__PURE__ */ new Map();
  baselines = /* @__PURE__ */ new Map();
  retainedFrom = "";
  total;
  revision = 0;
  savedRevision = 0;
  timer;
  writing = false;
  lastDiskRead = Date.now();
  constructor(filePath) {
    this.filePath = resolve2(filePath ?? getLedgerPath());
    this.directory = dirname2(this.filePath);
    this.lockPath = `${this.filePath}.lock`;
    this.pendingPrefix = `${basename2(this.filePath)}.`;
    if (filePath === void 0 && !process.env.CODEX_COMETIX_LEDGER) {
      const legacy = join3(this.directory, "cometix-ledger.json");
      if (existsSync(legacy)) this.legacyImportPath = legacy;
    }
    quiet(() => {
      this.mergeFromDiskSync();
    });
    if (this.legacyImportPath) this.flushSync();
  }
  record(threadId, sessionCostUsd, source = "native", nowMs = Date.now()) {
    if (threadId && isAmount(sessionCostUsd)) {
      const day = localDateKey(nowMs);
      if (this.recordLiveCheckpoint(day, threadId, sessionCostUsd, source)) {
        this.revision += 1;
        this.scheduleWrite();
      }
    }
    return this.getTodayTotal(nowMs);
  }
  getTodayTotal(nowMs = Date.now()) {
    return this.getTodaySummary(nowMs).cost;
  }
  getEarlierBaseline(day, thread) {
    let earlier = this.baselines.get(thread)?.amounts;
    const pastDays = Array.from(this.days.keys()).filter((d) => d < day).sort();
    for (const pastDay of pastDays) {
      const amounts = this.days.get(pastDay)?.get(thread);
      if (amounts) earlier = advanceEarlier(earlier, amounts);
    }
    return earlier ?? {};
  }
  getTodaySummary(nowMs = Date.now()) {
    const now = Date.now();
    if (!this.writing && !this.timer && now - this.lastDiskRead >= REFRESH_INTERVAL_MS) {
      this.lastDiskRead = now;
      void this.mergeFromDisk().catch(() => {
      });
    }
    const day = localDateKey(nowMs);
    if (day === this.total?.day) return { ...this.total.summary };
    this.compactHistory(nowMs);
    const previous = /* @__PURE__ */ new Map();
    const today = this.days.get(day);
    let cost = 0;
    let estimated = false;
    if (today) {
      const pastDays = Array.from(this.days.keys()).filter((d) => d < day).sort();
      for (const pastDay of pastDays) {
        const threads = this.days.get(pastDay);
        for (const [thread, amounts] of threads) {
          if (today.has(thread)) previous.set(thread, advanceEarlier(previous.get(thread), amounts));
        }
      }
      for (const [thread, amounts] of today) {
        const baseFromHistory = this.baselines.get(thread)?.amounts;
        const prevDays = previous.get(thread);
        const earlier = prevDays ? advanceEarlier(baseFromHistory, prevDays) : baseFromHistory ?? {};
        if (amounts.native !== void 0) {
          if ((amounts.nativeResets ?? 0) > 0) {
            const delta = (amounts.nativeBanked ?? 0) + amounts.native;
            cost += delta;
          } else {
            const legacy = earlier.legacy ?? 0;
            const legacyBaseline = earlier.native === void 0 && legacy <= amounts.native ? legacy : 0;
            const delta = Math.max(0, amounts.native - (earlier.native ?? legacyBaseline));
            cost += (amounts.nativeBanked ?? 0) + delta;
            estimated ||= delta > 0 && legacyBaseline > 0;
          }
        } else if (earlier.native === void 0) {
          if ((amounts.estimatedResets ?? 0) > 0) {
            const delta = (amounts.estimatedBanked ?? 0) + (amounts.estimated ?? 0);
            cost += delta;
            estimated ||= delta > 0;
          } else {
            const cumulative = higher(amounts.estimated, amounts.legacy) ?? 0;
            const delta = Math.max(0, cumulative - (higher(earlier.estimated, earlier.legacy) ?? 0));
            const totalDelta = (amounts.estimatedBanked ?? 0) + delta;
            cost += totalDelta;
            estimated ||= totalDelta > 0;
          }
        }
      }
    }
    const summary = { cost, estimated };
    this.total = { day, summary };
    return { ...summary };
  }
  flushSync() {
    clearTimeout(this.timer);
    this.timer = void 0;
    if (!this.legacyImportPath && this.savedRevision === this.revision) return;
    let owner;
    let temporary;
    try {
      mkdirSync(this.directory, { recursive: true });
      owner = this.acquireLockSync();
      const pending = owner ? this.mergeFromDiskSync(true) : [];
      if (this.savedRevision === this.revision && !pending.length && !(owner && this.legacyImportPath)) return;
      const target = owner ? this.filePath : `${this.filePath}.${process.pid}-${randomUUID()}.pending`;
      temporary = `${target}.${randomUUID()}.tmp`;
      writeFileSync(temporary, this.serialize(), { flag: "wx", mode: 384 });
      renameSync(temporary, target);
      temporary = void 0;
      this.savedRevision = this.revision;
      if (owner) this.legacyImportPath = void 0;
      for (const path2 of pending) quiet(() => unlinkSync(path2));
    } catch {
    } finally {
      if (temporary) quiet(() => unlinkSync(temporary));
      if (owner) {
        const marker = join3(this.lockPath, owner);
        quiet(() => {
          unlinkSync(marker);
          rmdirSync(this.lockPath);
        });
      }
      this.scheduleWrite();
    }
  }
  /**
   * Live observation from an active Codex thread: detects CCometixLine-style mid-day session
   * resets (e.g., `/clear` dropping cumulative cost `4.0 -> 0 -> 1.5`) and banks prior same-day
   * spend before resetting the running watermark so today's total becomes `5.5`.
   */
  recordLiveCheckpoint(day, thread, sessionCostUsd, source) {
    if (day < this.retainedFrom) return this.setBaseline(thread, day, { [source]: sessionCostUsd });
    let threads = this.days.get(day);
    if (!threads) {
      threads = /* @__PURE__ */ new Map();
      this.days.set(day, threads);
    }
    const previous = threads.get(thread);
    const bankedKey = source === "native" ? "nativeBanked" : "estimatedBanked";
    const resetsKey = source === "native" ? "nativeResets" : "estimatedResets";
    const prevVal = previous?.[source];
    const prevBanked = previous?.[bankedKey] ?? 0;
    const prevResets = previous?.[resetsKey] ?? 0;
    if (prevVal !== void 0) {
      if (sessionCostUsd + RESET_EPSILON < prevVal) {
        let priorSegment = prevVal;
        if (prevResets === 0) {
          const earlier2 = this.getEarlierBaseline(day, thread);
          const earlierBase2 = source === "native" ? earlier2.native ?? (earlier2.legacy !== void 0 && earlier2.legacy <= prevVal ? earlier2.legacy : 0) : higher(earlier2.estimated, earlier2.legacy) ?? 0;
          priorSegment = Math.max(0, prevVal - earlierBase2);
        }
        const nextBanked = prevBanked + priorSegment;
        const next2 = {
          ...previous,
          [source]: sessionCostUsd,
          [resetsKey]: prevResets + 1
        };
        if (nextBanked > 0) next2[bankedKey] = nextBanked;
        threads.set(thread, next2);
        this.total = void 0;
        return true;
      }
      if (sessionCostUsd <= prevVal) return false;
      threads.set(thread, { ...previous, [source]: sessionCostUsd });
      this.total = void 0;
      return true;
    }
    const earlier = this.getEarlierBaseline(day, thread);
    const earlierBase = source === "native" ? earlier.native : higher(earlier.estimated, earlier.legacy);
    const next = { ...previous ?? {}, [source]: sessionCostUsd };
    if (earlierBase !== void 0 && sessionCostUsd + RESET_EPSILON < earlierBase) {
      next[resetsKey] = 1;
    }
    threads.set(thread, next);
    this.total = void 0;
    return true;
  }
  setCheckpoint(day, thread, incoming) {
    if (day < this.retainedFrom) return this.setBaseline(thread, day, incoming);
    let threads = this.days.get(day);
    if (!threads) {
      threads = /* @__PURE__ */ new Map();
      this.days.set(day, threads);
    }
    const previous = threads.get(thread);
    const amounts = mergeAmounts(previous, incoming);
    if (amounts === previous) return false;
    threads.set(thread, amounts);
    this.total = void 0;
    return true;
  }
  setBaseline(thread, day, incoming) {
    const previous = this.baselines.get(thread);
    let amounts;
    let lastDay;
    if (!previous) {
      amounts = advanceEarlier(void 0, incoming);
      lastDay = day;
    } else if (day > previous.lastDay) {
      amounts = advanceEarlier(previous.amounts, incoming);
      lastDay = day;
    } else if (day === previous.lastDay) {
      amounts = mergeAmounts(previous.amounts, incoming);
      lastDay = previous.lastDay;
    } else {
      amounts = advanceEarlier(incoming, previous.amounts);
      lastDay = previous.lastDay;
    }
    if (previous && amounts === previous.amounts && lastDay === previous.lastDay) return false;
    this.baselines.set(thread, { lastDay, amounts });
    this.total = void 0;
    return true;
  }
  foldHistory() {
    let changed = false;
    const oldDays = Array.from(this.days.keys()).filter((day) => day < this.retainedFrom).sort();
    for (const day of oldDays) {
      const threads = this.days.get(day);
      for (const [thread, amounts] of threads) this.setBaseline(thread, day, amounts);
      this.days.delete(day);
      changed = true;
    }
    if (changed) this.total = void 0;
    return changed;
  }
  trimInactiveBaselines() {
    if (this.baselines.size <= MAX_INACTIVE_BASELINES) return false;
    const active = /* @__PURE__ */ new Set();
    for (const threads of this.days.values()) {
      for (const thread of threads.keys()) active.add(thread);
    }
    const inactive = [...this.baselines].filter(([thread]) => !active.has(thread));
    const excess = inactive.length - MAX_INACTIVE_BASELINES;
    if (excess <= 0) return false;
    inactive.sort((a, b) => a[1].lastDay.localeCompare(b[1].lastDay) || a[0].localeCompare(b[0]));
    for (const [thread] of inactive.slice(0, excess)) this.baselines.delete(thread);
    this.total = void 0;
    return true;
  }
  compactHistory(nowMs) {
    const date = new Date(nowMs);
    date.setDate(date.getDate() - (HISTORY_DAYS - 1));
    const retainedFrom = localDateKey(date.getTime());
    if (retainedFrom <= this.retainedFrom) return;
    this.retainedFrom = retainedFrom;
    const folded = this.foldHistory();
    if (this.trimInactiveBaselines() || folded) {
      this.revision += 1;
      this.scheduleWrite();
    }
  }
  merge(text) {
    let data;
    try {
      data = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      return false;
    }
    if (!isObject(data)) return false;
    let days = data;
    if (data.version === 2) {
      const { retainedFrom, baselines } = data;
      if (typeof retainedFrom === "string" && DAY_KEY.test(retainedFrom) && retainedFrom > this.retainedFrom) {
        this.retainedFrom = retainedFrom;
        this.foldHistory();
      }
      if (isObject(baselines)) {
        for (const [thread, baseline] of Object.entries(baselines)) {
          if (!thread || !isObject(baseline) || typeof baseline.lastDay !== "string" || !DAY_KEY.test(baseline.lastDay) || baseline.lastDay >= this.retainedFrom) continue;
          const amounts = decodeCheckpoint(baseline.amounts);
          if (amounts) this.setBaseline(thread, baseline.lastDay, amounts);
        }
      }
      days = data.days;
    }
    if (!isObject(days)) return false;
    for (const [day, threads] of Object.entries(days)) {
      if (!DAY_KEY.test(day) || !isObject(threads)) continue;
      for (const [thread, value] of Object.entries(threads)) {
        const amounts = decodeCheckpoint(value);
        if (thread && amounts) this.setCheckpoint(day, thread, amounts);
      }
    }
    return true;
  }
  pendingFiles(names) {
    return names.filter((name) => name.startsWith(this.pendingPrefix) && /^\d+-[0-9a-f-]{36}\.pending$/.test(name.slice(this.pendingPrefix.length))).map((name) => join3(this.directory, name));
  }
  mergeFromDiskSync(importLegacy = false) {
    const pending = this.pendingFiles(readOptional(() => readdirSync(this.directory), []));
    for (const path2 of pending) this.merge(readOptional(() => readFileSync3(path2, "utf8"), ""));
    const current = readOptional(() => readFileSync3(this.filePath, "utf8"), void 0);
    const legacy = this.legacyImportPath;
    if (current !== void 0) {
      this.merge(current);
      this.legacyImportPath = void 0;
    } else if (importLegacy && legacy) {
      if (!this.merge(readOptional(() => readFileSync3(legacy, "utf8"), ""))) this.legacyImportPath = void 0;
    }
    this.trimInactiveBaselines();
    this.lastDiskRead = Date.now();
    return pending;
  }
  async mergeFromDisk(importLegacy = false) {
    const pending = this.pendingFiles(await readOptionalAsync(() => readdir(this.directory), []));
    const records = await Promise.all(pending.map((path2) => readOptionalAsync(() => readFile(path2, "utf8"), "")));
    for (const record2 of records) this.merge(record2);
    const current = await readOptionalAsync(() => readFile(this.filePath, "utf8"), void 0);
    const legacy = this.legacyImportPath;
    if (current !== void 0) {
      this.merge(current);
      this.legacyImportPath = void 0;
    } else if (importLegacy && legacy) {
      if (!this.merge(await readOptionalAsync(() => readFile(legacy, "utf8"), ""))) this.legacyImportPath = void 0;
    }
    this.trimInactiveBaselines();
    this.lastDiskRead = Date.now();
    return pending;
  }
  serialize() {
    const days = Object.fromEntries(Array.from(this.days, ([day, threads]) => [day, Object.fromEntries(threads)]));
    return JSON.stringify({
      version: 2,
      retainedFrom: this.retainedFrom,
      baselines: Object.fromEntries(this.baselines),
      days
    }) + "\n";
  }
  scheduleWrite() {
    if (this.writing || this.timer || !this.legacyImportPath && this.savedRevision === this.revision) return;
    this.timer = setTimeout(() => {
      this.timer = void 0;
      void this.persist();
    }, WRITE_DELAY_MS);
    this.timer.unref();
  }
  lockCandidate() {
    const owner = `owner-${process.pid}-${randomUUID()}`;
    return { owner, staging: `${this.lockPath}.${owner}.prepare` };
  }
  acquireLockSync() {
    if (existsSync(this.lockPath)) return void 0;
    const { owner, staging } = this.lockCandidate();
    mkdirSync(staging);
    try {
      writeFileSync(join3(staging, owner), "", { flag: "wx", mode: 384 });
      renameSync(staging, this.lockPath);
      return owner;
    } catch (error2) {
      quiet(() => unlinkSync(join3(staging, owner)));
      quiet(() => rmdirSync(staging));
      if (existsSync(this.lockPath)) return void 0;
      throw error2;
    }
  }
  async acquireLock() {
    if (await readOptionalAsync(() => stat(this.lockPath), void 0)) return void 0;
    const { owner, staging } = this.lockCandidate();
    await mkdir(staging);
    try {
      await writeFile(join3(staging, owner), "", { flag: "wx", mode: 384 });
      await rename(staging, this.lockPath);
      return owner;
    } catch (error2) {
      await unlink(join3(staging, owner)).catch(() => {
      });
      await rmdir(staging).catch(() => {
      });
      if (await readOptionalAsync(() => stat(this.lockPath), void 0)) return void 0;
      throw error2;
    }
  }
  async reclaimStaleLock() {
    const entries = await readdir(this.lockPath);
    if (entries.length === 0) {
      const empty = await stat(this.lockPath);
      if (Date.now() - empty.mtimeMs >= STALE_LOCK_MS) await rmdir(this.lockPath);
      return;
    }
    const owner = entries.length === 1 ? entries[0] : "";
    const match = OWNER_NAME.exec(owner);
    if (!match) return;
    const marker = join3(this.lockPath, owner);
    const observed = await stat(marker);
    if (Date.now() - observed.mtimeMs < STALE_LOCK_MS || !ownerHasExited(Number(match[1]))) return;
    const detached = `${this.lockPath}.reclaimed-${randomUUID()}`;
    await rename(marker, detached);
    try {
      await rmdir(this.lockPath);
    } finally {
      await unlink(detached).catch(() => {
      });
    }
  }
  async persist() {
    let owner;
    let temporary;
    this.writing = true;
    try {
      await mkdir(this.directory, { recursive: true });
      owner = await this.acquireLock();
      if (!owner) {
        await this.reclaimStaleLock();
        return;
      }
      const pending = await this.mergeFromDisk(true);
      if (this.savedRevision === this.revision && !this.legacyImportPath && !pending.length) return;
      const revision = this.revision;
      temporary = `${this.filePath}.${process.pid}-${randomUUID()}.tmp`;
      await writeFile(temporary, this.serialize(), { flag: "wx", mode: 384 });
      await rename(temporary, this.filePath);
      temporary = void 0;
      this.savedRevision = Math.max(this.savedRevision, revision);
      this.legacyImportPath = void 0;
      await Promise.all(pending.map((path2) => unlink(path2).catch(() => {
      })));
    } catch {
    } finally {
      if (temporary) await unlink(temporary).catch(() => {
      });
      if (owner) await unlink(join3(this.lockPath, owner)).then(() => rmdir(this.lockPath)).catch(() => {
      });
      this.writing = false;
      this.scheduleWrite();
    }
  }
};

// src/collectors/price-sync.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import { statSync as statSync3 } from "node:fs";
import { mkdir as mkdir2, rename as rename2, stat as stat2, unlink as unlink2, writeFile as writeFile2 } from "node:fs/promises";
import { dirname as dirname3 } from "node:path";
var MODELS_DEV_URL = "https://models.dev/api.json";
var LITELLM_PRICES_URL = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
var DEFAULT_SYNC_INTERVAL_MS = 12 * 60 * 60 * 1e3;
var DEFAULT_RETRY_MS = 30 * 60 * 1e3;
var DEFAULT_TIMEOUT_MS = 1e4;
var DEFAULT_MIN_MODELS = 10;
var MAX_RATE_PER_MILLION = 1e4;
var CLOCK_SKEW_TOLERANCE_MS = 6e4;
var CANONICAL_MODELS_DEV_PROVIDERS = [
  "openai",
  "anthropic",
  "google",
  "deepseek",
  "xai",
  "mistral",
  "moonshotai",
  "zhipuai",
  "minimax",
  "alibaba"
];
var LITELLM_CANONICAL_PREFIXES = [
  "openai/",
  "anthropic/",
  "gemini/",
  "deepseek/",
  "xai/",
  "mistral/",
  "moonshot/",
  "zhipuai/",
  "minimax/",
  "dashscope/"
];
var LITELLM_BARE_MODEL_RE = /^(?:gpt-|o[134](?:-|$)|chatgpt-|codex(?:-|$)|claude-|gemini-|deepseek-|grok-|mistral-|ministral-|magistral-|kimi-|glm-|minimax-|qwen)/i;
function isPlainObject2(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validRate(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_RATE_PER_MILLION;
}
function roundRate(value) {
  return Math.round(value * 1e6) / 1e6;
}
function sanitizeKey(raw) {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || /:(?:batch|free|extended)$/i.test(cleaned) || cleaned.includes("@")) return "";
  return cleaned;
}
function buildCompactEntry(input, output, cacheRead, cacheWrite) {
  if (!validRate(input) || !validRate(output)) return void 0;
  if (input === 0 && output === 0) return void 0;
  const cache = validRate(cacheRead) ? cacheRead : input;
  const entry = {
    in: roundRate(input),
    cache: roundRate(cache),
    out: roundRate(output)
  };
  if (validRate(cacheWrite)) {
    entry.cw = roundRate(cacheWrite);
  }
  return entry;
}
function parseModelsDevPrices(raw) {
  if (!isPlainObject2(raw)) return {};
  const out = {};
  for (const providerId of CANONICAL_MODELS_DEV_PROVIDERS) {
    const provider = raw[providerId];
    if (!isPlainObject2(provider) || !isPlainObject2(provider.models)) continue;
    for (const [rawModelKey, modelVal] of Object.entries(provider.models)) {
      if (!isPlainObject2(modelVal) || !isPlainObject2(modelVal.cost)) continue;
      const rawId = typeof modelVal.id === "string" && modelVal.id.trim() ? modelVal.id : rawModelKey;
      const stripped = rawId.replace(/^[a-z0-9_-]+\//i, "");
      const key = sanitizeKey(stripped);
      if (!key || out[key]) continue;
      const cost = modelVal.cost;
      const entry = buildCompactEntry(cost.input, cost.output, cost.cache_read, cost.cache_write);
      if (entry) out[key] = entry;
    }
  }
  return out;
}
function parseLiteLlmPrices(raw) {
  if (!isPlainObject2(raw)) return {};
  const out = {};
  const toPerMillion = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value * 1e6 : void 0;
  const tryRecord = (key, entryVal) => {
    if (!key || out[key] || !isPlainObject2(entryVal)) return;
    const mode = entryVal.mode;
    if (mode !== void 0 && mode !== "chat" && mode !== "responses") return;
    const entry = buildCompactEntry(
      toPerMillion(entryVal.input_cost_per_token),
      toPerMillion(entryVal.output_cost_per_token),
      toPerMillion(entryVal.cache_read_input_token_cost),
      toPerMillion(entryVal.cache_creation_input_token_cost)
    );
    if (entry) out[key] = entry;
  };
  for (const [rawKey, entryVal] of Object.entries(raw)) {
    if (rawKey.includes("/")) continue;
    const key = sanitizeKey(rawKey);
    if (key && LITELLM_BARE_MODEL_RE.test(key)) {
      tryRecord(key, entryVal);
    }
  }
  for (const [rawKey, entryVal] of Object.entries(raw)) {
    const lower = rawKey.trim().toLowerCase();
    const matchedPrefix = LITELLM_CANONICAL_PREFIXES.find((prefix) => lower.startsWith(prefix));
    if (!matchedPrefix) continue;
    const key = sanitizeKey(lower.slice(matchedPrefix.length));
    if (key && !key.includes("/")) {
      tryRecord(key, entryVal);
    }
  }
  return out;
}
async function atomicWriteJson(filePath, payload) {
  await mkdir2(dirname3(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}-${randomUUID2()}.tmp`;
  try {
    await writeFile2(tempPath, payload, { encoding: "utf8", flag: "wx", mode: 384 });
    for (let attempt = 0; ; attempt += 1) {
      try {
        await rename2(tempPath, filePath);
        return;
      } catch (error2) {
        const code = error2?.code;
        if (attempt >= 2 || code !== "EPERM" && code !== "EACCES" && code !== "EBUSY") {
          throw error2;
        }
        await new Promise((resolve4) => setTimeout(resolve4, 40 * (attempt + 1)));
      }
    }
  } catch (error2) {
    await unlink2(tempPath).catch(() => {
    });
    throw error2;
  }
}
var PriceSyncer = class {
  cachePathOption;
  intervalMs;
  retryMs;
  timeoutMs;
  minModels;
  modelsDevUrl;
  litellmUrl;
  fetchImpl;
  inFlight = false;
  nextCheckAt = 0;
  controller;
  disposed = false;
  constructor(options = {}) {
    this.cachePathOption = options.cachePath;
    this.intervalMs = options.intervalMs ?? DEFAULT_SYNC_INTERVAL_MS;
    this.retryMs = options.retryMs ?? DEFAULT_RETRY_MS;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.minModels = options.minModels ?? DEFAULT_MIN_MODELS;
    this.modelsDevUrl = options.modelsDevUrl ?? MODELS_DEV_URL;
    this.litellmUrl = options.litellmUrl ?? LITELLM_PRICES_URL;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }
  resolveCachePath() {
    return this.cachePathOption ?? getSyncedPricesPath();
  }
  /**
   * Non-blocking SWR hook called from the 1s statusline poll.
   * Never blocks rendering and coordinates across peer processes via cache file mtime.
   */
  maybeSync(config, nowMs = Date.now()) {
    if (!config.autoSyncPrices || this.disposed || this.inFlight || nowMs < this.nextCheckAt) return;
    const cachePath = this.resolveCachePath();
    try {
      const info = statSync3(cachePath, { throwIfNoEntry: false });
      if (info?.isFile()) {
        const ageMs = nowMs - info.mtimeMs;
        if (ageMs >= -CLOCK_SKEW_TOLERANCE_MS && ageMs < this.intervalMs) {
          this.nextCheckAt = info.mtimeMs + this.intervalMs;
          return;
        }
      }
    } catch {
    }
    this.inFlight = true;
    const startedRealMs = Date.now();
    const clock = () => nowMs + Math.max(0, Date.now() - startedRealMs);
    setImmediate(() => {
      void this.runBackgroundSync(clock);
    });
  }
  async syncNow(options = {}) {
    const cachePath = this.resolveCachePath();
    const nowMs = options.nowMs ?? Date.now();
    if (!options.force) {
      try {
        const info = await stat2(cachePath);
        if (info.isFile()) {
          const ageMs = nowMs - info.mtimeMs;
          if (ageMs >= -CLOCK_SKEW_TOLERANCE_MS && ageMs < this.intervalMs) {
            this.nextCheckAt = info.mtimeMs + this.intervalMs;
            return { ok: true, skipped: true, cachePath };
          }
        }
      } catch {
      }
    }
    const controller = new AbortController();
    this.controller = controller;
    const errors = [];
    try {
      const primary = await this.fetchAndParse(
        "models.dev",
        this.modelsDevUrl,
        parseModelsDevPrices,
        controller.signal
      );
      if (primary.models) {
        return await this.persistResult(cachePath, "models.dev", primary.models, nowMs);
      }
      if (primary.error) errors.push(primary.error);
      if (this.disposed || controller.signal.aborted) {
        return { ok: false, cachePath, error: "Aborted" };
      }
      const fallback = await this.fetchAndParse(
        "litellm",
        this.litellmUrl,
        parseLiteLlmPrices,
        controller.signal
      );
      if (fallback.models) {
        return await this.persistResult(cachePath, "litellm", fallback.models, nowMs);
      }
      if (fallback.error) errors.push(fallback.error);
      this.nextCheckAt = nowMs + this.retryMs;
      return { ok: false, cachePath, error: errors.join("; ") || "All price sources failed" };
    } finally {
      if (this.controller === controller) this.controller = void 0;
    }
  }
  dispose() {
    this.disposed = true;
    this.controller?.abort();
    this.controller = void 0;
  }
  async runBackgroundSync(clock) {
    try {
      if (this.disposed) return;
      const result = await this.syncNow({ force: false, nowMs: clock() });
      if (!result.ok) {
        this.nextCheckAt = clock() + this.retryMs;
      }
    } catch {
      this.nextCheckAt = clock() + this.retryMs;
    } finally {
      this.inFlight = false;
    }
  }
  async fetchAndParse(label, url, parser, parentSignal) {
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), this.timeoutMs);
    timer.unref();
    const onParentAbort = () => timeoutController.abort();
    parentSignal.addEventListener("abort", onParentAbort, { once: true });
    try {
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": "codex-cometix/2.1"
        },
        signal: timeoutController.signal
      });
      if (!response.ok) {
        return { error: `${label}: HTTP ${response.status}` };
      }
      const raw = await response.json();
      const models = parser(raw);
      const count = Object.keys(models).length;
      if (count < this.minModels) {
        return { error: `${label}: only ${count} valid models (min ${this.minModels})` };
      }
      return { models };
    } catch (error2) {
      const message = error2 instanceof Error ? error2.message : String(error2);
      return { error: `${label}: ${message}` };
    } finally {
      clearTimeout(timer);
      parentSignal.removeEventListener("abort", onParentAbort);
    }
  }
  async persistResult(cachePath, source, models, nowMs) {
    const sortedModels = Object.fromEntries(
      Object.entries(models).sort(([a], [b]) => a.localeCompare(b))
    );
    const modelCount = Object.keys(sortedModels).length;
    const doc = {
      schema: 1,
      source,
      syncedAt: new Date(nowMs).toISOString(),
      syncedAtMs: nowMs,
      modelCount,
      models: sortedModels
    };
    try {
      await atomicWriteJson(cachePath, JSON.stringify(doc, null, 2) + "\n");
      this.nextCheckAt = nowMs + this.intervalMs;
      return { ok: true, source, modelCount, cachePath };
    } catch (error2) {
      this.nextCheckAt = nowMs + this.retryMs;
      return {
        ok: false,
        cachePath,
        error: `write failed: ${error2 instanceof Error ? error2.message : String(error2)}`
      };
    }
  }
};

// src/collectors/session-tracker.ts
var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
var DAY_MS = 24 * 60 * 60 * 1e3;
var THREAD_IDLE_MS = 2 * 60 * 60 * 1e3;
var MAX_THREADS = 128;
function clamp(value, max) {
  return Math.min(max, Math.max(0, value));
}
function counter(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}
function formatResetTime(resetsAtSec, nowMs) {
  const date = new Date(resetsAtSec * 1e3);
  if (Number.isNaN(date.getTime())) return "";
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  const time = `${hour}:${minute}`;
  return Math.abs(date.getTime() - nowMs) <= DAY_MS ? time : `${WEEKDAYS[date.getDay()]} ${time}`;
}
function computeElapsedPct(windowMinutes, resetsAtSec, nowMs) {
  const windowSec = (windowMinutes ?? 0) * 60;
  if (!Number.isFinite(windowSec) || windowSec <= 0 || resetsAtSec === null || !Number.isFinite(resetsAtSec) || !Number.isFinite(nowMs)) {
    return null;
  }
  const elapsedSec = windowSec - (resetsAtSec - nowMs / 1e3);
  return clamp(elapsedSec / windowSec, 1) * 100;
}
function paceDelta(usedPct, elapsedPct) {
  return elapsedPct === null || !Number.isFinite(usedPct) ? null : Math.round(usedPct - elapsedPct) || 0;
}
function quotaWindows(snapshot, nowMs) {
  const metrics = [];
  for (const window of [snapshot?.primary_limit, snapshot?.secondary_limit]) {
    if (!window) continue;
    const usedPct = counter(window.used_percent);
    if (usedPct === null) continue;
    const minutes = window.window_minutes;
    const label = minutes === 300 ? "5h" : minutes === 10080 ? "7d" : null;
    if (label === null || minutes === null || metrics.some((metric) => metric.label === label)) continue;
    const resetsAt = counter(window.resets_at);
    const expired = resetsAt !== null && resetsAt * 1e3 <= nowMs;
    const resetText = expired || resetsAt === null ? null : formatResetTime(resetsAt, nowMs) || null;
    const elapsedPct = computeElapsedPct(minutes, resetsAt, nowMs);
    metrics.push({
      label,
      usedPct,
      remainingPct: Math.max(0, 100 - usedPct),
      elapsedPct,
      expired,
      windowMinutes: minutes,
      resetsAt,
      resetText,
      paceDeltaPct: expired ? null : paceDelta(usedPct, elapsedPct)
    });
  }
  if (metrics[0]?.label === "7d" && metrics.length === 2) metrics.reverse();
  return metrics;
}
function computeQuotaMetrics(snapshots, nowMs = Date.now()) {
  if (!Array.isArray(snapshots)) return [];
  let fallback = [];
  for (const snapshot of snapshots) {
    if (fallback.length && snapshot?.limit_id !== "codex") continue;
    const metrics = quotaWindows(snapshot, nowMs);
    if (!metrics.length) continue;
    if (snapshot.limit_id === "codex") return metrics;
    fallback = metrics;
  }
  return fallback;
}
var SessionTracker = class {
  git;
  ledger;
  modelsRegistry;
  priceSyncer;
  threads = /* @__PURE__ */ new Map();
  constructor(options = {}) {
    this.git = options.git ?? new GitCollector();
    this.ledger = options.ledger ?? new CostLedger();
    this.modelsRegistry = options.modelsRegistry ?? new LocalModelsRegistry();
    this.priceSyncer = options.priceSyncer;
  }
  buildRenderContext(state, config, nowMs = Date.now()) {
    const thread = state.thread;
    const threadId = typeof thread?.id === "string" ? thread.id : "";
    const metrics = this.observeThread(threadId, nowMs);
    const usage = thread?.usage?.total;
    const nativeCost = counter(thread?.usage?.cost?.total_cost_usd);
    if (nativeCost === null && (config.modules.cost || config.modules.todayCost)) {
      this.priceSyncer?.maybeSync(config, nowMs);
    }
    const { model, price } = this.modelsRegistry.resolveForRender(
      thread?.model?.id,
      thread?.model?.display_name,
      nativeCost === null && usage ? { overrides: config.pricingOverrides, nowMs } : void 0
    );
    const sessionUsd = nativeCost ?? estimateTokenCostUsd(usage, price);
    const estimated = sessionUsd !== null && nativeCost === null;
    if (sessionUsd !== null) this.ledger.record(threadId, sessionUsd, estimated ? "estimated" : "native", nowMs);
    const today = this.ledger.getTodaySummary(nowMs);
    const context = thread?.usage?.context;
    const usedTokens = counter(context?.used_tokens);
    const windowSize = counter(context?.context_window_size) || counter(model?.contextWindow) || null;
    const tokenPct = windowSize && usedTokens !== null ? usedTokens / windowSize * 100 : null;
    const reportedPct = context?.used_percentage;
    const pct = typeof reportedPct === "number" && Number.isFinite(reportedPct) ? reportedPct : tokenPct;
    const usedPct = pct === null ? null : clamp(pct, 100);
    const totalInputTokens = counter(usage?.total_input_tokens) ?? 0;
    const cachedTokens = counter(usage?.cache_read_input_tokens) ?? 0;
    const hitPct = totalInputTokens > 0 ? Math.round(clamp(cachedTokens / totalInputTokens * 100, 100)) : null;
    const runState = thread?.agent?.state;
    if (metrics) {
      const active = runState === "working" || runState === "thinking";
      metrics.turnStartedAt = active ? metrics.turnStartedAt ?? nowMs : null;
    }
    const turnStartedAt = metrics?.turnStartedAt ?? null;
    return {
      state,
      config,
      nowMs,
      git: config.modules.git ? this.git.get(thread?.workspace?.cwd, nowMs) : null,
      context: {
        usedPct,
        remainingPct: usedPct === null ? null : 100 - usedPct,
        usedTokens,
        windowSize
      },
      cache: { hitPct, cachedTokens, totalInputTokens },
      quotas: computeQuotaMetrics(state.account?.rate_limits, nowMs),
      cost: { sessionUsd, todayUsd: today.cost > 0 ? today.cost : null, estimated, todayEstimated: today.estimated },
      timing: {
        turnElapsedSec: turnStartedAt === null ? null : Math.max(0, nowMs - turnStartedAt) / 1e3,
        sessionElapsedSec: metrics ? Math.max(0, nowMs - metrics.startedAt) / 1e3 : 0
      }
    };
  }
  observeThread(threadId, nowMs) {
    for (const [id, metrics2] of this.threads) {
      if (nowMs - metrics2.lastSeenAt >= THREAD_IDLE_MS) this.threads.delete(id);
    }
    if (!threadId) return void 0;
    const metrics = this.threads.get(threadId) ?? { startedAt: nowMs, turnStartedAt: null, lastSeenAt: nowMs };
    metrics.lastSeenAt = nowMs;
    this.threads.delete(threadId);
    this.threads.set(threadId, metrics);
    if (this.threads.size > MAX_THREADS) this.threads.delete(this.threads.keys().next().value);
    return metrics;
  }
  dispose() {
    this.git.dispose();
    this.priceSyncer?.dispose();
    this.ledger.flushSync();
    this.threads.clear();
  }
};

// src/design/glyphs.ts
var NERD_GAUGE = [
  "\u{F0A9E}",
  "\u{F0A9F}",
  "\u{F0AA0}",
  "\u{F0AA1}",
  "\u{F0AA2}",
  "\u{F0AA3}",
  "\u{F0AA4}",
  "\u{F0AA5}"
];
var UNICODE_GAUGE = ["\u25CB", "\u25D4", "\u25D1", "\u25D5", "\u25CF"];
var GLYPH_SETS = {
  nerd: {
    mode: "nerd",
    sep: "\u2502",
    dot: "\xB7",
    model: "\u2726",
    // Fallback sparkle for non-celestial models
    modelIcons: {
      default: "\u2726",
      sol: "\u{F0599}",
      // md-white_balance_sunny (Sol = Sun, verified 8 contours, 1.21x in MapleMono NF CN)
      luna: "\u{F0594}",
      // md-weather_night (Luna = Moon, verified 4 contours, 1.36x)
      terra: "\u{F01E7}",
      // md-earth (Terra = Earth, verified 3 contours, 1.39x)
      astra: "\u{F0674}"
      // md-creation (Astra = Stars/sparkles, verified 3 contours, 1.53x)
    },
    dir: "\u{F024B}",
    // md-folder (CCometixLine & Maple Mono NF CN verified)
    git: "\u{F02A2}",
    // md-git (CCometixLine & Maple Mono NF CN verified)
    cache: "\uF1C0",
    // fa-database (CCometixLine & agy-zh-pack)
    cost: "\u{F0114}",
    // md-cash (verified 3 contours, 1.25x in MapleMono NF CN Regular+Bold, zero overlap)
    today: "\uF073",
    // fa-calendar (CCometixLine & agy-zh-pack calendar_month)
    timer: "\uF251",
    // fa-hourglass-start (matches agy-zh-pack hourglass_top, 1.15x)
    quota5h: "\u{F0954}",
    // md-clock (Material clock matching agy-zh-pack schedule, 1.39x)
    quota7d: "\uF073",
    // fa-calendar (matches agy-zh-pack event)
    ahead: "\u2191",
    behind: "\u2193",
    dirty: "*",
    barFull: "\u2588",
    barEmpty: "\u2591",
    thinFull: "\u2501",
    thinEmpty: "\u2500",
    shapeFull: "\u25B0",
    shapeEmpty: "\u25B1",
    paceUpper: "\u2580",
    paceLower: "\u2584",
    paceEmpty: "\u2500",
    paceFast: "\u2191",
    paceSlow: "\u2193",
    warnIcon: "\u26A0",
    pillLeft: "\uE0B6",
    pillRight: "\uE0B4",
    powerlineRight: "\uE0B0",
    powerlineRightThin: "\uE0B1",
    powerlineLeft: "\uE0B2",
    powerlineLeftThin: "\uE0B3",
    runState: {
      starting: "\u2026",
      ready: "\u25CF",
      working: "\u25CF",
      waiting: "\u25CC",
      thinking: "\u25CF"
    },
    gaugeSteps: NERD_GAUGE
  },
  unicode: {
    mode: "unicode",
    sep: "\u2502",
    dot: "\xB7",
    model: "\u2726",
    modelIcons: {
      default: "\u2726",
      sol: "\u2600",
      luna: "\u263D",
      terra: "\u2641",
      astra: "\u2726"
    },
    dir: "\u25A3",
    git: "\u2387",
    cache: "\u224B",
    cost: "$",
    today: "\u25A6",
    timer: "\u29D7",
    quota5h: "\u25F7",
    quota7d: "\u25A4",
    ahead: "\u2191",
    behind: "\u2193",
    dirty: "*",
    barFull: "\u2588",
    barEmpty: "\u2591",
    thinFull: "\u2501",
    thinEmpty: "\u2500",
    shapeFull: "\u25B0",
    shapeEmpty: "\u25B1",
    paceUpper: "\u2580",
    paceLower: "\u2584",
    paceEmpty: "\u2500",
    paceFast: "\u2191",
    paceSlow: "\u2193",
    warnIcon: "\u26A0",
    pillLeft: "",
    pillRight: "",
    powerlineRight: "",
    powerlineRightThin: "",
    powerlineLeft: "",
    powerlineLeftThin: "",
    runState: {
      starting: "\u2026",
      ready: "\u25CF",
      working: "\u25CF",
      waiting: "\u25CC",
      thinking: "\u25CF"
    },
    gaugeSteps: UNICODE_GAUGE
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
      astra: ""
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
      thinking: "~"
    },
    gaugeSteps: []
  }
};
function getGlyphs(mode) {
  return GLYPH_SETS[mode] ?? GLYPH_SETS.nerd;
}
function pickModelIcon(modelId, displayName, glyphs) {
  const probe = `${modelId ?? ""} ${displayName ?? ""}`.toLowerCase();
  if (/(?:^|[^a-z])sol(?:$|[^a-z])/.test(probe)) return glyphs.modelIcons.sol;
  if (/(?:^|[^a-z])luna(?:$|[^a-z])/.test(probe)) return glyphs.modelIcons.luna;
  if (/(?:^|[^a-z])terra(?:$|[^a-z])/.test(probe)) return glyphs.modelIcons.terra;
  if (/(?:^|[^a-z])astra(?:$|[^a-z])/.test(probe)) return glyphs.modelIcons.astra;
  return glyphs.modelIcons.default;
}
function pickGaugeGlyph(percent, glyphs) {
  const steps = glyphs.gaugeSteps;
  if (steps.length === 0) return null;
  const clamped = Math.min(100, Math.max(0, percent));
  const idx = Math.min(steps.length - 1, Math.floor(clamped / 100 * steps.length));
  return steps[idx];
}

// src/design/palettes.ts
function fromAgyVars(id, label, light, v, overrides) {
  return {
    id,
    label,
    light,
    good: v[8],
    warn: v[6],
    crit: v[7],
    accent: v[12],
    muted: v[9],
    separator: v[13],
    cellOff: v[14],
    ink: v[15],
    surface: v[16],
    onFill: v[17],
    categories: {
      identity: v[0],
      workspace: overrides?.workspace ?? v[4],
      vcs: overrides?.vcs ?? v[12],
      context: v[1],
      cache: v[2],
      timing: v[3],
      quota: v[5],
      cost: v[11],
      today: overrides?.today ?? v[11],
      run: v[8],
      system: v[9],
      custom: v[12]
    }
  };
}
var PALETTES2 = {
  // 1. Cometix (default)
  cometix: fromAgyVars(
    "cometix",
    "Cometix",
    false,
    [
      "#b4befe",
      "#cba6f7",
      "#89dceb",
      "#f2cdcd",
      "#94e2d5",
      "#fab387",
      "#f9e2af",
      "#fd94b1",
      "#a6e3a1",
      "#7f849c",
      "#f9e2af",
      "#fd94b1",
      "#89b4fa",
      "#585b70",
      "#45475a",
      "#cdd6f4",
      "#1e1e2e",
      "#1e1e2e"
    ],
    { vcs: "#74c7ec", today: "#f5c2e7" }
  ),
  "cometix-light": fromAgyVars(
    "cometix-light",
    "Cometix Light",
    true,
    [
      "#5c64d6",
      "#8839ef",
      "#1b8fbf",
      "#c4566a",
      "#158a90",
      "#e0620d",
      "#c9800f",
      "#d20f39",
      "#40a02b",
      "#8c8fa1",
      "#df8e1d",
      "#d20f39",
      "#1e66f5",
      "#c9c6bc",
      "#e6e2d8",
      "#4c4f69",
      "#fffefb",
      "#ffffff"
    ],
    { today: "#c03d8e" }
  ),
  // 2. Catppuccin (Mocha / Latte)
  "catppuccin-mocha": fromAgyVars(
    "catppuccin-mocha",
    "Catppuccin Mocha",
    false,
    [
      "#b4befe",
      "#cba6f7",
      "#89dceb",
      "#eba0ac",
      "#94e2d5",
      "#fab387",
      "#f9e2af",
      "#fd94b1",
      "#a6e3a1",
      "#7f849c",
      "#f9e2af",
      "#f5c2e7",
      "#89b4fa",
      "#585b70",
      "#45475a",
      "#cdd6f4",
      "#1e1e2e",
      "#1e1e2e"
    ],
    { vcs: "#74c7ec" }
  ),
  "catppuccin-latte": fromAgyVars(
    "catppuccin-latte",
    "Catppuccin Latte",
    true,
    [
      "#7287fd",
      "#8839ef",
      "#04a5e5",
      "#e64553",
      "#179299",
      "#fe640b",
      "#df8e1d",
      "#d20f39",
      "#40a02b",
      "#8c8fa1",
      "#df8e1d",
      "#ea76cb",
      "#1e66f5",
      "#bcc0cc",
      "#ccd0da",
      "#4c4f69",
      "#eff1f5",
      "#ffffff"
    ],
    { vcs: "#209fb5" }
  ),
  // 3. Tokyo Night (Night / Day)
  "tokyo-night": fromAgyVars(
    "tokyo-night",
    "Tokyo Night",
    false,
    [
      "#8eb3ff",
      "#c4a4ff",
      "#7dcfff",
      "#73daca",
      "#1abc9c",
      "#ff9e64",
      "#e0af68",
      "#ff968f",
      "#a8d974",
      "#737aa2",
      "#e0af68",
      "#ff94a5",
      "#2ac3de",
      "#3b4261",
      "#292e42",
      "#c0caf5",
      "#1a1b26",
      "#1a1b26"
    ],
    { workspace: "#a8d974", vcs: "#7dcfff" }
  ),
  "tokyo-night-day": fromAgyVars(
    "tokyo-night-day",
    "Tokyo Night Day",
    true,
    [
      "#2e7de9",
      "#9854f1",
      "#007197",
      "#387068",
      "#118c74",
      "#b15c00",
      "#8c6c3e",
      "#c64343",
      "#587539",
      "#848cb5",
      "#8c6c3e",
      "#f52a65",
      "#188092",
      "#a8aecb",
      "#c4c8da",
      "#3760bf",
      "#e1e2e7",
      "#ffffff"
    ]
  ),
  // 4. Rosé Pine (Main / Dawn)
  "rose-pine": fromAgyVars(
    "rose-pine",
    "Ros\xE9 Pine",
    false,
    [
      "#c4a7e7",
      "#ebbcba",
      "#9ccfd8",
      "#9ccfd8",
      "#9ccfd8",
      "#f6c177",
      "#f6c177",
      "#ff93ae",
      "#9ccfd8",
      "#908caa",
      "#f6c177",
      "#ff93ae",
      "#c4a7e7",
      "#6e6a86",
      "#524f67",
      "#e0def4",
      "#191724",
      "#191724"
    ],
    { vcs: "#9ccfd8" }
  ),
  "rose-pine-dawn": fromAgyVars(
    "rose-pine-dawn",
    "Ros\xE9 Pine Dawn",
    true,
    [
      "#907aa9",
      "#d7827e",
      "#56949f",
      "#286983",
      "#56949f",
      "#ea9d34",
      "#ea9d34",
      "#b4637a",
      "#286983",
      "#797593",
      "#ea9d34",
      "#b4637a",
      "#286983",
      "#cecacd",
      "#dfdad9",
      "#575279",
      "#faf4ed",
      "#fffaf3"
    ]
  ),
  // 5. Gruvbox (Dark / Light)
  "gruvbox-dark": fromAgyVars(
    "gruvbox-dark",
    "Gruvbox Dark",
    false,
    [
      "#95bbb5",
      "#ec9db2",
      "#a5d892",
      "#fabd2f",
      "#a5d892",
      "#ff9a59",
      "#fabd2f",
      "#ff9786",
      "#b8bb26",
      "#a89984",
      "#fabd2f",
      "#ff9786",
      "#95bbb5",
      "#504945",
      "#3c3836",
      "#ebdbb2",
      "#282828",
      "#282828"
    ],
    { workspace: "#b8bb26", vcs: "#a5d892" }
  ),
  "gruvbox-light": fromAgyVars(
    "gruvbox-light",
    "Gruvbox Light",
    true,
    [
      "#076678",
      "#8f3f71",
      "#427b58",
      "#b57614",
      "#427b58",
      "#af3a03",
      "#b57614",
      "#9d0006",
      "#79740e",
      "#928374",
      "#b57614",
      "#9d0006",
      "#076678",
      "#d5c4a1",
      "#ebdbb2",
      "#3c3836",
      "#fbf1c7",
      "#fbf1c7"
    ]
  ),
  // 6. Nord (Dark / Light)
  nord: fromAgyVars(
    "nord",
    "Nord",
    false,
    [
      "#96b7d8",
      "#cfa8c7",
      "#88c0d0",
      "#8fbcbb",
      "#8fbcbb",
      "#eca189",
      "#ebcb8b",
      "#fb979e",
      "#b7d3a0",
      "#7b88a1",
      "#ebcb8b",
      "#fb979e",
      "#88c0d0",
      "#4c566a",
      "#434c5e",
      "#d8dee9",
      "#2e3440",
      "#2e3440"
    ],
    { workspace: "#b7d3a0", vcs: "#88c0d0" }
  ),
  "nord-light": fromAgyVars(
    "nord-light",
    "Nord Light",
    true,
    [
      "#5e81ac",
      "#997c97",
      "#648896",
      "#68868a",
      "#68868a",
      "#b87b69",
      "#9f8f6d",
      "#bf616a",
      "#7a8e71",
      "#7b88a1",
      "#9f8f6d",
      "#b05c66",
      "#5e81ac",
      "#d8dee9",
      "#e5e9f0",
      "#2e3440",
      "#eceff4",
      "#ffffff"
    ]
  ),
  // 7. Dracula (Dracula / Alucard)
  dracula: fromAgyVars(
    "dracula",
    "Dracula",
    false,
    [
      "#c7a2ff",
      "#ff8ecd",
      "#8be9fd",
      "#c7a2ff",
      "#8be9fd",
      "#ffb86c",
      "#e6ee81",
      "#ff968f",
      "#6de890",
      "#6272a4",
      "#e6ee81",
      "#e6ee81",
      "#c7a2ff",
      "#44475a",
      "#44475a",
      "#f8f8f2",
      "#282a36",
      "#282a36"
    ],
    { workspace: "#6de890", vcs: "#8be9fd" }
  ),
  "dracula-light": fromAgyVars(
    "dracula-light",
    "Dracula Light",
    true,
    [
      "#644ac9",
      "#a3144d",
      "#036a96",
      "#644ac9",
      "#036a96",
      "#a34d14",
      "#846e15",
      "#cb3a2a",
      "#14710a",
      "#6c664b",
      "#846e15",
      "#846e15",
      "#644ac9",
      "#cfcfde",
      "#ece7d2",
      "#1f1f1f",
      "#fffbeb",
      "#fffbeb"
    ]
  ),
  // 8. Mono (Dark / Light — grayscale until warn/crit)
  "mono-dark": fromAgyVars(
    "mono-dark",
    "Mono Dark",
    false,
    [
      "#d4d6da",
      "#bfc2c7",
      "#b1b4ba",
      "#bfc2c7",
      "#b1b4ba",
      "#c9ccd1",
      "#f9e2af",
      "#fd94b1",
      "#bfc2c7",
      "#7d8086",
      "#b1b4ba",
      "#d4d6da",
      "#e6e8eb",
      "#4a4d53",
      "#3a3d42",
      "#d4d6da",
      "#1f2023",
      "#1f2023"
    ]
  ),
  "mono-light": fromAgyVars(
    "mono-light",
    "Mono Light",
    true,
    [
      "#3f4248",
      "#55585e",
      "#6b6e74",
      "#55585e",
      "#6b6e74",
      "#4a4d53",
      "#b8790e",
      "#c4223b",
      "#55585e",
      "#8b8e94",
      "#6b6e74",
      "#3f4248",
      "#2f3237",
      "#cfcfd2",
      "#e4e4e7",
      "#3f4248",
      "#ffffff",
      "#ffffff"
    ]
  ),
  // 9. Terminal ANSI Semantic (CCometixLine classic fallback)
  terminal: {
    id: "terminal",
    label: "Terminal ANSI",
    light: false,
    good: "green",
    warn: "yellow",
    crit: "red",
    accent: "accent",
    muted: "status-metadata",
    separator: "status-metadata",
    cellOff: "status-metadata",
    ink: "primary",
    surface: "surface",
    onFill: "black",
    categories: {
      identity: "cyan",
      workspace: "green",
      vcs: "blue",
      context: "magenta",
      quota: "yellow",
      cost: "red",
      today: "yellow",
      cache: "cyan",
      timing: "magenta",
      run: "green",
      system: "status-metadata",
      custom: "accent"
    }
  }
};
var DARK_PALETTE_IDS = [
  "cometix",
  "catppuccin-mocha",
  "tokyo-night",
  "rose-pine",
  "gruvbox-dark",
  "nord",
  "dracula",
  "mono-dark",
  "terminal"
];
var LIGHT_PALETTE_IDS = [
  "cometix-light",
  "catppuccin-latte",
  "tokyo-night-day",
  "rose-pine-dawn",
  "gruvbox-light",
  "nord-light",
  "dracula-light",
  "mono-light"
];
var PALETTE_IDS = [
  ...DARK_PALETTE_IDS,
  ...LIGHT_PALETTE_IDS
];
function getPalette(id) {
  return PALETTES2[id] ?? PALETTES2.cometix;
}
var DARK_SHADER_BACKDROP = "#0e221a";
function isHexColor(color) {
  return typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color);
}
function hexToRgb(color) {
  return [
    Number.parseInt(color.slice(1, 3), 16),
    Number.parseInt(color.slice(3, 5), 16),
    Number.parseInt(color.slice(5, 7), 16)
  ];
}
function mixColor(from, to, t) {
  if (!isHexColor(from) || !isHexColor(to)) return void 0;
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  const clamped = Math.min(1, Math.max(0, t));
  const out = a.map((v, i) => Math.round(v + (b[i] - v) * clamped).toString(16).padStart(2, "0"));
  return `#${out.join("")}`;
}
function srgbToLinear(byte) {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function relativeLuminance(color) {
  const [r, g, b] = hexToRgb(color).map(srgbToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function apcaContrast(fg, bg) {
  if (!isHexColor(fg) || !isHexColor(bg)) return null;
  const apcaY = (c) => {
    const [r, g, b] = hexToRgb(c);
    const y = 0.2126729 * (r / 255) ** 2.4 + 0.7151522 * (g / 255) ** 2.4 + 0.072175 * (b / 255) ** 2.4;
    return y < 0.022 ? y + (0.022 - y) ** 1.414 : y;
  };
  const yt = apcaY(fg);
  const yb = apcaY(bg);
  if (Math.abs(yb - yt) < 5e-4) return 0;
  if (yb > yt) {
    const sapc2 = (yb ** 0.56 - yt ** 0.57) * 1.14;
    return sapc2 < 0.1 ? 0 : (sapc2 - 0.027) * 100;
  }
  const sapc = (yb ** 0.65 - yt ** 0.62) * 1.14;
  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
}
function hexToOklab(color) {
  const [r, g, b] = hexToRgb(color).map(srgbToLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}
function oklabDistance(a, b) {
  if (!isHexColor(a) || !isHexColor(b)) return null;
  const [l1, a1, b1] = hexToOklab(a);
  const [l2, a2, b2] = hexToOklab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}
function calibrateContrast(seed, backdrop, high, low, minLc, maxLc) {
  if (!isHexColor(seed) || !isHexColor(backdrop)) return seed;
  const cur = Math.abs(apcaContrast(seed, backdrop) ?? 0);
  if (cur >= minLc && cur <= maxLc) return seed;
  const target = (minLc + maxLc) / 2;
  const toward = cur < minLc ? high : low;
  if (!isHexColor(toward)) return seed;
  let lo = 0;
  let hi = 1;
  let best = seed;
  let bestErr = Math.abs(cur - target);
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const cand = mixColor(seed, toward, mid);
    if (!cand) break;
    const lc = Math.abs(apcaContrast(cand, backdrop) ?? 0);
    const err = Math.abs(lc - target);
    if (err < bestErr) {
      bestErr = err;
      best = cand;
    }
    if (cur < minLc && lc < target || cur > maxLc && lc > target) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return best;
}
function contrastRatio(fg, bg) {
  if (!isHexColor(fg) || !isHexColor(bg)) return null;
  const l1 = relativeLuminance(fg) + 0.05;
  const l2 = relativeLuminance(bg) + 0.05;
  return l1 > l2 ? l1 / l2 : l2 / l1;
}
function ensureReadable(fg, bg, minLc = 55) {
  if (!bg) return fg;
  if (!isHexColor(fg) || !isHexColor(bg)) {
    if (fg === bg) return bg === "black" || bg === "surface" ? "white" : "black";
    return fg;
  }
  const ok = (cand) => {
    const lc = Math.abs(apcaContrast(cand, bg) ?? 0);
    const ratio = contrastRatio(cand, bg) ?? 0;
    return lc >= minLc && ratio >= 4.5;
  };
  if (ok(fg)) return fg;
  const darkLc = Math.abs(apcaContrast("#000000", bg) ?? 0);
  const lightLc = Math.abs(apcaContrast("#ffffff", bg) ?? 0);
  const darkWcag = contrastRatio("#000000", bg) ?? 0;
  const lightWcag = contrastRatio("#ffffff", bg) ?? 0;
  const fgIsDark = relativeLuminance(fg) < relativeLuminance(bg);
  let target;
  if (fgIsDark && darkLc >= minLc && darkWcag >= 4.5) {
    target = "#000000";
  } else if (!fgIsDark && lightLc >= minLc && lightWcag >= 4.5) {
    target = "#ffffff";
  } else {
    target = darkLc >= lightLc ? "#000000" : "#ffffff";
  }
  for (let step = 1; step <= 12; step++) {
    const candidate = mixColor(fg, target, step / 12);
    if (ok(candidate)) return candidate;
  }
  return target;
}

// src/design/painter.ts
function severityFromPct(usedPct) {
  if (usedPct >= 90) return "crit";
  if (usedPct >= 70) return "warn";
  return "normal";
}
function needsWhitespacePreserve(text) {
  return /^ | $|  |\t/.test(text);
}
function makeSpan(text, color, strong = false) {
  const preserve = needsWhitespacePreserve(text);
  const props = {};
  if (color) props.color = color;
  if (strong) props.weight = "bold";
  if (preserve) props.preserveWhitespace = true;
  return Object.keys(props).length > 0 ? { type: "text", props, children: [text] } : { type: "text", children: [text] };
}
function makeSpace(count = 1) {
  return {
    type: "text",
    props: { preserveWhitespace: true },
    children: [" ".repeat(count)]
  };
}
function makeSurface(background, children) {
  return {
    type: "row",
    props: { gap: 0, background },
    children
  };
}
function resolveEffectiveSkin(skin, glyphs) {
  if (glyphs !== "nerd" && (skin === "pill" || skin === "powerline")) {
    return "bracket";
  }
  return skin;
}
function paintMetricPieces(item, theme, glyphSet, segmentBg) {
  const p = theme.palette;
  const baseColor = p.categories[item.category];
  const hue = item.severity === "normal" ? baseColor : p[item.severity];
  const isPowerlineFill = theme.skin === "powerline" && segmentBg !== void 0;
  const fg = isPowerlineFill ? ensureReadable(p.onFill, segmentBg, 55) : ensureReadable(hue, segmentBg, 52);
  let track;
  let elapsedTone;
  let quiet2;
  let dotColor;
  if (segmentBg && isHexColor(segmentBg) && isHexColor(fg)) {
    const fgLc = Math.abs(apcaContrast(fg, segmentBg) ?? 65);
    const mutedHi = Math.min(56, Math.max(46, fgLc - 9));
    const mutedLo = Math.max(42, mutedHi - 6);
    const mutedSeed = mixColor(segmentBg, isPowerlineFill ? fg : p.ink, 0.72) ?? fg;
    quiet2 = calibrateContrast(mutedSeed, segmentBg, fg, segmentBg, mutedLo, mutedHi);
    dotColor = calibrateContrast(
      mixColor(segmentBg, quiet2, 0.78) ?? quiet2,
      segmentBg,
      fg,
      segmentBg,
      Math.max(32, mutedLo - 8),
      Math.max(38, mutedHi - 10)
    );
    track = calibrateContrast(
      mixColor(segmentBg, fg, 0.42) ?? fg,
      segmentBg,
      fg,
      segmentBg,
      28,
      34
    );
    const elapsedLo = Math.min(40, Math.max(35, fgLc - 20));
    const elapsedHi = Math.min(46, Math.max(41, fgLc - 12));
    elapsedTone = calibrateContrast(
      mixColor(segmentBg, fg, 0.6) ?? fg,
      segmentBg,
      fg,
      segmentBg,
      elapsedLo,
      elapsedHi
    );
  } else if (segmentBg) {
    track = p.muted;
    elapsedTone = p.muted;
    quiet2 = fg;
    dotColor = fg;
  } else if (!p.light && isHexColor(p.ink) && isHexColor(p.surface)) {
    const fgLc = Math.abs(apcaContrast(fg, DARK_SHADER_BACKDROP) ?? 62);
    const mutedHi = Math.min(52, Math.max(44, fgLc - 8));
    const mutedLo = Math.max(42, mutedHi - 4);
    quiet2 = calibrateContrast(p.muted, DARK_SHADER_BACKDROP, p.ink, p.surface, mutedLo, mutedHi);
    dotColor = calibrateContrast(p.muted, DARK_SHADER_BACKDROP, p.ink, p.surface, 36, 40);
    track = calibrateContrast(p.cellOff, DARK_SHADER_BACKDROP, p.ink, p.surface, 30, 35);
    elapsedTone = calibrateContrast(p.muted, DARK_SHADER_BACKDROP, p.ink, p.surface, 40, 44);
  } else {
    track = p.cellOff;
    elapsedTone = p.muted;
    quiet2 = p.muted;
    dotColor = p.muted;
  }
  const roleColor = {
    Icon: isPowerlineFill ? fg : ensureReadable(hue, segmentBg, 52),
    Text: fg,
    Strong: fg,
    Empty: track,
    Muted: quiet2,
    Sep: dotColor,
    Good: isPowerlineFill ? fg : ensureReadable(p.good, segmentBg, 52),
    Warn: isPowerlineFill ? fg : ensureReadable(p.warn, segmentBg, 52),
    Bad: isPowerlineFill ? fg : ensureReadable(p.crit, segmentBg, 52)
  };
  const elements = [];
  const runs = [];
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
          children: [span]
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
    let run;
    if (part.role === "Pace") {
      if (part.cells <= 0) continue;
      const isAscii = theme.glyphs === "ascii";
      if (isAscii) {
        const ch = part.used ? glyphSet.paceUpper : part.elapsed ? glyphSet.paceLower : glyphSet.paceEmpty;
        run = {
          text: ch.repeat(part.cells),
          fg: part.used ? fg : part.elapsed ? elapsedTone : track,
          bg: segmentBg
        };
      } else if (part.used && part.elapsed) {
        run = {
          text: glyphSet.paceUpper.repeat(part.cells),
          fg,
          bg: elapsedTone
        };
      } else if (part.used) {
        run = {
          text: glyphSet.paceUpper.repeat(part.cells),
          fg
        };
      } else if (part.elapsed) {
        run = {
          text: glyphSet.paceLower.repeat(part.cells),
          fg: elapsedTone
        };
      } else {
        run = {
          text: glyphSet.paceEmpty.repeat(part.cells),
          fg: track
        };
      }
    } else {
      if (!part.text) continue;
      const insetBg = part.inset && segmentBg ? track : void 0;
      const resolvedFg = part.role === "Fill" ? isPowerlineFill ? fg : ensureReadable(part.severity === "normal" ? baseColor : p[part.severity], insetBg ?? segmentBg, 52) : roleColor[part.role];
      run = {
        text: part.text,
        fg: insetBg && part.role === "Empty" ? insetBg : resolvedFg,
        bg: insetBg,
        strong: part.role === "Strong",
        href: part.role === "Fill" ? void 0 : part.href,
        title: part.role === "Fill" ? void 0 : part.title
      };
    }
    const prev = runs.at(-1);
    if (prev && prev.fg === run.fg && prev.bg === run.bg && prev.strong === run.strong && prev.href === run.href && prev.title === run.title) {
      prev.text += run.text;
    } else {
      runs.push(run);
    }
  }
  flushRuns();
  return elements;
}
function segmentBgFor(item, theme, previousBg) {
  if (item.category === "custom" || item.category === "system") return void 0;
  if (theme.skin !== "pill" && theme.skin !== "powerline") return void 0;
  const p = theme.palette;
  const accent = item.severity === "normal" ? p.categories[item.category] : p[item.severity];
  if (theme.skin === "powerline") {
    return separatePowerlineBg(accent, previousBg, p);
  }
  if (isHexColor(p.surface) && isHexColor(accent)) {
    return mixColor(p.surface, accent, p.light ? 0.16 : 0.24) ?? p.surface;
  }
  return "surface";
}
function separatePowerlineBg(bg, previousBg, p) {
  if (!previousBg || !isHexColor(bg) || !isHexColor(previousBg)) return bg;
  const dist = oklabDistance(previousBg, bg);
  if (dist === null || dist >= 0.068) return bg;
  const directions = p.light ? [p.surface, p.ink] : [p.surface, p.ink];
  let bestFallback = bg;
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
function isPowerlineTooClose(a, b) {
  if (a === b) return true;
  if (isHexColor(a) && isHexColor(b)) {
    return (oklabDistance(a, b) ?? 1) < 0.055;
  }
  return false;
}
function powerlineThinEdge(glyph, bg, p) {
  const ink = ensureReadable(p.onFill, bg, 55);
  const subtleEdge = isHexColor(bg) && isHexColor(ink) ? calibrateContrast(mixColor(bg, ink, 0.6) ?? ink, bg, ink, bg, 38, 46) : ink;
  return makeSurface(bg, [makeSpan(glyph, subtleEdge)]);
}
function plainSeparatorColor(p) {
  if (!p.light && isHexColor(p.separator) && isHexColor(p.ink) && isHexColor(p.surface)) {
    return calibrateContrast(p.separator, DARK_SHADER_BACKDROP, p.ink, p.surface, 31, 36);
  }
  return p.separator;
}
function paintGroup(items, theme, compact, side) {
  if (items.length === 0) return null;
  const glyphs = getGlyphs(theme.glyphs);
  const { skin, palette: p } = theme;
  const children = [];
  if (skin === "powerline" && side === "right") {
    let previousBg2;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const bg = segmentBgFor(item, theme, previousBg2);
      const content = paintMetricPieces(item, theme, glyphs, bg);
      if (bg) {
        if (previousBg2 && isPowerlineTooClose(previousBg2, bg)) {
          children.push(powerlineThinEdge(glyphs.powerlineLeftThin, bg, p));
        } else {
          const cap = makeSpan(glyphs.powerlineLeft, bg);
          children.push(previousBg2 ? makeSurface(previousBg2, [cap]) : cap);
        }
        children.push(makeSurface(bg, [makeSpace(1), ...content, makeSpace(1)]));
      } else {
        if (i > 0 && !previousBg2) children.push(makeSpace(1));
        children.push(...content);
      }
      previousBg2 = bg;
    }
    return { type: "row", props: { gap: 0 }, children };
  }
  let previousBg;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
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
    previousBg = skin === "powerline" ? bg : void 0;
  }
  if (skin === "powerline" && previousBg) {
    children.push(makeSpan(glyphs.powerlineRight, previousBg));
  }
  return { type: "row", props: { gap: 0 }, children };
}

// src/design/renderer.ts
var GRAPHEMES2 = new Intl.Segmenter(void 0, { granularity: "grapheme" });
function clipText(text, limit, ascii, keepTail = false) {
  if (displayWidth(text) <= limit) return text;
  const mark = ascii ? "..." : "\u2026";
  const segments = Array.from(GRAPHEMES2.segment(text), ({ segment }) => segment);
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
function isNonNegNum2(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function clampCells(value, fallback, max) {
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, max) : fallback;
}
function filledCells(pct, width2) {
  return Math.round(Math.min(100, Math.max(0, pct)) * width2 / 100);
}
function makePiece(text, role = "Text") {
  return { role, text };
}
function makeMetric(category, pieces, severity = "normal") {
  return { category, severity, pieces };
}
function prefixIcon(icon, pieces) {
  if (icon) pieces.push(makePiece(`${icon} `, "Icon"));
}
function normalizeWorktreeName(name) {
  return name.trim().toLowerCase().replace(/[\\/_\s-]+/g, "-").replace(/^-+|-+$/g, "");
}
function isRedundantWorktreeDir(cwd, branch) {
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
function formatCompactTokens(tokens) {
  const abs = Math.abs(tokens);
  const sign = tokens < 0 ? "-" : "";
  if (abs >= 1e6) {
    const val = abs / 1e6;
    return `${sign}${val >= 10 ? val.toFixed(0) : Number(val.toFixed(1))}M`;
  }
  if (abs >= 1e3) {
    const val = abs / 1e3;
    return `${sign}${val >= 100 ? Math.round(val) : Number(val.toFixed(1))}k`;
  }
  return `${sign}${Math.round(abs)}`;
}
function formatUsd(amount) {
  if (!Number.isFinite(amount) || amount < 5e-5) return "$0.00";
  if (amount < 0.01) return "<$0.01";
  if (amount < 99.995) return `$${amount.toFixed(2)}`;
  return `$${Math.round(amount).toLocaleString("en-US")}`;
}
function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return remS === 0 ? `${m}m` : `${m}m${String(remS).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h${String(remM).padStart(2, "0")}m`;
}
function buildPacePieces(usedPct, elapsedPct, width2) {
  const u = filledCells(usedPct, width2);
  const e = filledCells(elapsedPct, width2);
  const cuts = [0, Math.min(u, e), Math.max(u, e), width2];
  const pieces = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const start = cuts[i];
    const length = cuts[i + 1] - start;
    if (length > 0) {
      pieces.push({ role: "Pace", cells: length, used: start < u, elapsed: start < e });
    }
  }
  return pieces;
}
function buildSimpleBarPieces(pct, width2, sev, fullChar, emptyChar, inset = false) {
  const active = filledCells(pct, width2);
  const pieces = [];
  if (active > 0) {
    pieces.push(
      inset ? { role: "Fill", text: fullChar.repeat(active), severity: sev, inset: true } : { role: "Fill", text: fullChar.repeat(active), severity: sev }
    );
  }
  if (active < width2) {
    pieces.push(
      inset ? { role: "Empty", text: emptyChar.repeat(width2 - active), inset: true } : { role: "Empty", text: emptyChar.repeat(width2 - active) }
    );
  }
  return pieces;
}
function projectModel(ctx, compact) {
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const joiner = compact ? " " : ` ${glyphs.dot} `;
  const model = ctx.state.thread?.model;
  const name = clipText(cleanText(model?.display_name ?? model?.id) || "Codex", compact ? 22 : 32, ascii);
  const effort = clipText(cleanText(model?.reasoning_level), 10, ascii);
  const rawTier = cleanText(model?.service_tier_display_name || model?.service_tier);
  const tier = rawTier && !/^(auto|default|normal|standard)$/i.test(rawTier) ? clipText(rawTier, 10, ascii) : "";
  const pieces = [];
  prefixIcon(pickModelIcon(model?.id, model?.display_name, glyphs), pieces);
  pieces.push(makePiece(name, "Strong"));
  if (effort) pieces.push(makePiece(joiner, "Sep"), makePiece(effort, "Muted"));
  if (tier) pieces.push(makePiece(` ${tier}`, "Icon"));
  return makeMetric("identity", pieces);
}
function projectContext(ctx, compact, minimal) {
  const { usedPct, remainingPct, usedTokens } = ctx.context;
  if (!isNonNegNum2(usedPct)) return null;
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const remaining = ctx.config.percentMode === "remaining";
  const displayPct = remaining && isNonNegNum2(remainingPct) ? remainingPct : usedPct;
  const sev = severityFromPct(usedPct);
  const pieces = [];
  if (ctx.config.contextWidget === "gauge" && !ascii) {
    const ring = pickGaugeGlyph(displayPct, glyphs);
    if (ring) {
      pieces.push({ role: "Fill", text: ring, severity: sev }, makePiece(" ", "Sep"));
    }
  } else if (ctx.config.contextWidget === "bar" && !minimal) {
    if (ascii) pieces.push(makePiece("ctx ", "Icon"));
    const width2 = clampCells(ctx.config.barWidth, 8, compact ? 6 : 20);
    pieces.push(
      ...buildSimpleBarPieces(displayPct, width2, sev, glyphs.thinFull, glyphs.thinEmpty),
      makePiece(" ", "Sep")
    );
  } else if (ascii) {
    pieces.push(makePiece("ctx ", "Icon"));
  } else {
    const ring = pickGaugeGlyph(displayPct, glyphs);
    if (ring) pieces.push({ role: "Fill", text: ring, severity: sev }, makePiece(" ", "Sep"));
  }
  const suffix = remaining ? "% left" : "%";
  pieces.push(makePiece(`${Math.round(displayPct)}${suffix}`, "Strong"));
  if (!minimal && isNonNegNum2(usedTokens)) {
    const dot = compact ? " " : ` ${glyphs.dot} `;
    pieces.push(makePiece(dot, "Sep"), makePiece(formatCompactTokens(usedTokens), "Muted"));
  }
  return makeMetric("context", pieces, sev);
}
function projectCache(ctx) {
  if (!ctx.config.modules.cache) return null;
  if (!isNonNegNum2(ctx.cache.hitPct)) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const pieces = [];
  prefixIcon(glyphs.cache, pieces);
  pieces.push(makePiece(`${Math.round(ctx.cache.hitPct)}%`, "Strong"), makePiece(" hit", "Muted"));
  return makeMetric("cache", pieces);
}
function projectSessionCost(ctx) {
  if (!ctx.config.modules.cost) return null;
  const { sessionUsd, estimated } = ctx.cost;
  if (!isNonNegNum2(sessionUsd)) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const pieces = [];
  if (glyphs.cost && glyphs.cost !== "$") {
    pieces.push(makePiece(`${glyphs.cost} `, "Icon"));
  }
  pieces.push(makePiece(`${estimated ? "~" : ""}${formatUsd(sessionUsd)}`, "Strong"));
  return makeMetric("cost", pieces);
}
function projectTodayCost(ctx, compact) {
  if (!ctx.config.modules.todayCost) return null;
  const { todayUsd, todayEstimated } = ctx.cost;
  if (!isNonNegNum2(todayUsd) || todayUsd <= 0) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const pieces = [];
  prefixIcon(glyphs.today, pieces);
  const label = compact ? "day" : "today";
  pieces.push(
    makePiece(`${todayEstimated ? "~" : ""}${formatUsd(todayUsd)}`, "Strong"),
    makePiece(` ${label}`, "Muted")
  );
  return makeMetric("today", pieces);
}
function projectRunState(ctx) {
  if (!ctx.config.modules.runState) return null;
  const state = ctx.state.thread?.agent.state;
  if (!state) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const icon = glyphs.runState[state];
  const isWaiting = state === "waiting";
  const isStarting = state === "starting";
  const role = isWaiting ? "Warn" : isStarting ? "Muted" : "Good";
  const pieces = ctx.config.glyphs === "ascii" ? [makePiece(state, role)] : [makePiece(`${icon} `, role), makePiece(state, role)];
  return makeMetric("run", pieces);
}
function projectPermissions(ctx) {
  if (!ctx.config.modules.permissions) return null;
  const thread = ctx.state.thread;
  const approval = thread?.approval;
  const perms = thread?.permissions;
  const unrestrictedFs = perms?.type === "managed" && perms.file_system.type === "unrestricted";
  const unsafe = perms?.type === "disabled" || unrestrictedFs;
  const fullAuto = approval?.policy === "never";
  if (!unsafe && !fullAuto) return null;
  const label = unsafe ? "UNSAFE" : "AUTO";
  const badge = {
    type: "badge",
    props: { color: unsafe ? "danger" : "warning" },
    children: [{ type: "icon", props: { name: "warning" } }, label]
  };
  return makeMetric("system", [{ role: "Node", node: badge }], unsafe ? "crit" : "warn");
}
function projectEggLink(ctx) {
  const egg = normalizeEggLink(ctx.config.eggLink);
  if (!egg) return null;
  return makeMetric("custom", [
    { role: "Text", text: egg.label, href: egg.href, title: egg.label }
  ]);
}
function projectDirectory(ctx, compact) {
  if (!ctx.config.modules.dir) return null;
  const cwd = ctx.state.thread?.workspace.cwd;
  if (!cwd) return null;
  const norm = cwd.replace(/[\\/]+$/, "");
  let base = cleanText(norm.split(/[\\/]/).at(-1) || norm);
  if (ctx.config.modules.git && ctx.git?.isRepo && ctx.git.worktree && isRedundantWorktreeDir(cwd, ctx.git.branch)) {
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
  const pieces = [];
  prefixIcon(glyphs.dir, pieces);
  pieces.push(makePiece(clipText(base, compact ? 16 : 24, ascii)));
  return makeMetric("workspace", pieces);
}
function projectGit(ctx, compact, minimal) {
  if (!ctx.config.modules.git) return null;
  const git = ctx.git;
  if (!git || !git.isRepo || !git.branch) return null;
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const rawBranch = cleanText(git.branch) || "HEAD";
  const limit = compact ? 16 : 28;
  const prefix = ascii ? ".../" : "\u2026/";
  const leaf = rawBranch.split("/").at(-1);
  const branch = displayWidth(rawBranch) > limit && leaf !== rawBranch && displayWidth(prefix + leaf) <= limit ? prefix + leaf : clipText(rawBranch, limit, ascii, true);
  const dirty = git.dirty || git.staged || git.untracked;
  const pieces = [];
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
function projectTiming(ctx) {
  if (!ctx.config.modules.timer) return null;
  const state = ctx.state.thread?.agent.state;
  const isActive = state === "working" || state === "thinking";
  const seconds = isActive && isNonNegNum2(ctx.timing.turnElapsedSec) ? ctx.timing.turnElapsedSec : ctx.timing.sessionElapsedSec;
  if (!isNonNegNum2(seconds)) return null;
  if (seconds === 0 && !isActive) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const pieces = [];
  prefixIcon(glyphs.timer, pieces);
  pieces.push(makePiece(formatDuration(seconds), isActive ? "Strong" : "Text"));
  return makeMetric("timing", pieces);
}
function projectQuota(q, ctx, compact, minimal) {
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const sev = severityFromPct(q.usedPct);
  const icon = q.label === "5h" ? glyphs.quota5h : glyphs.quota7d;
  const pieces = [];
  if (icon) {
    pieces.push(makePiece(`${icon} `, "Icon"));
  }
  pieces.push(makePiece(q.label, "Muted"));
  const style = ctx.config.quotaBar;
  if (!minimal && style !== "none") {
    const width2 = clampCells(ctx.config.quotaBarWidth, 6, compact ? 5 : 12);
    const barPct = Math.min(100, Math.max(0, q.usedPct));
    pieces.push(makePiece(" ", "Sep"));
    if (style === "pace" && q.elapsedPct !== null && !q.expired) {
      pieces.push(...buildPacePieces(barPct, q.elapsedPct, width2));
    } else if (style === "shapes" && !ascii) {
      pieces.push(...buildSimpleBarPieces(barPct, width2, sev, glyphs.shapeFull, glyphs.shapeEmpty));
    } else if (style === "blocks") {
      pieces.push(...buildSimpleBarPieces(barPct, width2, sev, glyphs.barFull, glyphs.barEmpty, true));
    } else {
      pieces.push(...buildSimpleBarPieces(barPct, width2, sev, glyphs.thinFull, glyphs.thinEmpty));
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
      const role = delta > 0 ? "Warn" : "Good";
      const sep = minimal ? " " : sepDot;
      pieces.push(makePiece(sep, "Sep"), makePiece(`${sign}${Math.abs(delta)}%`, role));
    }
  }
  return makeMetric("quota", pieces, sev);
}
function present(items) {
  return items.filter((m) => m !== null);
}
function projectLines(ctx, compact, trimSecondary = false) {
  const minimal = ctx.config.preset === "minimal";
  const quotas = ctx.config.modules.quotas ? ctx.quotas : [];
  const gitCtx = trimSecondary ? { ...ctx, config: { ...ctx.config, modules: { ...ctx.config.modules, gitLines: false } } } : ctx;
  if (minimal) {
    const primary = quotas.find((q) => q.label === "5h") ?? quotas[0];
    const minLeft = present([
      projectModel(ctx, compact),
      projectGit(gitCtx, compact, true) ?? projectDirectory(ctx, compact),
      projectContext(ctx, compact, true),
      primary ? projectQuota(primary, ctx, compact, true) : null,
      projectSessionCost(ctx) ?? projectTodayCost(ctx, compact)
    ]);
    const minRight = present([projectPermissions(ctx), projectEggLink(ctx)]);
    return [[minLeft, minRight]];
  }
  const line1Left = present([
    projectModel(ctx, compact),
    trimSecondary && ctx.git?.isRepo ? null : projectDirectory(ctx, compact),
    projectGit(gitCtx, compact, false),
    projectContext(ctx, compact, false),
    projectCache(ctx),
    projectRunState(ctx)
  ]);
  const line1Right = present([projectPermissions(ctx), projectEggLink(ctx)]);
  const line2Left = present([
    projectSessionCost(ctx),
    projectTodayCost(ctx, compact),
    projectTiming(ctx),
    ...quotas.map((q) => projectQuota(q, ctx, compact, false))
  ]);
  const lines = [[line1Left, line1Right]];
  if (line2Left.length > 0) {
    lines.push([line2Left, []]);
  }
  return lines;
}
function preferredWidth(node) {
  if (node === null) return 0;
  if (typeof node === "string") return displayWidth(node);
  if (node.type === "spacer") return 0;
  if (node.type === "icon") return node.props.name === "code" ? 3 : 1;
  if (node.type === "badge") {
    let w = 2;
    for (let i = 0; i < node.children.length; i++) {
      if (i > 0) w += 1;
      const c = node.children[i];
      w += typeof c === "string" ? displayWidth(c) : c.props.name === "code" ? 3 : 1;
    }
    return w;
  }
  if (node.type === "col" || node.type === "box" && node.props.direction !== "row" || node.type === "list") {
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
  if ((node.type === "row" || node.type === "box" && node.props.direction === "row") && visible > 1) {
    total += node.props.gap * (visible - 1);
  }
  return total;
}
function buildRow(left, right) {
  if (!left && !right) return null;
  if (left && right) {
    return {
      type: "row",
      props: { gap: 1, wrap: "nowrap" },
      children: [left, { type: "spacer" }, right]
    };
  }
  if (left) {
    return {
      type: "row",
      props: { gap: 0, wrap: "nowrap" },
      children: [left]
    };
  }
  return {
    type: "row",
    props: { gap: 1, wrap: "nowrap" },
    children: [{ type: "spacer" }, right]
  };
}
function assembleTree(ctx, theme, forceCompact = false) {
  const paintLines = (tight, trimSecondary = false) => projectLines(ctx, tight, trimSecondary).map(
    ([l, r]) => [paintGroup(l, theme, tight, "left"), paintGroup(r, theme, tight, "right")]
  );
  const lineWidth = ([l, r]) => preferredWidth(l) + preferredWidth(r) + (l && r ? 2 : 0);
  const normal = paintLines(forceCompact, false);
  const isFilledSkin = theme.skin === "pill" || theme.skin === "powerline";
  const targetWidth = ctx.config.preset === "minimal" ? 104 : isFilledSkin ? 132 : 122;
  let tightCache;
  let trimmedCache;
  const rows = [];
  for (let i = 0; i < normal.length; i++) {
    let chosen = normal[i];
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
  if (rows.length === 1) return rows[0];
  return {
    type: "col",
    props: { gap: 0 },
    children: rows
  };
}
function buildLiteralFallback(ctx) {
  const ascii = ctx.config.glyphs === "ascii";
  const model = clipText(cleanText(ctx.state.thread?.model.display_name ?? ctx.state.thread?.model.id) || "Codex", 24, ascii);
  const remaining = ctx.config.percentMode === "remaining";
  const pctVal = remaining ? ctx.context.remainingPct : ctx.context.usedPct;
  const pct = isNonNegNum2(pctVal) ? `${Math.round(pctVal)}%${remaining ? " left" : ""}` : "";
  const state = ctx.state.thread?.agent.state ?? "";
  const summary = [model, pct, state].filter(Boolean).join(ascii ? " | " : " \xB7 ");
  if (inspectUiTree(summary).nodes <= CODEX_LIMITS.MAX_NODES && inspectUiTree(summary).valid) {
    return summary;
  }
  return "Codex";
}
function renderStatusline(ctx) {
  if (!supportsNativeUiTree(ctx.state.app?.cli_version)) {
    return buildLiteralFallback(ctx);
  }
  const { glyphs, palette, skin } = ctx.config;
  const theme = {
    palette: getPalette(palette),
    skin: resolveEffectiveSkin(skin, glyphs),
    glyphs
  };
  const fullTree = assembleTree(ctx, theme, false);
  if (inspectUiTree(fullTree).valid) return fullTree;
  const compactTree = assembleTree(ctx, { ...theme, skin: "plain" }, true);
  if (inspectUiTree(compactTree).valid) return compactTree;
  return buildLiteralFallback(ctx);
}

// src/protocol/mcp-server.ts
import { createInterface } from "node:readline";
var STATE_KEY = "com.openai/codex-statusline-state";
var VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
var CLIENT_CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities";
var SERVER_INFO_KEY = "io.modelcontextprotocol/serverInfo";
var MIME_TYPE = "application/json";
var CAPABILITIES = { tools: {}, resources: {} };
var RESOURCE = { name: ENTRYPOINTS.TOOL_NAME, title: ENTRYPOINTS.TOOL_TITLE, uri: ENTRYPOINTS.RESOURCE_URI, mimeType: MIME_TYPE };
var TOOL = {
  name: ENTRYPOINTS.TOOL_NAME,
  title: ENTRYPOINTS.TOOL_TITLE,
  inputSchema: { type: "object", properties: {} },
  _meta: { "openai/ui": { entrypoints: [{ type: "statusline", resourceUri: ENTRYPOINTS.RESOURCE_URI }] } }
};
function record(value) {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value;
  }
  return void 0;
}
function error(code, message, data) {
  return { error: { code, message, data } };
}
function uiText(render, state) {
  try {
    const text = JSON.stringify(render(state));
    if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > CODEX_LIMITS.MAX_JSON_BYTES) return "null";
    if (inspectUiTree(JSON.parse(text)).valid) return text;
  } catch {
  }
  return "null";
}
function dispatch(method, params, render, version) {
  const meta = record(params._meta);
  const requested = meta?.[VERSION_KEY];
  if (!meta || typeof requested !== "string" || !record(meta[CLIENT_CAPABILITIES_KEY])) {
    return error(-32602, "Expected protocolVersion and clientCapabilities in params._meta");
  }
  if (requested !== MCP_PROTOCOL_VERSION) {
    return error(-32022, "Unsupported protocol version", { requested, supported: [MCP_PROTOCOL_VERSION] });
  }
  const serverInfo = { name: ENTRYPOINTS.SERVER_NAME, version };
  const complete = { resultType: "complete", _meta: { [SERVER_INFO_KEY]: serverInfo } };
  const cacheable = (body) => ({
    result: { ...complete, ttlMs: 0, cacheScope: "private", ...body }
  });
  switch (method) {
    case "server/discover":
      return cacheable({
        supportedVersions: [MCP_PROTOCOL_VERSION],
        capabilities: CAPABILITIES
      });
    case "tools/list":
      return cacheable({ tools: [TOOL] });
    case "tools/call":
      if (params.name !== TOOL.name) return error(-32602, "Unknown tool name");
      return { result: { ...complete, content: [{ type: "text", text: `The statusline resource is ${RESOURCE.uri}.` }] } };
    case "resources/list":
      return cacheable({ resources: [RESOURCE] });
    case "resources/templates/list":
      return cacheable({ resourceTemplates: [] });
    case "resources/read": {
      if (typeof params.uri !== "string") return error(-32602, "Expected a resource URI");
      if (params.uri !== RESOURCE.uri) return error(-32602, "Resource not found", { uri: params.uri });
      const text = uiText(render, record(meta[STATE_KEY]) ?? {});
      return cacheable({ contents: [{ uri: RESOURCE.uri, mimeType: MIME_TYPE, text }] });
    }
    default:
      return error(-32601, "Method not found");
  }
}
function handleJsonRpcLine(line, render, serverVersion = "2.0.0") {
  line = line.trim();
  if (!line) return null;
  const reply = (id2, body) => JSON.stringify({ jsonrpc: "2.0", id: id2, ...body });
  let message;
  try {
    message = record(JSON.parse(line));
  } catch {
    return reply(null, error(-32700, "Parse error"));
  }
  if (message?.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return reply(null, error(-32600, "Invalid request"));
  }
  if (!Object.hasOwn(message, "id")) return null;
  const { id, method } = message;
  if (typeof id !== "string" && (typeof id !== "number" || !Number.isInteger(id))) {
    return reply(null, error(-32600, "Invalid request ID"));
  }
  const params = message.params === void 0 ? {} : record(message.params);
  if (!params) return reply(id, error(-32602, "Invalid parameters"));
  return reply(id, dispatch(method, params, render, serverVersion));
}
function startMcpServer(options) {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const reader = createInterface({ input, terminal: false, crlfDelay: Infinity });
  const close = () => reader.close();
  reader.on("error", close);
  output.on("error", close);
  void (async () => {
    try {
      for await (const line of reader) {
        const response = handleJsonRpcLine(line, options.render, options.serverVersion);
        if (response === null) continue;
        await new Promise((resolve4, reject) => {
          output.write(`${response}
`, (error2) => error2 ? reject(error2) : resolve4());
        });
      }
    } catch {
      close();
    }
  })();
}

// src/cli/ansi.ts
var ESC = "\x1B[";
var RESET = "\x1B[0m";
var GRAPHEMES3 = new Intl.Segmenter(void 0, { granularity: "grapheme" });
var ICON_GLYPHS = {
  check: "\u2713",
  x: "\u2717",
  error: "!",
  warning: "\u26A0",
  info: "\u24D8",
  clock: "\u25F7",
  circle: "\u25CF",
  "empty-circle": "\u25CB",
  "circle-dashed": "\u25CC",
  "arrow-up": "\u2191",
  "arrow-down": "\u2193",
  "arrow-left": "\u2190",
  "arrow-right": "\u2192",
  timer: "\u23F1",
  branch: "\u2442",
  code: "</>"
};
var BADGE_FG = {
  secondary: "#a6adc8",
  info: "#89b4fa",
  success: "#a6e3a1",
  warning: "#f9e2af",
  danger: "#f38ba8"
};
var DEFAULT_PAINT = {
  fg: null,
  bg: null,
  bold: false,
  italic: false,
  underline: false,
  href: null
};
var ANSI_FG_CODE = {
  black: "30",
  red: "31",
  green: "32",
  yellow: "33",
  blue: "34",
  magenta: "35",
  cyan: "36",
  white: "37"
};
var ANSI_BG_CODE = {
  black: "40",
  red: "41",
  green: "42",
  yellow: "43",
  blue: "44",
  magenta: "45",
  cyan: "46",
  white: "47"
};
var SEMANTIC_RGB = {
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
  "status-progress": [166, 227, 161]
};
function parseHex(color) {
  if (!color || !color.startsWith("#") || color.length !== 7) return null;
  const r = Number.parseInt(color.slice(1, 3), 16);
  const g = Number.parseInt(color.slice(3, 5), 16);
  const b = Number.parseInt(color.slice(5, 7), 16);
  return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
}
function paintToAnsi(paint) {
  const codes = ["0"];
  if (paint.bold) codes.push("1");
  if (paint.italic) codes.push("3");
  if (paint.underline) codes.push("4");
  if (paint.fg) {
    const rgb = parseHex(paint.fg) ?? SEMANTIC_RGB[paint.fg];
    if (rgb) codes.push(`38;2;${rgb[0]};${rgb[1]};${rgb[2]}`);
    else if (ANSI_FG_CODE[paint.fg]) codes.push(ANSI_FG_CODE[paint.fg]);
  }
  if (paint.bg) {
    const rgb = parseHex(paint.bg) ?? SEMANTIC_RGB[paint.bg];
    if (rgb) codes.push(`48;2;${rgb[0]};${rgb[1]};${rgb[2]}`);
    else if (ANSI_BG_CODE[paint.bg]) codes.push(ANSI_BG_CODE[paint.bg]);
  }
  return `${ESC}${codes.join(";")}m`;
}
function sameSgr(a, b) {
  return a.fg === b.fg && a.bg === b.bg && a.bold === b.bold && a.italic === b.italic && a.underline === b.underline;
}
function makeSpaces(count, paint) {
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push({ ch: " ", width: 1, paint: { ...paint, href: null, underline: false } });
  }
  return out;
}
function cellsWidth(cells) {
  let total = 0;
  for (const c of cells) total += c.width;
  return total;
}
function textToCells(text, paint) {
  const cells = [];
  for (const { segment } of GRAPHEMES3.segment(text)) {
    cells.push({ ch: segment, width: graphemeWidth(segment), paint });
  }
  return cells;
}
function expandTabs(line) {
  let out = "";
  let col = 0;
  for (const { segment } of GRAPHEMES3.segment(line)) {
    if (segment === "	") {
      const step = 8 - col % 8;
      out += " ".repeat(step);
      col += step;
    } else {
      out += segment;
      col += graphemeWidth(segment);
    }
  }
  return out;
}
function measureString(text, preserveWhitespace) {
  let maxW = 0;
  const source = preserveWhitespace ? text : text.replace(/[ \t]+/g, " ");
  for (const line of source.split("\n")) {
    const expanded = preserveWhitespace ? expandTabs(line) : line;
    let w = 0;
    for (const { segment } of GRAPHEMES3.segment(expanded)) {
      w += graphemeWidth(segment);
    }
    if (w > maxW) maxW = w;
  }
  return maxW;
}
function measurePreferred(node, preserveWhitespace = false) {
  if (node === null) return 0;
  if (typeof node === "string") return measureString(node, preserveWhitespace);
  switch (node.type) {
    case "spacer":
      return 0;
    case "icon":
      return measureString(ICON_GLYPHS[node.props.name] ?? "?", true);
    case "badge": {
      const parts = node.children.map(
        (c) => typeof c === "string" ? c.replace(/\s+/g, " ").trim() : ICON_GLYPHS[c.props.name] ?? "?"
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
        const w = prefix + measurePreferred(node.children[i], preserveWhitespace);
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
function measureRow(children, gap, preserveWhitespace) {
  const kids = children.filter((c) => c !== null);
  if (kids.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < kids.length; i++) {
    if (i > 0) sum += gap;
    sum += measurePreferred(kids[i], preserveWhitespace);
  }
  return sum;
}
function normalizeRowChildren(rawKids, groupStrings) {
  if (!groupStrings) return rawKids;
  const kids = [];
  let buf = [];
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
function shareDistribution(space, count) {
  if (count <= 0) return [];
  const out = [];
  let prev = 0;
  for (let i = 0; i < count; i++) {
    const next = Math.floor(((i + 1) * space + Math.floor(count / 2)) / count);
    out.push(next - prev);
    prev = next;
  }
  return out;
}
function clampRows(rows, maxLines, availWidth) {
  if (rows.length <= maxLines) return rows;
  const kept = rows.slice(0, maxLines);
  const last = kept[kept.length - 1] ?? [];
  const ellipsis = {
    ch: "\u2026",
    width: 1,
    paint: { ...last.at(-1)?.paint ?? DEFAULT_PAINT, href: null, underline: false }
  };
  const trimmed = [];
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
function layoutRowNode(children, props, availWidth, fullWidth, paint, preserveWhitespace, groupStringsByDefault = false) {
  const gap = Math.min(props.gap, availWidth + 1);
  const wrap = props.wrap ?? "nowrap";
  const justify = props.justify;
  const nextPaint = { ...paint, bg: props.background ?? paint.bg };
  const rawKids = children.filter((c) => c !== null);
  if (rawKids.length === 0) return [];
  const hasSpacer = rawKids.some((c) => typeof c !== "string" && c.type === "spacer");
  const kids = normalizeRowChildren(rawKids, groupStringsByDefault || Boolean(justify) || hasSpacer);
  const pref = measureRow(kids, gap, preserveWhitespace);
  const boxW = fullWidth ? availWidth : Math.min(availWidth, pref);
  const bands = [];
  if (wrap === "wrap") {
    let cur = [];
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
  const outRows = [];
  for (const band of bands) {
    const spacerIndices = [];
    const rendered = [];
    const widths = [];
    for (let i = 0; i < band.length; i++) {
      const child = band[i];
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
    const spacerWidths = /* @__PURE__ */ new Map();
    let spare = rawSpare;
    if (spacerIndices.length > 0) {
      const shares = shareDistribution(rawSpare, spacerIndices.length);
      for (let idx = 0; idx < spacerIndices.length; idx++) {
        spacerWidths.set(spacerIndices[idx], shares[idx]);
      }
      spare = 0;
    }
    let lead = 0;
    const gaps = Array(Math.max(0, band.length - 1)).fill(gap);
    if (justify === "center") {
      lead = Math.floor(spare / 2);
    } else if (justify === "end") {
      lead = spare;
    } else if (justify === "between" && gaps.length > 0) {
      const shares = shareDistribution(spare, gaps.length);
      for (let i = 0; i < gaps.length; i++) {
        gaps[i] = gaps[i] + shares[i];
      }
    }
    for (let y = 0; y < maxH; y++) {
      const line = [];
      if (lead > 0) line.push(...makeSpaces(lead, nextPaint));
      for (let i = 0; i < band.length; i++) {
        if (i > 0 && gaps[i - 1] > 0) {
          line.push(...makeSpaces(gaps[i - 1], nextPaint));
        }
        if (spacerWidths.has(i)) {
          const sw = spacerWidths.get(i);
          if (sw > 0) line.push(...makeSpaces(sw, nextPaint));
        } else {
          const rowCells = rendered[i][y] ?? [];
          line.push(...rowCells);
          const padW = widths[i] - cellsWidth(rowCells);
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
function layoutColNode(children, gap, availWidth, fullWidth, paint, preserveWhitespace) {
  const kids = children.filter((c) => c !== null);
  const out = [];
  for (let i = 0; i < kids.length; i++) {
    if (i > 0 && gap > 0) {
      for (let b = 0; b < gap; b++) out.push([]);
    }
    const child = kids[i];
    if (typeof child !== "string" && child.type === "spacer") {
      continue;
    }
    const sub = layoutNode(child, availWidth, fullWidth, paint, preserveWhitespace);
    out.push(...sub);
  }
  return out;
}
function layoutInline(children, availWidth, paint, preserveWhitespace) {
  const kids = children.filter((c) => c !== null);
  if (kids.length === 0) return [];
  const rows = [[]];
  let anyContent = false;
  for (const child of kids) {
    const sub = layoutNode(child, availWidth, false, paint, preserveWhitespace);
    if (sub.length === 0) continue;
    anyContent = true;
    for (let i = 0; i < sub.length; i++) {
      if (i > 0) rows.push([]);
      rows[rows.length - 1].push(...sub[i]);
    }
  }
  return anyContent ? rows : [];
}
function layoutNode(node, availWidth, fullWidth, paint, preserveWhitespace) {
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
      const baseBg = paint.bg ?? "#1e1e2e";
      const bg = mixColor(baseBg, fg, 0.15) ?? paint.bg;
      const badgePaint = { ...paint, fg, bg, bold: false, underline: false };
      const parts = node.children.map(
        (c) => typeof c === "string" ? c.replace(/\s+/g, " ").trim() : ICON_GLYPHS[c.props.name] ?? "?"
      ).filter(Boolean);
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
        preserveWhitespace
      );
    case "code":
      return layoutInline(node.children, availWidth, { ...paint, fg: paint.fg ?? "accent" }, true);
    case "text": {
      const nextPaint = {
        ...paint,
        fg: node.props?.color ?? paint.fg,
        bold: node.props?.weight === "bold" ? true : node.props?.weight === "normal" ? false : paint.bold,
        italic: node.props?.italic ?? paint.italic,
        underline: node.props?.underline ?? paint.underline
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
      const out = [];
      for (let i = 0; i < node.children.length; i++) {
        const prefix = marker === "none" ? "" : marker === "number" ? `${i + 1}. ` : "\u2022 ";
        const prefixW = prefix.length;
        const sub = layoutNode(node.children[i], Math.max(1, availWidth - prefixW), false, paint, preserveWhitespace);
        if (sub.length === 0) continue;
        for (let r = 0; r < sub.length; r++) {
          const lead = r === 0 ? textToCells(prefix, paint) : makeSpaces(prefixW, paint);
          out.push([...lead, ...sub[r]]);
        }
      }
      return out;
    }
    case "list-item":
      return layoutInline(node.children, availWidth, paint, preserveWhitespace);
  }
}
function clampWidth(width2) {
  if (!Number.isFinite(width2) || width2 < 1) return 112;
  return Math.min(500, Math.floor(width2));
}
function osc8Open(href) {
  return `\x1B]8;;${href}\x1B\\`;
}
var OSC8_CLOSE = "\x1B]8;;\x1B\\";
function renderUiTreeToAnsi(tree, width2 = 112, canvasBg = null) {
  if (tree === null) return "";
  const safeWidth = clampWidth(width2);
  const basePaint = { ...DEFAULT_PAINT, bg: canvasBg };
  const rows = layoutNode(tree, safeWidth, true, basePaint, false);
  const lines = [];
  for (const cells of rows) {
    let out = "";
    let activeSgr = null;
    let activeHref = null;
    let col = 0;
    for (const cell of cells) {
      if (col + cell.width > safeWidth) {
        if (activeHref) {
          out += OSC8_CLOSE;
          activeHref = null;
        }
        out += "\u2026";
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

// src/cli/preview.ts
var ALL_SKINS = ["plain", "pill", "powerline", "bracket"];
var DEMO_EGG_LINK = {
  label: "\u6478\u5927\u80A5\u9C7C",
  href: "http://127.0.0.1:49152/dance"
};
function sampleState(nowSec) {
  const primaryResetsAt = nowSec + 11700;
  const secondaryResetsAt = nowSec + 338400;
  return {
    app: { cli_version: "0.175.0", display_mode: "standard" },
    config: { statusline_items: [] },
    account: {
      rate_limits: [
        {
          limit_id: "codex",
          limit_name: null,
          primary_limit: { used_percent: 38, window_minutes: 300, resets_at: primaryResetsAt },
          secondary_limit: { used_percent: 41, window_minutes: 10080, resets_at: secondaryResetsAt }
        }
      ]
    },
    thread: {
      id: "preview-codex-cometix",
      name: "codex-cometix preview",
      agent: { state: "working" },
      model: {
        id: "gpt-6.2-sol",
        display_name: "GPT-6.2-Sol",
        provider: "openai",
        reasoning_level: "xhigh"
      },
      workspace: { cwd: "D:/PhasedddSkill" },
      approval: { policy: "on-request", reviewer: "user" },
      permissions: {
        display_name: "default",
        type: "managed",
        file_system: { type: "restricted" },
        network: "restricted"
      },
      usage: {
        context: {
          context_window_size: 512e3,
          used_tokens: 311e3,
          used_percentage: 61
        },
        total: {
          total_input_tokens: 311e3,
          cache_read_input_tokens: 304780,
          cache_write_input_tokens: 0,
          other_input_tokens: 6220,
          output_tokens: 14200
        },
        cost: { total_cost_usd: 4.49 }
      }
    }
  };
}
function buildSampleContext(config, nowMs) {
  const nowSec = Math.floor(nowMs / 1e3);
  const state = sampleState(nowSec);
  const quotas = computeQuotaMetrics(state.account?.rate_limits, nowMs);
  return {
    state,
    config,
    nowMs,
    git: {
      isRepo: true,
      branch: "refactor/cometix-v2",
      detached: false,
      dirty: true,
      staged: false,
      untracked: true,
      ahead: 2,
      behind: 0,
      added: 148,
      deleted: 39,
      worktree: true,
      updatedAt: nowMs
    },
    context: {
      usedPct: 61,
      remainingPct: 39,
      usedTokens: 311e3,
      windowSize: 512e3
    },
    cache: {
      hitPct: 98,
      cachedTokens: 304780,
      totalInputTokens: 311e3
    },
    quotas,
    cost: {
      sessionUsd: 4.49,
      todayUsd: 12.8,
      estimated: false,
      todayEstimated: false
    },
    timing: {
      turnElapsedSec: 11,
      sessionElapsedSec: 812
    }
  };
}
function resolvePreviewWidth(requested) {
  if (typeof requested === "number" && Number.isSafeInteger(requested) && requested >= 40 && requested <= 300) {
    return requested;
  }
  const cols = process.stdout.columns;
  if (typeof cols === "number" && Number.isFinite(cols) && cols >= 40) {
    return Math.min(140, cols);
  }
  return 124;
}
function resolvePreviewEggLink(baseEgg, options) {
  if (options.noEgg) return null;
  if (options.eggLabel !== void 0 || options.eggHref !== void 0) {
    const label = options.eggLabel ?? baseEgg?.label ?? DEMO_EGG_LINK.label;
    const href = options.eggHref ?? baseEgg?.href ?? DEMO_EGG_LINK.href;
    return normalizeEggLink({ label, href });
  }
  return baseEgg ?? DEMO_EGG_LINK;
}
function printCard(title, config, width2, nowMs, paintCardBg) {
  const ctx = buildSampleContext(config, nowMs);
  const tree = renderStatusline(ctx);
  const stats = inspectUiTree(tree);
  const palette = getPalette(config.palette);
  const bg = paintCardBg && palette.surface.startsWith("#") ? palette.surface : null;
  const ansi = renderUiTreeToAnsi(tree, width2, bg);
  console.log(
    `\x1B[1m${title}\x1B[0m  \x1B[2m[nodes ${stats.nodes}/256 \xB7 depth ${stats.maxDepth}/16 \xB7 ${stats.jsonBytes}B \xB7 valid=${stats.valid}]\x1B[0m`
  );
  console.log(ansi);
  console.log();
}
async function runPreview(baseConfig, options = {}) {
  const nowMs = Date.now();
  const width2 = resolvePreviewWidth(options.width);
  const eggLink = resolvePreviewEggLink(baseConfig.eggLink, options);
  const merged = {
    ...baseConfig,
    preset: options.preset ?? baseConfig.preset,
    skin: options.skin ?? baseConfig.skin,
    palette: options.palette ?? baseConfig.palette,
    glyphs: options.glyphs ?? baseConfig.glyphs,
    contextWidget: options.contextWidget ?? baseConfig.contextWidget,
    quotaBar: options.quotaBar ?? baseConfig.quotaBar,
    eggLink
  };
  console.log(`
\x1B[1mcodex-cometix preview\x1B[0m  (Codex 0.175.0 native UiTree \xB7 width=${width2})
`);
  if (options.all) {
    console.log(
      `\x1B[1;36m=== Celestial Model Icons & Quota Bar Comparison ===\x1B[0m
  Sol(\u592A\u9633): \u{F0599}  Luna(\u6708\u4EAE): \u{F0594}  Terra(\u5730\u7403): \u{F01E7}  Astra(\u661F\u8FB0): \u{F0674}  Default: \u2726  Cash: \u{F0114} $4.49
`
    );
    printCard("quotaBar=thin \xB7 palette=cometix \xB7 skin=plain", { ...merged, palette: "cometix", skin: "plain", quotaBar: "thin" }, width2, nowMs, Boolean(options.card));
    printCard("quotaBar=pace \xB7 palette=cometix \xB7 skin=plain", { ...merged, palette: "cometix", skin: "plain", quotaBar: "pace" }, width2, nowMs, Boolean(options.card));
    for (const skin of ALL_SKINS) {
      console.log(`\x1B[1;35m=== SKIN: ${skin} \xB7 Dark Palettes (${DARK_PALETTE_IDS.length}) ===\x1B[0m
`);
      for (const palette2 of DARK_PALETTE_IDS) {
        printCard(`palette=${palette2} \xB7 skin=${skin}`, { ...merged, palette: palette2, skin }, width2, nowMs, Boolean(options.card));
      }
      console.log(`\x1B[1;33m=== SKIN: ${skin} \xB7 Light Palettes (${LIGHT_PALETTE_IDS.length}) ===\x1B[0m
`);
      for (const palette2 of LIGHT_PALETTE_IDS) {
        printCard(`palette=${palette2} \xB7 skin=${skin}`, { ...merged, palette: palette2, skin }, width2, nowMs, true);
      }
    }
    return;
  }
  if (options.allSkins) {
    const palette2 = getPalette(merged.palette);
    const paintCard = Boolean(options.card || palette2.light);
    for (const skin of ALL_SKINS) {
      printCard(
        `skin=${skin} \xB7 palette=${merged.palette} \xB7 quotaBar=${merged.quotaBar}`,
        { ...merged, skin },
        width2,
        nowMs,
        paintCard
      );
    }
    return;
  }
  if (options.allPalettes) {
    const list = options.light ? LIGHT_PALETTE_IDS : DARK_PALETTE_IDS;
    const paintCard = Boolean(options.card || options.light);
    for (const palette2 of list) {
      printCard(`palette=${palette2} \xB7 skin=${merged.skin}`, { ...merged, palette: palette2 }, width2, nowMs, paintCard);
    }
    return;
  }
  const palette = getPalette(merged.palette);
  printCard(
    `palette=${merged.palette} \xB7 skin=${merged.skin} \xB7 ctx=${merged.contextWidget} \xB7 quotaBar=${merged.quotaBar}`,
    merged,
    width2,
    nowMs,
    Boolean(options.card || palette.light)
  );
}

// src/cli/installer.ts
import { randomUUID as randomUUID3 } from "node:crypto";
import { mkdirSync as mkdirSync2, readFileSync as readFileSync4, realpathSync, renameSync as renameSync2, statSync as statSync4, unlinkSync as unlinkSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { homedir as homedir4 } from "node:os";
import { dirname as dirname4, join as join4, resolve as resolve3 } from "node:path";
var PROVIDER = ["tui", "status_line_provider"];
var HTTP_ONLY_FIELDS = [
  "url",
  "bearer_token",
  "bearer_token_env_var",
  "http_headers",
  "env_http_headers",
  "http_headers_helper",
  "http_headers_helper_env_vars",
  "oauth",
  "oauth_resource",
  "auth"
];
function isPrefix(prefix, path2) {
  return prefix.length <= path2.length && prefix.every((part, index) => part === path2[index]);
}
function samePath(left, right) {
  return left.length === right.length && isPrefix(left, right);
}
function lineEnd(source, start) {
  const newline = source.indexOf("\n", start);
  return newline === -1 ? source.length : newline + 1;
}
function skipSpaces(source, start) {
  while (source[start] === " " || source[start] === "	") start += 1;
  return start;
}
function quotedEnd(source, start) {
  const quote = source[start];
  const triple = quote.repeat(3);
  const multiline = source.startsWith(triple, start);
  for (let pos = start + (multiline ? 3 : 1); pos < source.length; pos += 1) {
    if (quote === '"' && source[pos] === "\\") {
      pos += 1;
    } else if (source[pos] === quote) {
      if (!multiline) return pos + 1;
      if (source.startsWith(triple, pos)) {
        let end = pos + 3;
        while (end < pos + 5 && source[end] === quote) end += 1;
        return end;
      }
    } else if (!multiline && source[pos] === "\n") {
      break;
    }
  }
  throw new SyntaxError(`Unterminated TOML string at offset ${start}`);
}
function decodeString(text) {
  const quote = text[0];
  if (quote !== "'" && quote !== '"') return void 0;
  const multiline = text.startsWith(quote.repeat(3));
  const width2 = multiline ? 3 : 1;
  let value = text.slice(width2, -width2);
  if (multiline) value = value.replace(/^\r?\n/, "").replaceAll("\r\n", "\n");
  if (quote === "'") return value;
  const escapes = { '"': '"', "\\": "\\", b: "\b", t: "	", n: "\n", f: "\f", r: "\r" };
  return value.replace(
    /\\(["\\btnfr]|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[ \t]*\n[ \t\n]*)/g,
    (_, escape) => {
      if (escape.startsWith("u") || escape.startsWith("U")) {
        return String.fromCodePoint(Number.parseInt(escape.slice(1), 16));
      }
      return escapes[escape] ?? "";
    }
  );
}
function readKey(source, start) {
  const path2 = [];
  let end = start;
  do {
    const pos = skipSpaces(source, end);
    if (source[pos] === '"' || source[pos] === "'") {
      end = quotedEnd(source, pos);
      path2.push(decodeString(source.slice(pos, end)));
    } else {
      const key = /^[A-Za-z0-9_-]+/.exec(source.slice(pos))?.[0];
      if (key === void 0) throw new SyntaxError(`Invalid TOML key at offset ${pos}`);
      path2.push(key);
      end = pos + key.length;
    }
    end = skipSpaces(source, end);
    if (source[end] !== ".") return { path: path2, end };
    end += 1;
  } while (true);
}
function readValue(source, start, inline) {
  const closing = [];
  let end = start;
  for (let pos = start; pos < source.length; pos += 1) {
    const char = source[pos];
    if (char === '"' || char === "'") {
      end = quotedEnd(source, pos);
      pos = end - 1;
      continue;
    }
    if (closing.length === 0 && (char === "#" || char === "\n" || char === "\r" || inline && (char === "," || char === "}"))) break;
    if (char === "#") {
      pos = lineEnd(source, pos) - 1;
      continue;
    }
    if (char === "[" || char === "{") closing.push(char === "[" ? "]" : "}");
    if ((char === "]" || char === "}") && closing.pop() !== char) {
      throw new SyntaxError(`Unmatched TOML bracket at offset ${pos}`);
    }
    if (!/[ \t\r\n]/.test(char)) end = pos + 1;
  }
  if (end === start || closing.length) throw new SyntaxError(`Incomplete TOML value at offset ${start}`);
  return { start, end };
}
function readAssignment(source, start, scope, inline) {
  const key = readKey(source, start);
  if (source[key.end] !== "=") throw new SyntaxError(`Expected TOML assignment at offset ${key.end}`);
  const value = readValue(source, skipSpaces(source, key.end + 1), inline);
  return {
    path: [...scope, ...key.path],
    scope,
    value,
    start,
    outerStart: start,
    end: inline ? value.end : lineEnd(source, value.end)
  };
}
function scanToml(source) {
  const tables = [];
  const entries = [];
  let scope = [];
  let start = source.startsWith("\uFEFF") ? 1 : 0;
  while (start < source.length) {
    const pos = skipSpaces(source, start);
    if (source[pos] === "[") {
      const closer = source[pos + 1] === "[" ? "]]" : "]";
      const { path: path2, end } = readKey(source, pos + closer.length);
      if (!source.startsWith(closer, end)) throw new SyntaxError(`Incomplete TOML table at offset ${start}`);
      scope = path2;
      const next = lineEnd(source, end + closer.length);
      tables.push({ path: path2, start, end: next });
      start = next;
    } else if (pos === source.length || /[#\r\n]/.test(source[pos])) {
      start = lineEnd(source, pos);
    } else {
      const entry = readAssignment(source, start, scope, false);
      entries.push(entry);
      start = entry.end;
    }
  }
  return { tables, entries };
}
function skipInlineTrivia(source, start) {
  while (start < source.length) {
    if (source[start] === "#") start = lineEnd(source, start);
    else if (/[ \t\r\n]/.test(source[start])) start += 1;
    else break;
  }
  return start;
}
function inlineEntries(source, parent) {
  const entries = [];
  let start = skipInlineTrivia(source, parent.value.start + 1);
  let before;
  while (start < parent.value.end - 1) {
    const entry = readAssignment(source, start, parent.path, true);
    const comma = skipInlineTrivia(source, entry.end);
    const after = source[comma] === "," ? comma : void 0;
    entry.commas = { before, after };
    entry.outerStart = parent.outerStart;
    entries.push(entry);
    if (after === void 0) break;
    before = after;
    start = skipInlineTrivia(source, after + 1);
  }
  return entries;
}
function closestAssignment(source, entries, path2) {
  for (const entry of entries) {
    if (!isPrefix(entry.path, path2)) continue;
    if (!samePath(entry.path, path2) && source[entry.value.start] === "{") {
      return closestAssignment(source, inlineEntries(source, entry), path2) ?? entry;
    }
    return entry;
  }
  return void 0;
}
function findInlineInPath(source, entries, path2) {
  for (const entry of entries) {
    if (entry.commas && isPrefix(path2, entry.path)) return entry;
    if (isPrefix(entry.path, path2) && source[entry.value.start] === "{") {
      const match = findInlineInPath(source, inlineEntries(source, entry), path2);
      if (match) return match;
    }
  }
  return void 0;
}
function editAll(source, edits) {
  for (const edit of edits.sort((left, right) => right.start - left.start)) {
    source = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
  }
  return source;
}
function commentsIn(source, span) {
  let text = "";
  for (let pos = span.start; pos < span.end; pos += 1) {
    if (source[pos] === '"' || source[pos] === "'") {
      pos = quotedEnd(source, pos) - 1;
    } else if (source[pos] === "#") {
      const start = Math.max(span.start, source.lastIndexOf("\n", pos - 1) + 1);
      const end = Math.min(span.end, lineEnd(source, pos));
      text += source.slice(start, skipSpaces(source, start)) + source.slice(pos, end);
      pos = end - 1;
    }
  }
  return text;
}
function removePath(source, path2) {
  let document = scanToml(source);
  const direct = [...document.tables, ...document.entries].filter((entry) => isPrefix(path2, entry.path));
  source = editAll(source, direct.map(({ start, end }) => ({ start, end, text: commentsIn(source, { start, end }) })));
  if (direct.length) document = scanToml(source);
  let nested = findInlineInPath(source, document.entries, path2);
  while (nested) {
    const { start, end, outerStart, commas } = nested;
    const comma = commas?.after ?? commas?.before;
    const edits = [{ start, end, text: "" }];
    if (comma !== void 0) edits.push({ start: comma, end: comma + 1, text: "" });
    const comments = commentsIn(source, { start, end });
    if (comments) edits.push({ start: outerStart, end: outerStart, text: comments });
    source = editAll(source, edits);
    nested = findInlineInPath(source, scanToml(source).entries, path2);
  }
  return source;
}
function basicString(value) {
  return JSON.stringify(value).replace(/\u007f/g, "\\u007F");
}
function pathString(value) {
  return /['\x00-\x1f\x7f]/.test(value) ? basicString(value) : `'${value}'`;
}
function keyString(path2) {
  return path2.map((key) => /^[A-Za-z0-9_-]+$/.test(key) ? key : basicString(key)).join(".");
}
function insertLines(source, at, lines, newline) {
  const before = source.slice(0, at);
  const prefix = before && before !== "\uFEFF" && !before.endsWith("\n") ? newline : "";
  return before + prefix + lines + newline + source.slice(at);
}
function setValue(source, path2, value) {
  const { tables, entries } = scanToml(source);
  const closest = closestAssignment(source, entries, path2);
  if (closest) {
    if (samePath(closest.path, path2)) {
      const comments = commentsIn(source, closest.value);
      return editAll(source, [
        { ...closest.value, text: value },
        { start: closest.outerStart, end: closest.outerStart, text: comments }
      ]);
    }
    if (source[closest.value.start] !== "{") {
      throw new SyntaxError(`Expected TOML table at ${keyString(closest.path)}`);
    }
    const last = inlineEntries(source, closest).at(-1);
    const insertion = last?.commas?.after ?? last?.end ?? closest.value.start + 1;
    const added = `${keyString(path2.slice(closest.path.length))} = ${value}`;
    const text = last ? `, ${added}` : ` ${added} `;
    return editAll(source, [{ start: insertion, end: insertion, text }]);
  }
  const newline = /\r?\n/.exec(source)?.[0] ?? "\n";
  const parent = path2.slice(0, -1);
  const table = tables.find((candidate) => samePath(candidate.path, parent));
  if (table) {
    const last = entries.findLast((entry) => entry.scope === table.path);
    return insertLines(source, last?.end ?? table.end, `${keyString(path2.slice(-1))} = ${value}`, newline);
  }
  const dotted = entries.find((entry) => entry.scope.length < parent.length && isPrefix(parent, entry.path));
  if (dotted) {
    return insertLines(source, dotted.end, `${keyString(path2.slice(dotted.scope.length))} = ${value}`, newline);
  }
  const separator = source.replace(/^\uFEFF/, "") && !/(?:\r?\n){2}$/.test(source) ? newline : "";
  return insertLines(source, source.length, `${separator}[${keyString(parent)}]${newline}${keyString(path2.slice(-1))} = ${value}`, newline);
}
function updateCodexConfigToml(tomlContent, options) {
  let source = setValue(tomlContent, ["features", "mcp_2026_07_28"], "true");
  source = setValue(source, ["features", "tui_extensions_statusline"], "true");
  const provider = closestAssignment(source, scanToml(source).entries, PROVIDER);
  if (!provider || !samePath(provider.path, PROVIDER)) source = removePath(source, PROVIDER);
  source = setValue(source, PROVIDER, `{ server = ${basicString(options.serverName)}, tool = ${basicString(options.toolName)} }`);
  const server = ["mcp_servers", options.serverName];
  for (const key of [...HTTP_ONLY_FIELDS, "enabled"]) {
    source = removePath(source, [...server, key]);
  }
  source = setValue(source, [...server, "command"], pathString(options.nodePath));
  source = setValue(source, [...server, "args"], `[${pathString(options.bundlePath)}]`);
  return setValue(source, [...server, "env", "CODEX_MCP_PROTOCOL_VERSION"], basicString(MCP_PROTOCOL_VERSION));
}
function removeCodexConfigToml(tomlContent, serverName) {
  const key = [...PROVIDER, "server"];
  const provider = closestAssignment(tomlContent, scanToml(tomlContent).entries, key);
  const removeProvider = provider && samePath(provider.path, key) && decodeString(tomlContent.slice(provider.value.start, provider.value.end)) === serverName;
  const source = removeProvider ? removePath(tomlContent, PROVIDER) : tomlContent;
  return removePath(source, ["mcp_servers", serverName]);
}
function codexDirectory() {
  return process.env.CODEX_HOME || join4(homedir4(), ".codex");
}
function readConfig(filePath) {
  try {
    return readFileSync4(filePath, "utf8");
  } catch (error2) {
    if (error2.code === "ENOENT") return "";
    throw error2;
  }
}
function writeConfig(filePath, content) {
  let target = filePath;
  let mode = 384;
  try {
    target = realpathSync(filePath);
    mode = statSync4(target).mode & 511;
  } catch (error2) {
    if (error2.code !== "ENOENT") throw error2;
  }
  mkdirSync2(dirname4(target), { recursive: true });
  const temporary = `${target}.${process.pid}-${randomUUID3()}.tmp`;
  try {
    writeFileSync2(temporary, content, { encoding: "utf8", flag: "wx", mode });
    renameSync2(temporary, target);
  } catch (error2) {
    try {
      unlinkSync2(temporary);
    } catch {
    }
    throw error2;
  }
}
function resolveStableNodePath(explicit) {
  const candidate = explicit ?? process.execPath;
  try {
    return realpathSync(candidate);
  } catch {
    return candidate;
  }
}
function installStatusline(options) {
  const configPath = resolve3(options.configTomlPath ?? join4(codexDirectory(), "config.toml"));
  const current = readConfig(configPath);
  const next = updateCodexConfigToml(current, {
    serverName: ENTRYPOINTS.SERVER_NAME,
    toolName: ENTRYPOINTS.TOOL_NAME,
    nodePath: resolveStableNodePath(options.nodePath),
    bundlePath: resolve3(options.bundlePath)
  });
  if (next !== current) writeConfig(configPath, next);
  return { configPath };
}
function uninstallStatusline(options = {}) {
  const configPath = resolve3(options.configTomlPath ?? join4(codexDirectory(), "config.toml"));
  const current = readConfig(configPath);
  const next = removeCodexConfigToml(current, ENTRYPOINTS.SERVER_NAME);
  if (next !== current) writeConfig(configPath, next);
  return { configPath, changed: next !== current };
}

// src/index.ts
function parseFlagValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  const prefixed = args.find((a) => a.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : void 0;
}
function parsePositiveWidth(raw) {
  if (!raw || !/^\d+$/.test(raw.trim())) return void 0;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isSafeInteger(n) && n >= 40 && n <= 300 ? n : void 0;
}
function printHelp() {
  console.log(`codex-cometix \u2014 agy-zh-pack & CCometixLine aligned Custom Statusline for Codex CLI (v0.174.0+ / v0.175.0)

Usage:
  codex-cometix                             Start pure MCP 2026-07-28 stdio statusline server
  codex-cometix preview [options]           Preview statusline directly in terminal (includes demo eggLink)
    --preset <default|minimal>              Override layout preset (2-line default / 1-line minimal)
    --skin <plain|pill|powerline|bracket>   Override skin (default: plain)
    --palette <name>                        Override palette (default: cometix; 8 Dark + 8 Light + terminal)
    --glyphs <nerd|unicode|ascii>           Override glyph tier (default: nerd)
    --context <gauge|bar|text>              Override context widget (default: gauge)
    --quota-bar <thin|pace|shapes|blocks|none> Override quota bar style (default: thin)
    --egg-label <text> --egg-href <url>     Customize rightmost hyperlink slot (2-5 CJK chars + http(s) URL)
    --no-egg                                Hide demo hyperlink slot in preview
    --all                                   Full showcase: all 4 skins x all 17 dark/light palettes + bar styles
    --all-skins                             Compare all 4 skins
    --all-palettes                          Compare all 9 dark palettes (combine with --light for 8 light palettes)
    --light                                 Show light palette set with --all-palettes
    --card                                  Paint palette surface color as preview card background
    --width <40..300>                       Simulate terminal width
  codex-cometix install                     Configure $CODEX_HOME/config.toml (MCP 2026-07-28 + statusline)
  codex-cometix uninstall                   Remove codex-cometix from $CODEX_HOME/config.toml
  codex-cometix sync-prices [--if-stale]    Sync model prices from models.dev (LiteLLM fallback) to local cache
`);
}
async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd || cmd === "mcp" || cmd === "serve") {
    const configLoader = new ConfigLoader();
    const git = new GitCollector();
    const ledger = new CostLedger();
    const priceSyncer = new PriceSyncer();
    const tracker = new SessionTracker({ git, ledger, priceSyncer });
    process.on("exit", () => {
      tracker.dispose();
    });
    startMcpServer({
      serverVersion: "2.1.0",
      render: (state) => {
        const config = configLoader.get();
        const ctx = tracker.buildRenderContext(state, config);
        return renderStatusline(ctx);
      }
    });
    return;
  }
  if (cmd === "-h" || cmd === "--help" || cmd === "help") {
    printHelp();
    return;
  }
  if (cmd === "preview") {
    const configLoader = new ConfigLoader();
    const loaded = configLoader.get();
    await runPreview(loaded ?? DEFAULT_CONFIG, {
      preset: parseFlagValue(args, "--preset"),
      skin: parseFlagValue(args, "--skin"),
      palette: parseFlagValue(args, "--palette"),
      glyphs: parseFlagValue(args, "--glyphs"),
      contextWidget: parseFlagValue(args, "--context"),
      quotaBar: parseFlagValue(args, "--quota-bar"),
      eggLabel: parseFlagValue(args, "--egg-label"),
      eggHref: parseFlagValue(args, "--egg-href"),
      noEgg: args.includes("--no-egg"),
      all: args.includes("--all"),
      allSkins: args.includes("--all-skins"),
      allPalettes: args.includes("--all-palettes"),
      light: args.includes("--light"),
      card: args.includes("--card"),
      width: parsePositiveWidth(parseFlagValue(args, "--width"))
    });
    return;
  }
  if (cmd === "install") {
    const currentFile = fileURLToPath(import.meta.url);
    const bundlePath = currentFile.endsWith(".mjs") ? currentFile : path.resolve(path.dirname(currentFile), "../dist/index.mjs");
    const result = installStatusline({ bundlePath });
    console.log(`Installed codex-cometix (MCP 2026-07-28) -> ${result.configPath}`);
    console.log("Restart Codex CLI or run /statusline to activate Cometix \xB7 Statusline.");
    return;
  }
  if (cmd === "uninstall") {
    const result = uninstallStatusline();
    console.log(
      result.changed ? `Removed codex-cometix from ${result.configPath}` : `codex-cometix was not present in ${result.configPath}`
    );
    return;
  }
  if (cmd === "sync-prices") {
    const syncer = new PriceSyncer();
    const force = !args.includes("--if-stale");
    const result = await syncer.syncNow({ force });
    if (result.ok) {
      if (result.skipped) {
        console.log(`Prices cache is already fresh -> ${result.cachePath}`);
      } else {
        console.log(
          `Synced ${result.modelCount ?? 0} model prices from ${result.source} -> ${result.cachePath}`
        );
      }
      return;
    }
    console.error(`Failed to sync model prices: ${result.error ?? "unknown error"}`);
    process.exitCode = 1;
    return;
  }
  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exitCode = 1;
}
void main();
