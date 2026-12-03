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
var MCP_VERSIONS = {
  MODERN: "2026-07-28",
  LEGACY: "2025-06-18",
  SUPPORTED: ["2026-07-28", "2025-06-18"]
};
var VALID_JUSTIFY = /* @__PURE__ */ new Set(["start", "center", "end", "between"]);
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
function inspectUiTree(tree) {
  const json = JSON.stringify(tree);
  const jsonBytes = Buffer.byteLength(json, "utf8");
  if (tree === null) {
    return { nodes: 0, maxDepth: 0, textBytes: 0, jsonBytes, valid: true };
  }
  let nodes = 0;
  let maxDepth = 0;
  let textBytes = 0;
  const stack = [{ node: tree, depth: 0 }];
  while (stack.length > 0) {
    const current = stack.pop();
    nodes += 1;
    if (current.depth > maxDepth) maxDepth = current.depth;
    if (typeof current.node === "string") {
      if (new RegExp("\\p{Cs}", "u").test(current.node)) {
        return {
          nodes,
          maxDepth,
          textBytes,
          jsonBytes,
          valid: false,
          reason: "Invalid lone surrogate in text leaf"
        };
      }
      textBytes += Buffer.byteLength(current.node, "utf8");
      continue;
    }
    if (current.node.type === "link") {
      if (!isValidLinkHref(current.node.props?.href)) {
        return {
          nodes,
          maxDepth,
          textBytes,
          jsonBytes,
          valid: false,
          reason: `Invalid link href: ${String(current.node.props?.href)}`
        };
      }
    }
    if (current.node.type === "row") {
      const gap = current.node.props.gap;
      if (!Number.isSafeInteger(gap) || gap < 0) {
        return {
          nodes,
          maxDepth,
          textBytes,
          jsonBytes,
          valid: false,
          reason: `Invalid row gap: ${String(gap)}`
        };
      }
      const justify = current.node.props.justify;
      if (justify !== void 0 && !VALID_JUSTIFY.has(justify)) {
        return {
          nodes,
          maxDepth,
          textBytes,
          jsonBytes,
          valid: false,
          reason: `Invalid row justify: ${String(justify)}`
        };
      }
    }
    for (const child of current.node.children) {
      if (child !== null) {
        stack.push({ node: child, depth: current.depth + 1 });
      }
    }
  }
  if (jsonBytes > CODEX_LIMITS.MAX_JSON_BYTES) {
    return { nodes, maxDepth, textBytes, jsonBytes, valid: false, reason: `JSON ${jsonBytes}B > 64KiB` };
  }
  if (nodes > CODEX_LIMITS.MAX_NODES) {
    return { nodes, maxDepth, textBytes, jsonBytes, valid: false, reason: `Nodes ${nodes} > 256` };
  }
  if (maxDepth > CODEX_LIMITS.MAX_DEPTH) {
    return { nodes, maxDepth, textBytes, jsonBytes, valid: false, reason: `Depth ${maxDepth} > 16` };
  }
  if (textBytes > CODEX_LIMITS.MAX_TEXT_BYTES) {
    return { nodes, maxDepth, textBytes, jsonBytes, valid: false, reason: `Text ${textBytes}B > 16KiB` };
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
  return isNonNegNum(rate.inputPerMillion) && isNonNegNum(rate.cachedInputPerMillion) && isNonNegNum(rate.outputPerMillion);
}
function estimateTokenCostUsd(usage, rate) {
  if (!usage || !isModelPriceRate(rate)) return null;
  const tokens = (value) => isNonNegNum(value) ? value : 0;
  const input = (tokens(usage.other_input_tokens) + tokens(usage.cache_write_input_tokens)) / 1e6;
  const cached = tokens(usage.cache_read_input_tokens) / 1e6;
  const output = tokens(usage.output_tokens) / 1e6;
  if (input === 0 && cached === 0 && output === 0) return null;
  const usd = input * rate.inputPerMillion + cached * rate.cachedInputPerMillion + output * rate.outputPerMillion;
  return Number.isFinite(usd) ? usd : null;
}
function extractPriceRate(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const obj = raw;
  if (isModelPriceRate(obj)) {
    return {
      inputPerMillion: obj.inputPerMillion,
      cachedInputPerMillion: obj.cachedInputPerMillion,
      outputPerMillion: obj.outputPerMillion
    };
  }
  const input = obj.input_per_million ?? obj.input_cost_per_million ?? obj.in;
  const cached = obj.cached_input_per_million ?? obj.cache_read_per_million ?? obj.cache ?? input;
  const output = obj.output_per_million ?? obj.output_cost_per_million ?? obj.out;
  if (isNonNegNum(input) && isNonNegNum(cached) && isNonNegNum(output)) {
    return {
      inputPerMillion: input,
      cachedInputPerMillion: cached,
      outputPerMillion: output
    };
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
function matchPrice(modelId, displayName, prices) {
  const id = typeof modelId === "string" ? normalizeModelKey(modelId) : "";
  const name = typeof displayName === "string" ? normalizeModelKey(displayName) : "";
  let best = null;
  let bestLength = 0;
  let bestRank = 0;
  for (const [key, rate] of Object.entries(prices)) {
    const rank = id === key ? 4 : id.startsWith(key) ? 3 : id.includes(key) ? 2 : name.includes(key) ? 1 : 0;
    if (rank === 0 || key.length < bestLength || key.length === bestLength && rank <= bestRank) continue;
    best = rate;
    bestLength = key.length;
    bestRank = rank;
  }
  return best;
}
var LocalModelsRegistry = class {
  modelsCachePath;
  externalPricesPath;
  modelsCacheVer;
  externalPricesVer;
  cachedModels = /* @__PURE__ */ new Map();
  externalPriceTiers = /* @__PURE__ */ new Map();
  constructor(options = {}) {
    this.modelsCachePath = options.modelsCachePath;
    this.externalPricesPath = options.externalPricesPath;
  }
  resolveModelsPath() {
    return this.modelsCachePath ?? getCodexModelsCachePath();
  }
  resolvePricesPath() {
    return this.externalPricesPath ?? getExternalPricesPath();
  }
  refreshModelsCache() {
    const filePath = this.resolveModelsPath();
    try {
      const stat2 = statSync(filePath, { bigint: true, throwIfNoEntry: false });
      if (!stat2?.isFile()) {
        this.modelsCacheVer = void 0;
        this.cachedModels.clear();
        return;
      }
      const ver = `${filePath}:${stat2.mtimeNs}/${stat2.ctimeNs}/${stat2.ino}/${stat2.size}`;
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
  refreshExternalPrices() {
    const filePath = this.resolvePricesPath();
    try {
      const stat2 = statSync(filePath, { bigint: true, throwIfNoEntry: false });
      if (!stat2?.isFile()) {
        this.externalPricesVer = void 0;
        this.externalPriceTiers.clear();
        return;
      }
      const ver = `${filePath}:${stat2.mtimeNs}/${stat2.ctimeNs}/${stat2.ino}/${stat2.size}`;
      if (ver === this.externalPricesVer) return;
      const parsed = JSON.parse(readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
      const sourceMap = parsed && typeof parsed.models === "object" && parsed.models !== null && !Array.isArray(parsed.models) ? parsed.models : parsed;
      const next = /* @__PURE__ */ new Map();
      for (const [key, val] of Object.entries(sourceMap ?? {})) {
        const tiers = parsePriceTiers(val);
        if (tiers.length > 0) {
          next.set(normalizeModelKey(key), tiers);
        }
      }
      this.externalPriceTiers = next;
      this.externalPricesVer = ver;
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
    const price = pricing ? matchPrice(modelId, displayName, this.mergedPricingOverrides(pricing.overrides, pricing.nowMs)) : null;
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
    return this.mergedPricingOverrides(userOverrides, nowMs);
  }
  mergedPricingOverrides(userOverrides, nowMs) {
    this.refreshExternalPrices();
    const merged = {};
    for (const [key, meta] of this.cachedModels.entries()) {
      if (meta.pricing) merged[key] = meta.pricing;
    }
    const todayKey = pricingDateKey(nowMs);
    for (const [key, tiers] of this.externalPriceTiers.entries()) {
      const active = tiers.find((t) => t.untilDate === null || todayKey < t.untilDate);
      if (active) merged[key] = active.rate;
    }
    if (userOverrides) {
      for (const [rawKey, rate] of Object.entries(userOverrides)) {
        const norm = normalizeModelKey(rawKey);
        if (norm && isModelPriceRate(rate)) merged[norm] = rate;
      }
    }
    return merged;
  }
};

// src/config/schema.ts
var PRESETS = ["default", "minimal"];
var SKINS = ["plain", "pill", "powerline", "bracket"];
var PALETTES = [
  "terminal",
  "catppuccin-mocha",
  "catppuccin-latte",
  "tokyo-night",
  "rose-pine",
  "gruvbox-dark",
  "gruvbox-light",
  "nord",
  "cometix-dark",
  "cometix-light"
];
var GLYPHS = ["nerd", "unicode", "ascii"];
var PERCENT_MODES = ["used", "remaining"];
var CONTEXT_WIDGETS = ["bar", "gauge", "text"];
var DEFAULT_CONFIG = Object.freeze({
  preset: "default",
  skin: "plain",
  palette: "terminal",
  glyphs: "nerd",
  percentMode: "used",
  contextWidget: "bar",
  barWidth: 8,
  quotaBarWidth: 6,
  eggLink: null,
  modules: Object.freeze({
    runState: true,
    permissions: true,
    dir: true,
    git: true,
    gitLines: true,
    cache: true,
    quotas: true,
    paceBar: true,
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
    const { inputPerMillion, cachedInputPerMillion, outputPerMillion } = value;
    return [[key.trim(), { inputPerMillion, cachedInputPerMillion, outputPerMillion }]];
  });
  const egg = object(config.eggLink);
  const label = typeof egg?.label === "string" ? egg.label.replace(/[\p{Cc}\p{Cs}\s]+/gu, " ").trim() : "";
  const href = egg?.href;
  const labelCols = [...label].reduce((sum, ch) => {
    const cp = ch.codePointAt(0) ?? 0;
    const wide = cp >= 4352 && cp <= 4447 || cp >= 11904 && cp <= 42191 || cp >= 44032 && cp <= 55203 || cp >= 63744 && cp <= 64255 || cp >= 65040 && cp <= 65135 || cp >= 65280 && cp <= 65376 || cp >= 65504 && cp <= 65510 || cp >= 131072 && cp <= 262141;
    return sum + (wide ? 2 : 1);
  }, 0);
  return {
    preset: select(config.preset, PRESETS, DEFAULT_CONFIG.preset),
    skin: select(config.skin, SKINS, DEFAULT_CONFIG.skin),
    palette: select(config.palette, PALETTES, DEFAULT_CONFIG.palette),
    glyphs: select(config.glyphs, GLYPHS, DEFAULT_CONFIG.glyphs),
    percentMode: select(config.percentMode, PERCENT_MODES, DEFAULT_CONFIG.percentMode),
    contextWidget: select(config.contextWidget, CONTEXT_WIDGETS, DEFAULT_CONFIG.contextWidget),
    barWidth: width(config.barWidth, DEFAULT_CONFIG.barWidth),
    quotaBarWidth: width(config.quotaBarWidth, DEFAULT_CONFIG.quotaBarWidth),
    eggLink: label && labelCols >= 1 && labelCols <= 10 && isValidLinkHref(href) ? { label, href } : null,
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
      const stat2 = statSync2(this.filePath, { bigint: true, throwIfNoEntry: false });
      if (stat2?.isFile()) {
        const version = `${stat2.mtimeNs}/${stat2.ctimeNs}/${stat2.ino}/${stat2.size}`;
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
import { resolve } from "node:path";
import { promisify } from "node:util";
var execFileAsync = promisify(execFile);
var MAX_CACHED_CWDS = 64;
var IDLE_MS = 30 * 60 * 1e3;
var MAX_REFRESHES = 3;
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
      setImmediate(() => {
        void this.refresh(key, entry, controller.signal, nowMs);
      });
    }
    return entry.snapshot;
  }
  dispose() {
    this.disposed = true;
    for (const entry of this.entries.values()) entry.controller?.abort();
    this.entries.clear();
  }
  async refresh(cwd, entry, signal, nowMs) {
    const run = async (...args) => {
      const { stdout } = await execFileAsync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args], {
        cwd,
        windowsHide: true,
        timeout: this.timeoutMs,
        signal,
        encoding: "utf8",
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, LC_ALL: "C", LANGUAGE: "C" }
      });
      return stdout;
    };
    try {
      if (signal.aborted) return;
      const stdout = await run("status", "--porcelain=v2", "--branch", "--untracked-files=normal", "-z");
      const status = parseGitPorcelainV2(stdout);
      const worktree = await run("rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir").then((paths) => {
        const [gitDir, commonDir] = paths.trimEnd().split(/\r?\n/);
        return Boolean(gitDir && commonDir && resolve(cwd, gitDir) !== resolve(cwd, commonDir));
      }).catch(() => entry.snapshot?.worktree ?? false);
      if (signal.aborted) return;
      const changes = await this.collectChanges(run, stdout.includes("# branch.oid (initial)"), status).catch(() => ({ added: entry.snapshot?.added ?? 0, deleted: entry.snapshot?.deleted ?? 0 }));
      if (!signal.aborted) {
        entry.snapshot = { isRepo: true, ...status, ...changes, worktree, updatedAt: nowMs ?? Date.now() };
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
          updatedAt: nowMs ?? Date.now()
        };
      }
    } finally {
      entry.expiresAt = (nowMs ?? Date.now()) + this.ttlMs;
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
import { mkdirSync, readdirSync, readFileSync as readFileSync3, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import { homedir as homedir3 } from "node:os";
import { basename, dirname, join as join3, resolve as resolve2 } from "node:path";
var WRITE_DELAY_MS = 150;
var REFRESH_INTERVAL_MS = 4e3;
var STALE_LOCK_MS = 6e4;
var HISTORY_DAYS = 30;
var MAX_INACTIVE_BASELINES = 2048;
var DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
function getLedgerPath() {
  return process.env.CODEX_COMETIX_LEDGER || join3(process.env.CODEX_HOME || join3(homedir3(), ".codex"), "cometix-ledger.json");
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
function decodeCheckpoint(value) {
  if (isAmount(value)) return { legacy: value };
  if (!isObject(value)) return void 0;
  const native = isAmount(value.native) ? value.native : void 0;
  const estimated = isAmount(value.estimated) ? value.estimated : void 0;
  const legacy = isAmount(value.legacy) ? value.legacy : void 0;
  return native === void 0 && estimated === void 0 && legacy === void 0 ? void 0 : { native, estimated, legacy };
}
function higher(a, b) {
  return a === void 0 ? b : b === void 0 ? a : Math.max(a, b);
}
function mergeAmounts(previous, incoming) {
  if (!previous) return incoming;
  const native = higher(previous.native, incoming.native);
  const estimated = higher(previous.estimated, incoming.estimated);
  const legacy = higher(previous.legacy, incoming.legacy);
  if (native === previous.native && estimated === previous.estimated && legacy === previous.legacy) return previous;
  return { native, estimated, legacy };
}
function codeOf(error2) {
  return error2?.code;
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
  days = /* @__PURE__ */ new Map();
  baselines = /* @__PURE__ */ new Map();
  retainedFrom = "";
  total;
  revision = 0;
  savedRevision = 0;
  timer;
  writing = false;
  lastDiskRead = Date.now();
  constructor(filePath = getLedgerPath()) {
    this.filePath = resolve2(filePath);
    this.directory = dirname(this.filePath);
    this.lockPath = `${this.filePath}.lock`;
    this.pendingPrefix = `${basename(this.filePath)}.`;
    quiet(() => {
      this.mergeFromDiskSync();
    });
  }
  record(threadId, sessionCostUsd, source = "native", nowMs = Date.now()) {
    if (threadId && isAmount(sessionCostUsd) && this.setCheckpoint(localDateKey(nowMs), threadId, { [source]: sessionCostUsd })) {
      this.revision += 1;
      this.scheduleWrite();
    }
    return this.getTodayTotal(nowMs);
  }
  getTodayTotal(nowMs = Date.now()) {
    const now = Date.now();
    if (!this.writing && !this.timer && now - this.lastDiskRead >= REFRESH_INTERVAL_MS) {
      this.lastDiskRead = now;
      void this.mergeFromDisk().catch(() => {
      });
    }
    const day = localDateKey(nowMs);
    if (day === this.total?.day) return this.total.cost;
    this.compactHistory(nowMs);
    const previous = /* @__PURE__ */ new Map();
    const today = this.days.get(day);
    let cost = 0;
    if (today) {
      for (const [pastDay, threads] of this.days) {
        if (pastDay >= day) continue;
        for (const [thread, amounts] of threads) {
          if (today.has(thread)) previous.set(thread, mergeAmounts(previous.get(thread), amounts));
        }
      }
      for (const [thread, amounts] of today) {
        const earlier = mergeAmounts(this.baselines.get(thread)?.amounts, previous.get(thread) ?? {});
        if (amounts.native !== void 0) {
          const legacy = earlier.legacy ?? 0;
          const baseline = earlier.native ?? (legacy <= amounts.native ? legacy : 0);
          cost += Math.max(0, amounts.native - baseline);
        } else if (earlier.native === void 0) {
          const cumulative = higher(amounts.estimated, amounts.legacy) ?? 0;
          cost += Math.max(0, cumulative - (higher(earlier.estimated, earlier.legacy) ?? 0));
        }
      }
    }
    this.total = { day, cost };
    return cost;
  }
  flushSync() {
    clearTimeout(this.timer);
    this.timer = void 0;
    if (this.savedRevision === this.revision) return;
    let locked = false;
    let temporary;
    try {
      mkdirSync(this.directory, { recursive: true });
      try {
        mkdirSync(this.lockPath);
        locked = true;
      } catch (error2) {
        if (codeOf(error2) !== "EEXIST") throw error2;
      }
      const pending = locked ? this.mergeFromDiskSync() : [];
      const target = locked ? this.filePath : `${this.filePath}.${process.pid}-${randomUUID()}.pending`;
      temporary = `${target}.${randomUUID()}.tmp`;
      writeFileSync(temporary, this.serialize(), { flag: "wx", mode: 384 });
      renameSync(temporary, target);
      temporary = void 0;
      this.savedRevision = this.revision;
      for (const path2 of pending) quiet(() => unlinkSync(path2));
    } catch {
      this.scheduleWrite();
    } finally {
      if (temporary) quiet(() => unlinkSync(temporary));
      if (locked) quiet(() => rmdirSync(this.lockPath));
    }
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
    const amounts = mergeAmounts(previous?.amounts, incoming);
    const lastDay = previous && previous.lastDay > day ? previous.lastDay : day;
    if (previous && amounts === previous.amounts && lastDay === previous.lastDay) return false;
    this.baselines.set(thread, { lastDay, amounts });
    this.total = void 0;
    return true;
  }
  foldHistory() {
    let changed = false;
    for (const [day, threads] of this.days) {
      if (day >= this.retainedFrom) continue;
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
      data = JSON.parse(text);
    } catch {
      return;
    }
    if (!isObject(data)) return;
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
    if (!isObject(days)) return;
    for (const [day, threads] of Object.entries(days)) {
      if (!DAY_KEY.test(day) || !isObject(threads)) continue;
      for (const [thread, value] of Object.entries(threads)) {
        const amounts = decodeCheckpoint(value);
        if (thread && amounts) this.setCheckpoint(day, thread, amounts);
      }
    }
  }
  pendingFiles(names) {
    return names.filter((name) => name.startsWith(this.pendingPrefix) && /^\d+-[0-9a-f-]{36}\.pending$/.test(name.slice(this.pendingPrefix.length))).map((name) => join3(this.directory, name));
  }
  mergeFromDiskSync() {
    const pending = this.pendingFiles(readOptional(() => readdirSync(this.directory), []));
    for (const path2 of pending) this.merge(readOptional(() => readFileSync3(path2, "utf8"), ""));
    this.merge(readOptional(() => readFileSync3(this.filePath, "utf8"), ""));
    this.trimInactiveBaselines();
    this.lastDiskRead = Date.now();
    return pending;
  }
  async mergeFromDisk() {
    const pending = this.pendingFiles(await readOptionalAsync(() => readdir(this.directory), []));
    const records = await Promise.all(pending.map((path2) => readOptionalAsync(() => readFile(path2, "utf8"), "")));
    for (const record2 of records) this.merge(record2);
    this.merge(await readOptionalAsync(() => readFile(this.filePath, "utf8"), ""));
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
    if (this.writing || this.timer || this.savedRevision === this.revision) return;
    this.timer = setTimeout(() => {
      this.timer = void 0;
      void this.persist();
    }, WRITE_DELAY_MS);
    this.timer.unref();
  }
  async persist() {
    let locked = false;
    let temporary;
    this.writing = true;
    try {
      await mkdir(this.directory, { recursive: true });
      try {
        await mkdir(this.lockPath);
      } catch (error2) {
        if (codeOf(error2) !== "EEXIST") throw error2;
        const lock = await stat(this.lockPath);
        if (Date.now() - lock.mtimeMs >= STALE_LOCK_MS) await rmdir(this.lockPath);
        return;
      }
      locked = true;
      const pending = await this.mergeFromDisk();
      const revision = this.revision;
      temporary = `${this.filePath}.${process.pid}-${randomUUID()}.tmp`;
      await writeFile(temporary, this.serialize(), { flag: "wx", mode: 384 });
      await rename(temporary, this.filePath);
      temporary = void 0;
      this.savedRevision = Math.max(this.savedRevision, revision);
      await Promise.all(pending.map((path2) => unlink(path2).catch(() => {
      })));
    } catch {
    } finally {
      if (temporary) await unlink(temporary).catch(() => {
      });
      if (locked) await rmdir(this.lockPath).catch(() => {
      });
      this.writing = false;
      this.scheduleWrite();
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
    if (!window || !Number.isFinite(window.used_percent)) continue;
    const minutes = window.window_minutes;
    const label = minutes === 300 ? "5h" : minutes === 10080 ? "7d" : null;
    if (label === null || minutes === null || metrics.some((metric) => metric.label === label)) continue;
    const usedPct = clamp(window.used_percent, 100);
    const reset = counter(window.resets_at);
    const resetText = reset === null ? null : formatResetTime(reset, nowMs) || null;
    const resetsAt = resetText === null ? null : reset;
    const elapsedPct = computeElapsedPct(minutes, resetsAt, nowMs);
    metrics.push({
      label,
      usedPct,
      remainingPct: 100 - usedPct,
      elapsedPct,
      windowMinutes: minutes,
      resetsAt,
      resetText,
      paceDeltaPct: paceDelta(usedPct, elapsedPct)
    });
  }
  if (metrics[0]?.label === "7d" && metrics.length === 2) metrics.reverse();
  return metrics;
}
function selectQuotas(snapshots, nowMs) {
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
  threads = /* @__PURE__ */ new Map();
  noThreadTick = 0;
  constructor(options = {}) {
    this.git = options.git ?? new GitCollector();
    this.ledger = options.ledger ?? new CostLedger();
    this.modelsRegistry = options.modelsRegistry ?? new LocalModelsRegistry();
  }
  buildRenderContext(state, config, nowMs = Date.now()) {
    const thread = state.thread;
    const threadId = typeof thread?.id === "string" ? thread.id : "";
    const metrics = this.observeThread(threadId, nowMs);
    const usage = thread?.usage?.total;
    const nativeCost = counter(thread?.usage?.cost?.total_cost_usd);
    const { model, price } = this.modelsRegistry.resolveForRender(
      thread?.model?.id,
      thread?.model?.display_name,
      nativeCost === null && usage ? { overrides: config.pricingOverrides, nowMs } : void 0
    );
    const sessionUsd = nativeCost ?? estimateTokenCostUsd(usage, price);
    const estimated = sessionUsd !== null && nativeCost === null;
    const today = sessionUsd === null ? this.ledger.getTodayTotal(nowMs) : this.ledger.record(threadId, sessionUsd, estimated ? "estimated" : "native", nowMs);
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
      quotas: selectQuotas(state.account?.rate_limits, nowMs),
      cost: { sessionUsd, todayUsd: today > 0 ? today : null, estimated },
      timing: {
        turnElapsedSec: turnStartedAt === null ? null : Math.max(0, nowMs - turnStartedAt) / 1e3,
        sessionElapsedSec: metrics ? Math.max(0, nowMs - metrics.startedAt) / 1e3 : 0
      },
      animationTick: metrics ? ++metrics.tick : ++this.noThreadTick
    };
  }
  observeThread(threadId, nowMs) {
    for (const [id, metrics2] of this.threads) {
      if (nowMs - metrics2.lastSeenAt >= THREAD_IDLE_MS) this.threads.delete(id);
    }
    if (!threadId) return void 0;
    const metrics = this.threads.get(threadId) ?? { startedAt: nowMs, turnStartedAt: null, lastSeenAt: nowMs, tick: 0 };
    metrics.lastSeenAt = nowMs;
    this.threads.delete(threadId);
    this.threads.set(threadId, metrics);
    if (this.threads.size > MAX_THREADS) this.threads.delete(this.threads.keys().next().value);
    return metrics;
  }
  dispose() {
    this.git.dispose();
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
    worktree: "\uF1BB",
    ahead: "\u2191",
    behind: "\u2193",
    dirty: "*",
    barFull: "\u2588",
    barEmpty: "\u2591",
    paceCell: "\u2580",
    paceFast: "\u21E1",
    paceSlow: "\u21E3",
    paceEven: "\xB1",
    warnIcon: "\u26A0",
    pillLeft: "\uE0B6",
    pillRight: "\uE0B4",
    powerlineRight: "\uE0B0",
    powerlineLeft: "\uE0B2",
    runState: {
      starting: "\u2026",
      ready: "\u25CF",
      working: "\u2727",
      waiting: "\u25CC",
      thinking: "\u2727"
    },
    gaugeSteps: NERD_GAUGE
  },
  unicode: {
    mode: "unicode",
    sep: "\u2502",
    dot: "\xB7",
    worktree: "\u2442",
    ahead: "\u2191",
    behind: "\u2193",
    dirty: "*",
    barFull: "\u2588",
    barEmpty: "\u2591",
    paceCell: "\u2580",
    paceFast: "\u21E1",
    paceSlow: "\u21E3",
    paceEven: "\xB1",
    warnIcon: "\u26A0",
    pillLeft: "\uE0B6",
    pillRight: "\uE0B4",
    powerlineRight: "\uE0B0",
    powerlineLeft: "\uE0B2",
    runState: {
      starting: "\u2026",
      ready: "\u25CF",
      working: "\u2727",
      waiting: "\u25CC",
      thinking: "\u2727"
    },
    gaugeSteps: UNICODE_GAUGE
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
      thinking: "~"
    },
    gaugeSteps: []
  }
};
function getGlyphs(mode) {
  return GLYPH_SETS[mode] ?? GLYPH_SETS.nerd;
}
function pickGaugeGlyph(percent, glyphs) {
  const steps = glyphs.gaugeSteps;
  if (steps.length === 0) return null;
  const clamped = Math.min(100, Math.max(0, percent));
  const idx = Math.min(steps.length - 1, Math.floor(clamped / 100 * steps.length));
  return steps[idx];
}

// src/design/palettes.ts
function definePalette(id, light, [good, warn, crit, accent, muted, separator, ink, surface, onFill], [identity, workspace, vcs, context, quota, cost, cache, timing, system]) {
  return {
    id,
    light,
    good,
    warn,
    crit,
    accent,
    muted,
    separator,
    ink,
    surface,
    onFill,
    categories: {
      identity,
      workspace,
      vcs,
      context,
      quota,
      cost,
      cache,
      timing,
      system,
      custom: accent
    }
  };
}
var PALETTES2 = {
  terminal: definePalette(
    "terminal",
    false,
    ["green", "yellow", "red", "accent", "status-metadata", "white", "primary", "surface", "black"],
    ["cyan", "green", "blue", "magenta", "cyan", "yellow", "blue", "magenta", "status-metadata"]
  ),
  "catppuccin-mocha": definePalette(
    "catppuccin-mocha",
    false,
    ["#a6e3a1", "#f9e2af", "#f38ba8", "#89b4fa", "#6c7086", "#585b70", "#cdd6f4", "#1e1e2e", "#11111b"],
    ["#b4befe", "#94e2d5", "#74c7ec", "#cba6f7", "#fab387", "#f9e2af", "#89dceb", "#f2cdcd", "#7f849c"]
  ),
  "catppuccin-latte": definePalette(
    "catppuccin-latte",
    true,
    ["#40a02b", "#df8e1d", "#d20f39", "#1e66f5", "#9ca0b0", "#9ca0b0", "#4c4f69", "#eff1f5", "#eff1f5"],
    ["#7287fd", "#179299", "#209fb5", "#8839ef", "#fe640b", "#df8e1d", "#04a5e5", "#dd7878", "#8c8fa1"]
  ),
  "tokyo-night": definePalette(
    "tokyo-night",
    false,
    ["#9ece6a", "#e0af68", "#f7768e", "#7aa2f7", "#565f89", "#565f89", "#c0caf5", "#1a1b26", "#1a1b26"],
    ["#7aa2f7", "#9ece6a", "#7dcfff", "#bb9af7", "#ff9e64", "#e0af68", "#73daca", "#2ac3de", "#565f89"]
  ),
  "rose-pine": definePalette(
    "rose-pine",
    false,
    ["#9ccfd8", "#f6c177", "#eb6f92", "#c4a7e7", "#6e6a86", "#6e6a86", "#e0def4", "#191724", "#191724"],
    ["#c4a7e7", "#9ccfd8", "#31748f", "#ebbcba", "#f6c177", "#f6c177", "#9ccfd8", "#c4a7e7", "#908caa"]
  ),
  "gruvbox-dark": definePalette(
    "gruvbox-dark",
    false,
    ["#b8bb26", "#fabd2f", "#fb4934", "#83a598", "#928374", "#504945", "#ebdbb2", "#282828", "#282828"],
    ["#83a598", "#b8bb26", "#8ec07c", "#d3869b", "#fe8019", "#fabd2f", "#8ec07c", "#83a598", "#928374"]
  ),
  "gruvbox-light": definePalette(
    "gruvbox-light",
    true,
    ["#79740e", "#b57614", "#9d0006", "#076678", "#928374", "#d5c4a1", "#3c3836", "#fbf1c7", "#fbf1c7"],
    ["#076678", "#427b58", "#427b58", "#8f3f71", "#af3a03", "#9d0006", "#427b58", "#b57614", "#928374"]
  ),
  nord: definePalette(
    "nord",
    false,
    ["#a3be8c", "#ebcb8b", "#bf616a", "#88c0d0", "#4c566a", "#4c566a", "#d8dee9", "#2e3440", "#2e3440"],
    ["#88c0d0", "#a3be8c", "#81a1c1", "#b48ead", "#d08770", "#ebcb8b", "#8fbcbb", "#b48ead", "#616e88"]
  ),
  "cometix-dark": definePalette(
    "cometix-dark",
    false,
    ["#a6e3a1", "#f9e2af", "#f38ba8", "#89b4fa", "#7f849c", "#585b70", "#cdd6f4", "#1e1e2e", "#1e1e2e"],
    ["#b4befe", "#94e2d5", "#74c7ec", "#cba6f7", "#fab387", "#f5c2e7", "#89dceb", "#f2cdcd", "#7f849c"]
  ),
  "cometix-light": definePalette(
    "cometix-light",
    true,
    ["#40a02b", "#c9800f", "#d20f39", "#1e66f5", "#8c8fa1", "#c9c6bc", "#4c4f69", "#fffefb", "#ffffff"],
    ["#5c64d6", "#158a90", "#158a90", "#8839ef", "#e0620d", "#c03d8e", "#1b8fbf", "#c4566a", "#8c8fa1"]
  )
};
var PALETTE_IDS = Object.keys(PALETTES2);
function getPalette(id) {
  return PALETTES2[id] ?? PALETTES2.terminal;
}
function isHex(color) {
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
  if (!isHex(from) || !isHex(to)) return void 0;
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  const clamped = Math.min(1, Math.max(0, t));
  const out = a.map((v, i) => Math.round(v + (b[i] - v) * clamped).toString(16).padStart(2, "0"));
  return `#${out.join("")}`;
}
function relativeLuminance(color) {
  const [r, g, b] = hexToRgb(color).map((byte) => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrastRatio(fg, bg) {
  if (!isHex(fg) || !isHex(bg)) return null;
  const l1 = relativeLuminance(fg) + 0.05;
  const l2 = relativeLuminance(bg) + 0.05;
  return l1 > l2 ? l1 / l2 : l2 / l1;
}
function ensureReadable(fg, bg) {
  if (!bg) return fg;
  if (!isHex(fg) || !isHex(bg)) {
    return fg === bg ? "primary" : fg;
  }
  const bgLum = relativeLuminance(bg) + 0.05;
  const target = bgLum > 0.229 ? "#000000" : "#ffffff";
  for (let step = 0; step <= 8; step++) {
    const candidate = step === 0 ? fg : mixColor(fg, target, step / 8);
    const ratio = contrastRatio(candidate, bg);
    if (ratio !== null && ratio >= 4.5) return candidate;
  }
  return target;
}

// src/design/painter.ts
var NBSP = "\xA0";
function severityFromPct(usedPct) {
  if (usedPct >= 80) return "crit";
  if (usedPct >= 50) return "warn";
  return "normal";
}
function preserveEdgeSpaces(text) {
  return text.replace(/^ +| +$/g, (spaces) => NBSP.repeat(spaces.length));
}
function makeSpan(text, color, strong = false) {
  return {
    type: "text",
    props: strong ? { color, weight: "bold" } : { color },
    children: [preserveEdgeSpaces(text)]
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
  if (glyphs === "ascii" && (skin === "pill" || skin === "powerline")) {
    return "bracket";
  }
  return skin;
}
function paintMetricPieces(item, theme, glyphSet, segmentBg) {
  const p = theme.palette;
  const baseColor = p.categories[item.category];
  const hue = item.severity === "normal" ? baseColor : p[item.severity];
  const fg = ensureReadable(hue, segmentBg);
  const track = segmentBg ? mixColor(segmentBg, fg, 0.22) ?? p.muted : p.muted;
  const elapsedTone = (segmentBg ? mixColor(segmentBg, fg, 0.5) : mixColor(p.muted, p.ink, 0.5)) ?? "white";
  const quiet2 = segmentBg ? ensureReadable(mixColor(segmentBg, p.ink, 0.5) ?? p.muted, segmentBg) : p.muted;
  const roleColor = {
    Icon: ensureReadable(baseColor, segmentBg),
    Text: fg,
    Strong: fg,
    Empty: quiet2,
    Muted: quiet2,
    Sep: segmentBg ? quiet2 : p.separator,
    Good: ensureReadable(p.good, segmentBg),
    Bad: ensureReadable(p.crit, segmentBg)
  };
  const runs = [];
  for (const part of item.pieces) {
    let run;
    if (part.role === "Pace") {
      if (part.cells <= 0) continue;
      const bottom = part.elapsed ? elapsedTone : track;
      const isAscii = theme.glyphs === "ascii";
      const top = isAscii ? ensureReadable(part.used ? fg : p.ink, bottom) : part.used ? fg : track;
      const ch = isAscii ? part.used ? "=" : "-" : glyphSet.paceCell;
      run = { text: ch.repeat(part.cells), fg: top, bg: bottom };
    } else {
      if (!part.text) continue;
      const insetBg = part.inset && segmentBg ? track : void 0;
      const resolvedFg = part.role === "Fill" ? ensureReadable(part.severity === "normal" ? baseColor : p[part.severity], insetBg ?? segmentBg) : roleColor[part.role];
      run = {
        text: part.text,
        fg: insetBg && part.role === "Empty" ? insetBg : resolvedFg,
        bg: insetBg,
        strong: part.role === "Strong",
        href: part.role === "Fill" ? void 0 : part.href
      };
    }
    const prev = runs.at(-1);
    if (prev && prev.fg === run.fg && prev.bg === run.bg && prev.strong === run.strong && prev.href === run.href) {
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
function segmentBgFor(item, theme) {
  if (item.category === "custom") return void 0;
  if (theme.skin !== "pill" && theme.skin !== "powerline") return void 0;
  const p = theme.palette;
  const accent = item.severity === "normal" ? p.categories[item.category] : p[item.severity];
  return mixColor(p.surface, accent, p.light ? 0.16 : 0.22) ?? "black";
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
      const bg = segmentBgFor(item, theme);
      const content = paintMetricPieces(item, theme, glyphs, bg);
      if (bg) {
        const cap = makeSpan(glyphs.powerlineLeft, bg);
        children.push(previousBg2 ? makeSurface(previousBg2, [cap]) : cap);
        children.push(makeSurface(bg, [NBSP, ...content, NBSP]));
      } else {
        if (i > 0 && !previousBg2) children.push(NBSP);
        children.push(...content);
      }
      previousBg2 = bg;
    }
    return { type: "row", props: { gap: 0 }, children };
  }
  let previousBg;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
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
      children.push(makeSurface(bg, [NBSP, ...content, NBSP]));
    }
    previousBg = skin === "powerline" ? bg : void 0;
  }
  if (skin === "powerline" && previousBg) {
    children.push(makeSpan(glyphs.powerlineRight, previousBg));
  }
  return { type: "row", props: { gap: 0 }, children };
}

// src/design/renderer.ts
var GRAPHEMES = new Intl.Segmenter(void 0, { granularity: "grapheme" });
var WIDE_RE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}\p{Emoji_Presentation}\ufe0f\u20e3]/u;
var LINE_BREAK = {
  type: "row",
  props: { gap: 65536, justify: "start" },
  children: [
    { type: "text", children: [] },
    { type: "text", children: [] }
  ]
};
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
  return (raw ?? "").replace(/[\p{Cc}\p{Cs}\s]+/gu, " ").trim();
}
function clipText(text, limit, ascii, keepTail = false) {
  if (displayWidth(text) <= limit) return text;
  const mark = ascii ? "..." : "\u2026";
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
  if (amount >= 100) return `$${amount.toFixed(0)}`;
  if (amount >= 10) return `$${amount.toFixed(1)}`;
  if (amount >= 0.01) return `$${amount.toFixed(2)}`;
  if (amount > 0) return `$${amount.toFixed(3)}`;
  return "$0.00";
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
function projectModel(ctx, compact) {
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const joiner = compact ? glyphs.dot : ` ${glyphs.dot} `;
  const model = ctx.state.thread?.model;
  const name = clipText(cleanText(model?.display_name ?? model?.id) || "Codex", compact ? 22 : 36, ascii);
  const effort = clipText(cleanText(model?.reasoning_level), 10, ascii);
  const rawTier = cleanText(model?.service_tier_display_name || model?.service_tier);
  const tier = rawTier && !/^(auto|default|normal|standard)$/i.test(rawTier) ? clipText(rawTier, 10, ascii) : "";
  const pieces = [makePiece(name, "Strong")];
  if (effort) pieces.push(makePiece(joiner, "Sep"), makePiece(effort, "Muted"));
  if (tier) pieces.push(makePiece(` ${tier}`, "Icon"));
  return makeMetric("identity", pieces);
}
function projectRunState(ctx) {
  if (!ctx.config.modules.runState) return null;
  const state = ctx.state.thread?.agent.state;
  if (!state) return null;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const icon = glyphs.runState[state];
  const textRole = state === "ready" ? "Good" : "Text";
  const pieces = ctx.config.glyphs === "ascii" ? [makePiece(state, textRole)] : [makePiece(`${icon} `, "Icon"), makePiece(state, textRole)];
  return makeMetric("system", pieces);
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
  const glyphs = getGlyphs(ctx.config.glyphs);
  const label = unsafe ? "UNSAFE" : "AUTO";
  return makeMetric("system", [makePiece(`${glyphs.warnIcon}${label}`, "Strong")], unsafe ? "crit" : "warn");
}
function projectDirectory(ctx, compact) {
  if (!ctx.config.modules.dir) return null;
  const cwd = ctx.state.thread?.workspace.cwd;
  if (!cwd) return null;
  const norm = cwd.replace(/[\\/]+$/, "");
  const base = cleanText(norm.split(/[\\/]/).at(-1) || norm);
  if (!base) return null;
  const ascii = ctx.config.glyphs === "ascii";
  return makeMetric("workspace", [makePiece(clipText(base, compact ? ascii ? 12 : 10 : 24, ascii))]);
}
function projectGit(ctx, compact, minimal) {
  if (!ctx.config.modules.git) return null;
  const git = ctx.git;
  if (!git || !git.isRepo || !git.branch) return null;
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const rawBranch = cleanText(git.branch) || "HEAD";
  const limit = compact ? 14 : 26;
  const prefix = ascii ? ".../" : "\u2026/";
  const leaf = rawBranch.split("/").at(-1);
  const branch = displayWidth(rawBranch) > limit && leaf !== rawBranch && displayWidth(prefix + leaf) <= limit ? prefix + leaf : clipText(rawBranch, limit, ascii, true);
  const dirty = git.dirty || git.staged || git.untracked;
  const pieces = [
    makePiece(`${git.detached ? "@" : ""}${branch}${dirty ? glyphs.dirty : ""}`, "Strong")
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
function projectContext(ctx, compact, minimal) {
  const { usedPct, remainingPct, usedTokens } = ctx.context;
  if (!isNonNegNum2(usedPct)) return null;
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const displayPct = ctx.config.percentMode === "remaining" && isNonNegNum2(remainingPct) ? remainingPct : usedPct;
  const sev = severityFromPct(usedPct);
  const pieces = [makePiece("ctx ", "Icon")];
  if (ctx.config.contextWidget === "gauge" && !ascii) {
    const ring = pickGaugeGlyph(displayPct, glyphs);
    if (ring) {
      pieces.push({ role: "Fill", text: ring, severity: sev }, makePiece(" ", "Sep"));
    }
  } else if (ctx.config.contextWidget === "bar" && !minimal) {
    const width2 = clampCells(ctx.config.barWidth, 8, compact ? 6 : 20);
    const active = filledCells(displayPct, width2);
    if (active > 0) {
      pieces.push({ role: "Fill", text: glyphs.barFull.repeat(active), severity: sev, inset: true });
    }
    if (active < width2) {
      pieces.push({ role: "Empty", text: glyphs.barEmpty.repeat(width2 - active), inset: true });
    }
    pieces.push(makePiece(" ", "Sep"));
  }
  pieces.push(makePiece(`${Math.round(displayPct)}%`, "Strong"));
  if (!minimal && isNonNegNum2(usedTokens)) {
    pieces.push(makePiece(` ${glyphs.dot} `, "Sep"), makePiece(formatCompactTokens(usedTokens), "Muted"));
  }
  return makeMetric("context", pieces, sev);
}
function projectCache(ctx) {
  if (!ctx.config.modules.cache) return null;
  if (!isNonNegNum2(ctx.cache.hitPct)) return null;
  return makeMetric("cache", [
    makePiece(`${Math.round(ctx.cache.hitPct)}%`, "Strong"),
    makePiece(" hit", "Muted")
  ]);
}
function projectQuota(q, ctx, compact, minimal) {
  const ascii = ctx.config.glyphs === "ascii";
  const glyphs = getGlyphs(ctx.config.glyphs);
  const pieces = [makePiece(q.label, "Icon")];
  if (!minimal && ctx.config.modules.paceBar && !ascii) {
    const elapsed = isNonNegNum2(q.elapsedPct) ? q.elapsedPct : 0;
    const width2 = clampCells(ctx.config.quotaBarWidth, 6, compact ? 6 : 12);
    pieces.push(makePiece(" ", "Sep"), ...buildPacePieces(q.usedPct, elapsed, width2));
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
    const role = delta > 0 ? "Bad" : delta < 0 ? "Good" : "Muted";
    const sep = minimal ? " " : compact ? " " : ` ${glyphs.dot} `;
    pieces.push(makePiece(sep, "Sep"), makePiece(`${sign}${Math.abs(delta)}%`, role));
  }
  return makeMetric("quota", pieces, severityFromPct(q.usedPct));
}
function projectCost(ctx, compact, minimal = false) {
  const { modules } = ctx.config;
  const { sessionUsd, todayUsd, estimated } = ctx.cost;
  const glyphs = getGlyphs(ctx.config.glyphs);
  const joiner = compact ? glyphs.dot : ` ${glyphs.dot} `;
  const pieces = [];
  if (modules.cost && isNonNegNum2(sessionUsd)) {
    pieces.push(makePiece(`${estimated ? "~" : ""}${formatUsd(sessionUsd)}`, "Strong"));
  }
  const showToday = modules.todayCost && isNonNegNum2(todayUsd) && todayUsd > 0 && (!minimal || pieces.length === 0);
  if (showToday) {
    if (pieces.length > 0) pieces.push(makePiece(joiner, "Sep"));
    pieces.push(makePiece(`${formatUsd(todayUsd)} day`, pieces.length > 0 ? "Muted" : "Strong"));
  }
  return pieces.length > 0 ? makeMetric("cost", pieces) : null;
}
function projectTiming(ctx) {
  if (!ctx.config.modules.timer) return null;
  const state = ctx.state.thread?.agent.state;
  const isActive = state === "working" || state === "thinking";
  const seconds = isActive && isNonNegNum2(ctx.timing.turnElapsedSec) ? ctx.timing.turnElapsedSec : ctx.timing.sessionElapsedSec;
  if (!isNonNegNum2(seconds)) return null;
  if (seconds === 0 && !isActive) return null;
  return makeMetric("timing", [makePiece(formatDuration(seconds), isActive ? "Strong" : "Text")]);
}
function projectEggLink(ctx) {
  const egg = ctx.config.eggLink;
  if (!egg) return null;
  const label = cleanText(egg.label);
  const cols = displayWidth(label);
  if (!label || cols < 1 || cols > 10) return null;
  if (!isValidLinkHref(egg.href)) return null;
  return makeMetric("custom", [{ role: "Text", text: label, href: egg.href }]);
}
function present(items) {
  return items.filter((m) => m !== null);
}
function projectLines(ctx, compact, trimSecondary = false) {
  const minimal = ctx.config.preset === "minimal";
  const quotas = ctx.config.modules.quotas ? ctx.quotas : [];
  const gitCtx = trimSecondary ? { ...ctx, config: { ...ctx.config, modules: { ...ctx.config.modules, gitLines: false } } } : ctx;
  const line1Left = present([
    projectModel(ctx, compact),
    minimal ? null : projectRunState(ctx),
    minimal ? null : projectPermissions(ctx),
    trimSecondary && ctx.git?.isRepo ? null : projectDirectory(ctx, compact),
    projectGit(gitCtx, compact, minimal)
  ]);
  const context = projectContext(ctx, compact, minimal);
  if (minimal) {
    const primary = quotas.find((q) => q.label === "5h") ?? quotas[0];
    const minLeft = present([...line1Left, context]);
    const minRight = present([
      primary ? projectQuota(primary, ctx, compact, true) : null,
      projectCost(ctx, compact, true),
      projectEggLink(ctx)
    ]);
    return [[minLeft, minRight]];
  }
  const line1Right = present([projectCost(ctx, compact, false), projectTiming(ctx), projectEggLink(ctx)]);
  const line2Left = present([context, projectCache(ctx)]);
  const line2Right = quotas.map((q) => projectQuota(q, ctx, compact, false));
  const lines = [[line1Left, line1Right]];
  if (line2Left.length > 0 || line2Right.length > 0) {
    lines.push([line2Left, line2Right]);
  }
  return lines;
}
function preferredWidth(node) {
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
function assembleTree(ctx, theme, forceCompact = false) {
  const paintLines = (tight, trimSecondary = false) => projectLines(ctx, tight, trimSecondary).map(
    ([l, r]) => [paintGroup(l, theme, tight, "left"), paintGroup(r, theme, tight, "right")]
  );
  const lineWidth = ([l, r]) => preferredWidth(l) + preferredWidth(r) + (l && r ? 1 : 0);
  const normal = paintLines(forceCompact, false);
  const targetWidth = ctx.config.preset === "minimal" ? 98 : 116;
  let tightCache;
  let trimmedCache;
  const rootChildren = [];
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
      rootChildren.push({ type: "text", children: [] }, right);
    }
  }
  if (rootChildren.length === 0) return null;
  return {
    type: "row",
    props: { gap: 1, wrap: "wrap", justify: "between" },
    children: rootChildren
  };
}
function renderStatusline(ctx) {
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
  const ascii = glyphs === "ascii";
  const model = clipText(cleanText(ctx.state.thread?.model.display_name) || "Codex", 24, ascii);
  const pct = isNonNegNum2(ctx.context.usedPct) ? `ctx ${Math.round(ctx.context.usedPct)}%` : "";
  const state = ctx.state.thread?.agent.state ?? "";
  const summary = [model, pct, state].filter(Boolean).join(ascii ? " | " : " \xB7 ");
  if (inspectUiTree(summary).nodes <= CODEX_LIMITS.MAX_NODES && inspectUiTree(summary).valid) {
    return summary;
  }
  return "Codex";
}

// src/protocol/mcp-server.ts
import { createInterface } from "node:readline";
var STATE_KEY = "com.openai/codex-statusline-state";
var VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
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
    const tree = JSON.parse(text, (_key, value) => {
      if (typeof value === "string" && new RegExp("\\p{Cs}", "u").test(value)) throw new Error("Invalid Unicode in UI tree");
      return value;
    });
    if (inspectUiTree(tree).valid) return text;
  } catch {
  }
  return "null";
}
function dispatch(method, params, render, version) {
  const meta = record(params._meta);
  const requested = meta?.[VERSION_KEY];
  if (requested !== void 0 && typeof requested !== "string") {
    return error(-32602, "Invalid protocol version");
  }
  if (requested !== void 0 && requested !== MCP_VERSIONS.MODERN && requested !== MCP_VERSIONS.LEGACY) {
    return error(-32022, "Unsupported protocol version", { requested, supported: MCP_VERSIONS.SUPPORTED });
  }
  const modern = requested === MCP_VERSIONS.MODERN;
  const serverInfo = { name: ENTRYPOINTS.SERVER_NAME, version };
  const modernFields = { resultType: "complete", _meta: { [SERVER_INFO_KEY]: serverInfo } };
  const cacheHints = { ttlMs: 0, cacheScope: "private" };
  const result = (body, cacheable = true) => modern ? { result: { ...body, ...modernFields, ...cacheable ? cacheHints : {} } } : { result: body };
  switch (method) {
    case "server/discover":
      return { result: {
        supportedVersions: MCP_VERSIONS.SUPPORTED,
        capabilities: CAPABILITIES,
        ...modernFields,
        ...cacheHints
      } };
    case "initialize":
      if (modern) return error(-32601, "Method not found");
      return { result: { protocolVersion: MCP_VERSIONS.LEGACY, capabilities: CAPABILITIES, serverInfo } };
    case "ping":
      return modern ? error(-32601, "Method not found") : { result: {} };
    case "tools/list":
      return result({ tools: [TOOL] });
    case "tools/call":
      if (params.name !== TOOL.name) return error(-32602, "Unknown tool name");
      return result({ content: [{ type: "text", text: `The statusline resource is ${RESOURCE.uri}.` }] }, false);
    case "resources/list":
      return result({ resources: [RESOURCE] });
    case "resources/templates/list":
      return result({ resourceTemplates: [] });
    case "resources/read": {
      if (typeof params.uri !== "string") return error(-32602, "Expected a resource URI");
      if (params.uri !== RESOURCE.uri) return error(modern ? -32602 : -32002, "Resource not found", { uri: params.uri });
      const text = uiText(render, record(meta?.[STATE_KEY]) ?? {});
      return result({ contents: [{ uri: RESOURCE.uri, mimeType: MIME_TYPE, text }] });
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
var DEFAULT_PAINT = {
  fg: null,
  bg: null,
  bold: false,
  italic: false,
  underline: false
};
var SEMANTIC_RGB = {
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
  "status-progress": [166, 227, 161]
};
function parseColor(color) {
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
function charDisplayWidth(ch) {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp === 0) return 0;
  if (cp >= 4352 && cp <= 4447 || cp >= 11904 && cp <= 42191 || cp >= 44032 && cp <= 55203 || cp >= 63744 && cp <= 64255 || cp >= 65040 && cp <= 65135 || cp >= 65280 && cp <= 65376 || cp >= 65504 && cp <= 65510 || cp >= 131072 && cp <= 262141) {
    return 2;
  }
  return 1;
}
function paintToAnsi(paint) {
  const codes = ["0"];
  if (paint.bold) codes.push("1");
  if (paint.italic) codes.push("3");
  if (paint.underline) codes.push("4");
  const fg = parseColor(paint.fg);
  if (fg) codes.push(`38;2;${fg[0]};${fg[1]};${fg[2]}`);
  const bg = parseColor(paint.bg);
  if (bg) codes.push(`48;2;${bg[0]};${bg[1]};${bg[2]}`);
  return `${ESC}${codes.join(";")}m`;
}
function samePaint(a, b) {
  return a.fg === b.fg && a.bg === b.bg && a.bold === b.bold && a.italic === b.italic && a.underline === b.underline;
}
function makeSpaces(count, paint) {
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push({ ch: " ", width: 1, paint });
  }
  return out;
}
function cellsWidth(cells) {
  return cells.reduce((sum, c) => sum + c.width, 0);
}
function measurePreferred(node) {
  if (node === null) return 0;
  if (typeof node === "string") {
    let maxW = 0;
    for (const line of node.split("\n")) {
      let w = 0;
      for (const ch of line) {
        w += charDisplayWidth(ch === "\xA0" ? " " : ch);
      }
      if (w > maxW) maxW = w;
    }
    return maxW;
  }
  if (node.type === "row") {
    const kids = node.children.filter((c) => c !== null);
    if (kids.length === 0) return 0;
    const gap = node.props.gap;
    let sum2 = 0;
    for (let i = 0; i < kids.length; i++) {
      if (i > 0) sum2 += gap;
      sum2 += measurePreferred(kids[i]);
    }
    return sum2;
  }
  let sum = 0;
  for (const child of node.children) {
    sum += measurePreferred(child);
  }
  return sum;
}
function layoutNode(node, availWidth, isRoot, paint) {
  if (node === null) return [];
  if (typeof node === "string") {
    if (node.length === 0) return [];
    return node.split("\n").map((line) => {
      const cells = [];
      for (const ch of line) {
        const display = ch === "\xA0" ? " " : ch;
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
    const nextPaint2 = {
      ...paint,
      fg: node.props?.color ?? paint.fg,
      bold: node.props?.weight === "bold" ? true : node.props?.weight === "normal" ? false : paint.bold,
      italic: node.props?.italic ?? paint.italic,
      underline: node.props?.underline ?? paint.underline
    };
    return layoutInline(node.children, availWidth, nextPaint2);
  }
  const gap = node.props.gap;
  const wrap = node.props.wrap ?? "nowrap";
  const justify = node.props.justify;
  const nextPaint = { ...paint, bg: node.props.background ?? paint.bg };
  const rawKids = node.children.filter((c) => c !== null);
  if (rawKids.length === 0) return [];
  const kids = [];
  if (justify) {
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
  } else {
    kids.push(...rawKids);
  }
  const pref = measurePreferred(node);
  const boxW = isRoot ? availWidth : Math.min(availWidth, pref);
  const groups = [];
  if (wrap === "wrap") {
    let cur = [];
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
  const outRows = [];
  for (const grp of groups) {
    const rendered = grp.map((k) => layoutNode(k, boxW, false, nextPaint));
    const maxH = Math.max(0, ...rendered.map((r) => r.length));
    if (maxH === 0) continue;
    const widths = rendered.map((r) => Math.max(0, ...r.map(cellsWidth)));
    const totalKidsW = widths.reduce((sum, w) => sum + w, 0);
    const totalBaseGap = gap * Math.max(0, grp.length - 1);
    const spare = Math.max(0, boxW - totalKidsW - totalBaseGap);
    let lead = 0;
    const gaps = Array(Math.max(0, grp.length - 1)).fill(gap);
    if (justify === "center") {
      lead = Math.floor(spare / 2);
    } else if (justify === "end") {
      lead = spare;
    } else if (justify === "between" && gaps.length > 0) {
      let prev = 0;
      for (let i = 0; i < gaps.length; i++) {
        const nextCum = Math.round((i + 1) * spare / gaps.length);
        gaps[i] = gaps[i] + (nextCum - prev);
        prev = nextCum;
      }
    }
    for (let y = 0; y < maxH; y++) {
      const line = [];
      if (lead > 0) line.push(...makeSpaces(lead, nextPaint));
      for (let i = 0; i < rendered.length; i++) {
        if (i > 0 && gaps[i - 1] > 0) {
          line.push(...makeSpaces(gaps[i - 1], nextPaint));
        }
        const rowCells = rendered[i][y] ?? [];
        line.push(...rowCells);
        const padW = widths[i] - cellsWidth(rowCells);
        if (padW > 0 && i < rendered.length - 1) {
          line.push(...makeSpaces(padW, nextPaint));
        }
      }
      outRows.push(line);
    }
  }
  return outRows;
}
function layoutInline(children, availWidth, paint) {
  const kids = children.filter((c) => c !== null);
  if (kids.length === 0) return [];
  const rows = [[]];
  let anyContent = false;
  for (const child of kids) {
    const sub = layoutNode(child, availWidth, false, paint);
    if (sub.length === 0) continue;
    anyContent = true;
    for (let i = 0; i < sub.length; i++) {
      if (i > 0) rows.push([]);
      rows[rows.length - 1].push(...sub[i]);
    }
  }
  return anyContent ? rows : [];
}
function renderUiTreeToAnsi(tree, width2 = 112, canvasBg = null) {
  if (tree === null) return "";
  const basePaint = { ...DEFAULT_PAINT, bg: canvasBg };
  const rows = layoutNode(tree, width2, true, basePaint);
  const lines = [];
  for (const cells of rows) {
    let out = "";
    let active = null;
    let col = 0;
    for (const cell of cells) {
      if (col + cell.width > width2) {
        out += "\u2026";
        break;
      }
      if (!active || !samePaint(active, cell.paint)) {
        out += paintToAnsi(cell.paint);
        active = cell.paint;
      }
      out += cell.ch;
      col += cell.width;
    }
    if (canvasBg && col < width2) {
      if (!active || !samePaint(active, basePaint)) {
        out += paintToAnsi(basePaint);
        active = basePaint;
      }
      out += " ".repeat(width2 - col);
    }
    if (active) out += RESET;
    lines.push(out);
  }
  return lines.join("\n");
}

// src/cli/preview.ts
var ALL_SKINS = ["plain", "pill", "powerline", "bracket"];
function sampleState() {
  const nowSec = Math.floor(Date.now() / 1e3);
  return {
    app: { cli_version: "0.173.0", display_mode: "standard" },
    config: { statusline_items: [] },
    account: {
      rate_limits: [
        {
          limit_id: "codex",
          limit_name: null,
          primary_limit: { used_percent: 68, window_minutes: 300, resets_at: nowSec + 9900 },
          secondary_limit: { used_percent: 28, window_minutes: 10080, resets_at: nowSec + 35e4 }
        }
      ]
    },
    thread: {
      id: "preview-v2-thread",
      name: "codex-cometix v2 preview",
      agent: { state: "working" },
      model: {
        id: "gpt-6.2-sol",
        display_name: "GPT-6.2-Sol",
        provider: "openai",
        reasoning_level: "xhigh"
      },
      workspace: { cwd: "D:/worktrees/PhasedddSkill/refactor-cometix-v2" },
      approval: { policy: "on-request", reviewer: "user" },
      permissions: {
        display_name: "default",
        type: "managed",
        file_system: { type: "restricted" },
        network: "restricted"
      },
      usage: {
        context: {
          context_window_size: 2e5,
          used_tokens: 124e3,
          used_percentage: 62
        },
        total: {
          total_input_tokens: 124e3,
          cache_read_input_tokens: 114080,
          cache_write_input_tokens: 0,
          other_input_tokens: 9920,
          output_tokens: 8420
        },
        cost: { total_cost_usd: 1.42 }
      }
    }
  };
}
function buildSampleContext(config) {
  const nowMs = Date.now();
  return {
    state: sampleState(),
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
      usedPct: 62,
      remainingPct: 38,
      usedTokens: 124e3,
      windowSize: 2e5
    },
    cache: {
      hitPct: 92,
      cachedTokens: 114080,
      totalInputTokens: 124e3
    },
    quotas: [
      {
        label: "5h",
        usedPct: 68,
        remainingPct: 32,
        elapsedPct: 45,
        windowMinutes: 300,
        resetsAt: Math.floor(nowMs / 1e3) + 9900,
        resetText: "14:30",
        paceDeltaPct: 23
      },
      {
        label: "7d",
        usedPct: 28,
        remainingPct: 72,
        elapsedPct: 42,
        windowMinutes: 10080,
        resetsAt: Math.floor(nowMs / 1e3) + 35e4,
        resetText: "Thu 09:00",
        paceDeltaPct: -14
      }
    ],
    cost: {
      sessionUsd: 1.42,
      todayUsd: 6.51,
      estimated: false
    },
    timing: {
      turnElapsedSec: 47,
      sessionElapsedSec: 812
    },
    animationTick: 0
  };
}
function printCard(title, config, width2) {
  const ctx = buildSampleContext(config);
  const tree = renderStatusline(ctx);
  const stats = inspectUiTree(tree);
  const palette = getPalette(config.palette);
  const bg = palette.surface.startsWith("#") ? palette.surface : null;
  const ansi = renderUiTreeToAnsi(tree, width2, bg);
  console.log(
    `\x1B[1m${title}\x1B[0m  \x1B[2m[nodes ${stats.nodes}/256 \xB7 depth ${stats.maxDepth}/16 \xB7 ${stats.jsonBytes}B \xB7 valid=${stats.valid}]\x1B[0m`
  );
  console.log(ansi);
  console.log();
}
async function runPreview(baseConfig, options = {}) {
  const width2 = options.width ?? Math.max(84, Math.min(124, process.stdout.columns || 116));
  const eggLink = options.eggLabel && options.eggHref ? { label: options.eggLabel, href: options.eggHref } : baseConfig.eggLink;
  const merged = {
    ...baseConfig,
    preset: options.preset ?? baseConfig.preset,
    skin: options.skin ?? baseConfig.skin,
    palette: options.palette ?? baseConfig.palette,
    glyphs: options.glyphs ?? baseConfig.glyphs,
    contextWidget: options.contextWidget ?? baseConfig.contextWidget,
    eggLink
  };
  console.log(`
\x1B[1mcodex-cometix v2 preview\x1B[0m  (width=${width2})
`);
  if (options.allSkins) {
    for (const skin of ALL_SKINS) {
      printCard(`skin=${skin} \xB7 palette=${merged.palette} \xB7 preset=${merged.preset}`, { ...merged, skin }, width2);
    }
    return;
  }
  if (options.allPalettes) {
    for (const palette of PALETTE_IDS) {
      printCard(`palette=${palette} \xB7 skin=${merged.skin}`, { ...merged, palette }, width2);
    }
    return;
  }
  printCard(
    `preset=${merged.preset} \xB7 skin=${merged.skin} \xB7 palette=${merged.palette} \xB7 ctx=${merged.contextWidget}`,
    merged,
    width2
  );
}

// src/cli/installer.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import { mkdirSync as mkdirSync2, readFileSync as readFileSync4, realpathSync, renameSync as renameSync2, statSync as statSync3, unlinkSync as unlinkSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { homedir as homedir4 } from "node:os";
import { dirname as dirname2, join as join4, resolve as resolve3 } from "node:path";
var FEATURE = ["features", "tui_extensions_statusline"];
var PROVIDER = ["tui", "status_line_provider"];
var LEGACY_SERVER = "local-session-status";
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
  let source = tomlContent;
  for (const legacy of options.removeLegacyServers ?? []) {
    if (legacy !== options.serverName) source = removePath(source, ["mcp_servers", legacy]);
  }
  source = setValue(source, FEATURE, "true");
  const provider = closestAssignment(source, scanToml(source).entries, PROVIDER);
  if (!provider || !samePath(provider.path, PROVIDER)) source = removePath(source, PROVIDER);
  source = setValue(source, PROVIDER, `{ server = ${basicString(options.serverName)}, tool = ${basicString(options.toolName)} }`);
  const server = ["mcp_servers", options.serverName];
  for (const key of ["url", "bearer_token_env_var", "http_headers", "env_http_headers", "enabled"]) {
    source = removePath(source, [...server, key]);
  }
  source = setValue(source, [...server, "command"], pathString(options.nodePath));
  return setValue(source, [...server, "args"], `[${pathString(options.bundlePath)}]`);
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
    mode = statSync3(target).mode & 511;
  } catch (error2) {
    if (error2.code !== "ENOENT") throw error2;
  }
  mkdirSync2(dirname2(target), { recursive: true });
  const temporary = `${target}.${process.pid}-${randomUUID2()}.tmp`;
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
    bundlePath: resolve3(options.bundlePath),
    removeLegacyServers: options.removeLegacyPython ? [LEGACY_SERVER] : []
  });
  if (next !== current) writeConfig(configPath, next);
  let removedLegacyFile = false;
  if (options.removeLegacyPython) {
    const legacyPath = options.legacyPythonPath ?? join4(codexDirectory(), "statuslines", "session-status.py");
    try {
      unlinkSync2(legacyPath);
      removedLegacyFile = true;
    } catch (error2) {
      if (error2.code !== "ENOENT") throw error2;
    }
  }
  return { configPath, removedLegacyFile };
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
function printHelp() {
  console.log(`codex-cometix v2 \u2014 CCometixLine-aligned Custom Statusline for Codex CLI (v0.173.0+)

Usage:
  codex-cometix                           Start stdio MCP statusline server (2026-07-28 + 2025-06-18)
  codex-cometix preview [options]         Preview statusline directly in terminal
    --preset <default|minimal>            Override layout preset (2-line default / 1-line minimal)
    --skin <plain|pill|powerline|bracket> Override skin
    --palette <name>                      Override palette (default: terminal)
    --glyphs <nerd|unicode|ascii>         Override glyph tier
    --context <bar|gauge|text>            Override context widget form
    --egg-label <text> --egg-href <url>   Preview optional rightmost hyperlink slot
    --all-skins                           Compare all 4 skins
    --all-palettes                        Compare all 10 palettes
    --width <cols>                        Simulate terminal width
  codex-cometix install [--clean-legacy]  Configure $CODEX_HOME/config.toml automatically
  codex-cometix uninstall                 Remove codex-cometix from $CODEX_HOME/config.toml
`);
}
async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd || cmd === "mcp" || cmd === "serve") {
    const configLoader = new ConfigLoader();
    const git = new GitCollector();
    const ledger = new CostLedger();
    const tracker = new SessionTracker({ git, ledger });
    process.on("exit", () => {
      tracker.dispose();
      ledger.flushSync();
    });
    startMcpServer({
      serverVersion: "2.0.0",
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
    const widthRaw = parseFlagValue(args, "--width");
    const width2 = widthRaw ? Number.parseInt(widthRaw, 10) : void 0;
    await runPreview(loaded ?? DEFAULT_CONFIG, {
      preset: parseFlagValue(args, "--preset"),
      skin: parseFlagValue(args, "--skin"),
      palette: parseFlagValue(args, "--palette"),
      glyphs: parseFlagValue(args, "--glyphs"),
      contextWidget: parseFlagValue(args, "--context"),
      eggLabel: parseFlagValue(args, "--egg-label"),
      eggHref: parseFlagValue(args, "--egg-href"),
      allSkins: args.includes("--all-skins"),
      allPalettes: args.includes("--all-palettes"),
      width: width2 && !Number.isNaN(width2) ? width2 : void 0
    });
    return;
  }
  if (cmd === "install") {
    const currentFile = fileURLToPath(import.meta.url);
    const bundlePath = currentFile.endsWith(".mjs") ? currentFile : path.resolve(path.dirname(currentFile), "../dist/index.mjs");
    const result = installStatusline({
      bundlePath,
      removeLegacyPython: args.includes("--clean-legacy")
    });
    console.log(`Installed codex-cometix (v2) -> ${result.configPath}`);
    if (result.removedLegacyFile) {
      console.log("Removed legacy session-status.py");
    }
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
  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exitCode = 1;
}
void main();
