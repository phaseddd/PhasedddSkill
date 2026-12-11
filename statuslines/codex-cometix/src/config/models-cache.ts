import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ModelPriceRate, TokenUsage } from "../protocol/types.js";

/**
 * Local Codex model metadata reader (`$CODEX_HOME/models_cache.json` or `~/.codex/models_cache.json`)
 * plus external pricing files (`$CODEX_HOME/cometix-prices.json` manual override and
 * `$CODEX_HOME/cometix-prices-cache.json` auto-synced from models.dev / LiteLLM,
 * supporting both direct ModelPriceRate maps and agy-zh-pack `data/prices.json` tiered format).
 *
 * Uses bigint stat mtime caching (committed ONLY after successful parse so transient Windows read
 * errors retry cleanly on the next 1s poll) and evaluates date-tiered rates dynamically at query time.
 */

export interface CachedModelMetadata {
  slug: string;
  displayName?: string;
  contextWindow?: number;
  effectiveContextWindowPercent?: number;
  pricing?: ModelPriceRate;
}

interface ParsedPriceTier {
  untilDate: string | null;
  rate: ModelPriceRate;
}

function normalizeModelKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/(claude-(?:opus|sonnet|haiku)-\d+)\.(?=\d)/g, "$1-");
}

function isNonNegNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

export function isModelPriceRate(value: unknown): value is ModelPriceRate {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const rate = value as Partial<ModelPriceRate>;
  return (
    isNonNegNum(rate.inputPerMillion) &&
    isNonNegNum(rate.cachedInputPerMillion) &&
    isNonNegNum(rate.outputPerMillion) &&
    (rate.cacheWritePerMillion === undefined || isNonNegNum(rate.cacheWritePerMillion))
  );
}

export function estimateTokenCostUsd(
  usage: TokenUsage | null | undefined,
  rate: ModelPriceRate | null | undefined,
): number | null {
  if (!usage || !isModelPriceRate(rate)) return null;
  const tokens = (value: unknown) => isNonNegNum(value) ? value : 0;
  const otherInput = tokens(usage.other_input_tokens) / 1e6;
  const cacheWrite = tokens(usage.cache_write_input_tokens) / 1e6;
  const cached = tokens(usage.cache_read_input_tokens) / 1e6;
  const output = tokens(usage.output_tokens) / 1e6;
  if (otherInput === 0 && cacheWrite === 0 && cached === 0 && output === 0) return null;
  const cacheWriteRate = isNonNegNum(rate.cacheWritePerMillion)
    ? rate.cacheWritePerMillion
    : rate.inputPerMillion;
  const usd =
    otherInput * rate.inputPerMillion +
    cacheWrite * cacheWriteRate +
    cached * rate.cachedInputPerMillion +
    output * rate.outputPerMillion;
  return Number.isFinite(usd) ? usd : null;
}

function extractPriceRate(raw: unknown): ModelPriceRate | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;

  if (isModelPriceRate(obj)) {
    const out: ModelPriceRate = {
      inputPerMillion: obj.inputPerMillion,
      cachedInputPerMillion: obj.cachedInputPerMillion,
      outputPerMillion: obj.outputPerMillion,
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
    const out: ModelPriceRate = {
      inputPerMillion: input,
      cachedInputPerMillion: cached,
      outputPerMillion: output,
    };
    if (isNonNegNum(cacheWrite)) {
      out.cacheWritePerMillion = cacheWrite;
    }
    return out;
  }

  return undefined;
}

function parsePriceTiers(entry: unknown): ParsedPriceTier[] {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
  const obj = entry as Record<string, unknown>;
  const direct = extractPriceRate(obj);
  if (direct) return [{ untilDate: null, rate: direct }];

  // agy-zh-pack format: { t: [ ["2027-01-01", { in, cache, out }], [null, { in, cache, out }] ] }
  const tiers: ParsedPriceTier[] = [];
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

/**
 * Matches agy-zh-pack's pricing day boundary (08:00 UTC / Pacific midnight).
 */
function pricingDateKey(nowMs: number): string {
  const shifted = new Date(nowMs - 8 * 60 * 60 * 1000);
  const valid = Number.isNaN(shifted.getTime()) ? new Date() : shifted;
  return valid.toISOString().slice(0, 10);
}

function codexHomeDir(): string {
  return process.env.CODEX_HOME || join(homedir(), ".codex");
}

export function getCodexModelsCachePath(): string {
  return process.env.CODEX_MODELS_CACHE_PATH || join(codexHomeDir(), "models_cache.json");
}

export function getExternalPricesPath(): string {
  return process.env.CODEX_COMETIX_PRICES || join(codexHomeDir(), "cometix-prices.json");
}

export function getSyncedPricesPath(): string {
  return process.env.CODEX_COMETIX_PRICES_CACHE || join(codexHomeDir(), "cometix-prices-cache.json");
}

function isModelKeyBoundary(ch: string | undefined): boolean {
  return ch === undefined || ch === "-" || ch === ".";
}

function modelKeyIndex(value: string, key: string): number {
  if (!key) return -1;
  for (let index = value.indexOf(key); index !== -1; index = value.indexOf(key, index + 1)) {
    if (isModelKeyBoundary(value[index - 1]) && isModelKeyBoundary(value[index + key.length])) return index;
  }
  return -1;
}

function matchPrice(
  id: string,
  name: string,
  prices: Iterable<readonly [string, ModelPriceRate]>,
): ModelPriceRate | null {
  let best: ModelPriceRate | null = null;
  let bestLength = 0;
  let bestRank = 0;
  for (const [key, rate] of prices) {
    const index = modelKeyIndex(id, key);
    const rank = id === key ? 4 : index === 0 ? 3 : index > 0 ? 2 : modelKeyIndex(name, key) >= 0 ? 1 : 0;
    if (rank === 0 || key.length < bestLength || (key.length === bestLength && rank <= bestRank)) continue;
    best = rate;
    bestLength = key.length;
    bestRank = rank;
  }
  return best;
}

function normalizedOverrides(overrides?: Record<string, ModelPriceRate>): Map<string, ModelPriceRate> {
  const prices = new Map<string, ModelPriceRate>();
  for (const [rawKey, rate] of Object.entries(overrides ?? {})) {
    const key = normalizeModelKey(rawKey);
    if (key && isModelPriceRate(rate)) prices.set(key, rate);
  }
  return prices;
}

interface TierFileCache {
  ver: string | undefined;
  tiers: Map<string, ParsedPriceTier[]>;
}

export class LocalModelsRegistry {
  private readonly modelsCachePath: string | undefined;
  private readonly externalPricesPath: string | undefined;
  private readonly syncedPricesPath: string | null | undefined;
  private modelsCacheVer: string | undefined;
  private cachedModels = new Map<string, CachedModelMetadata>();
  private readonly externalCache: TierFileCache = { ver: undefined, tiers: new Map() };
  private readonly syncedCache: TierFileCache = { ver: undefined, tiers: new Map() };

  constructor(
    options: { modelsCachePath?: string; externalPricesPath?: string; syncedPricesPath?: string | null } = {},
  ) {
    this.modelsCachePath = options.modelsCachePath;
    this.externalPricesPath = options.externalPricesPath;
    // Keep custom externalPricesPath fixtures isolated unless syncedPricesPath is explicitly provided.
    this.syncedPricesPath = options.syncedPricesPath !== undefined
      ? options.syncedPricesPath
      : options.externalPricesPath !== undefined
        ? null
        : undefined;
  }

  private resolveModelsPath(): string {
    return this.modelsCachePath ?? getCodexModelsCachePath();
  }

  private resolvePricesPath(): string {
    return this.externalPricesPath ?? getExternalPricesPath();
  }

  private resolveSyncedPricesPath(): string | null {
    if (this.syncedPricesPath === null) return null;
    return this.syncedPricesPath ?? getSyncedPricesPath();
  }

  private refreshModelsCache(): void {
    const filePath = this.resolveModelsPath();
    try {
      const stat = statSync(filePath, { bigint: true, throwIfNoEntry: false });
      if (!stat?.isFile()) {
        this.modelsCacheVer = undefined;
        this.cachedModels.clear();
        return;
      }
      const ver = `${filePath}:${stat.mtimeNs}/${stat.ctimeNs}/${stat.ino}/${stat.size}`;
      if (ver === this.modelsCacheVer) return;

      const parsed = JSON.parse(readFileSync(filePath, "utf8").replace(/^\uFEFF/, "")) as {
        models?: unknown[];
      };
      const next = new Map<string, CachedModelMetadata>();
      if (Array.isArray(parsed?.models)) {
        for (const item of parsed.models) {
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const m = item as Record<string, unknown>;
          const slug = typeof m.slug === "string" ? m.slug.trim() : "";
          if (!slug) continue;
          const displayName = typeof m.display_name === "string" ? m.display_name.trim() : undefined;
          const contextWindow =
            typeof m.context_window === "number" && Number.isFinite(m.context_window) && m.context_window > 0
              ? m.context_window
              : undefined;
          const effectiveContextWindowPercent =
            typeof m.effective_context_window_percent === "number" &&
            Number.isFinite(m.effective_context_window_percent)
              ? m.effective_context_window_percent
              : undefined;
          const pricing = extractPriceRate(m.pricing ?? m.cost ?? m.billing);
          const meta: CachedModelMetadata = {
            slug,
            displayName,
            contextWindow,
            effectiveContextWindowPercent,
            pricing,
          };
          next.set(normalizeModelKey(slug), meta);
          if (displayName) {
            next.set(normalizeModelKey(displayName), meta);
          }
        }
      }
      this.cachedModels = next;
      // Commit cache version ONLY after read + parse succeed so transient errors retry.
      this.modelsCacheVer = ver;
    } catch {
      // Keep the last usable cache and retry this version on the next read.
    }
  }

  private refreshPriceTiersFile(filePath: string | null, cache: TierFileCache): void {
    if (!filePath) {
      cache.ver = undefined;
      cache.tiers.clear();
      return;
    }
    try {
      const stat = statSync(filePath, { bigint: true, throwIfNoEntry: false });
      if (!stat?.isFile()) {
        cache.ver = undefined;
        cache.tiers.clear();
        return;
      }
      const ver = `${filePath}:${stat.mtimeNs}/${stat.ctimeNs}/${stat.ino}/${stat.size}`;
      if (ver === cache.ver) return;

      const parsed = JSON.parse(readFileSync(filePath, "utf8").replace(/^\uFEFF/, "")) as Record<
        string,
        unknown
      >;
      const sourceMap =
        parsed && typeof parsed.models === "object" && parsed.models !== null && !Array.isArray(parsed.models)
          ? (parsed.models as Record<string, unknown>)
          : parsed;
      const next = new Map<string, ParsedPriceTier[]>();

      for (const [key, val] of Object.entries(sourceMap ?? {})) {
        const tiers = parsePriceTiers(val);
        if (tiers.length > 0) {
          next.set(normalizeModelKey(key), tiers);
        }
      }
      cache.tiers = next;
      cache.ver = ver;
    } catch {
      // Never throw; allow retry on next poll if transient.
    }
  }

  resolveModelMetadata(modelId?: string, displayName?: string): CachedModelMetadata | null {
    this.refreshModelsCache();
    return this.findModelMetadata(modelId, displayName);
  }

  /** Resolve metadata and, when needed, pricing against the same model cache read. */
  resolveForRender(
    modelId?: string,
    displayName?: string,
    pricing?: { overrides: Record<string, ModelPriceRate>; nowMs: number },
  ): { model: CachedModelMetadata | null; price: ModelPriceRate | null } {
    if (!modelId && !displayName) return { model: null, price: null };
    this.refreshModelsCache();
    const model = this.findModelMetadata(modelId, displayName);
    if (!pricing) return { model, price: null };

    const id = typeof modelId === "string" ? normalizeModelKey(modelId) : "";
    const name = typeof displayName === "string" ? normalizeModelKey(displayName) : "";
    const price = matchPrice(id, name, normalizedOverrides(pricing.overrides))
      ?? matchPrice(id, name, this.externalPrices(pricing.nowMs))
      ?? matchPrice(id, name, this.syncedPrices(pricing.nowMs))
      ?? matchPrice(id, name, this.modelPrices());
    return { model, price };
  }

  private findModelMetadata(modelId?: string, displayName?: string): CachedModelMetadata | null {
    for (const candidate of [modelId, displayName]) {
      if (typeof candidate !== "string" || !candidate) continue;
      const exact = this.cachedModels.get(normalizeModelKey(candidate));
      if (exact) return exact;
    }
    return null;
  }

  getMergedPricingOverrides(
    userOverrides?: Record<string, ModelPriceRate>,
    nowMs = Date.now(),
  ): Record<string, ModelPriceRate> {
    this.refreshModelsCache();
    return Object.fromEntries([
      ...this.modelPrices(),
      ...this.syncedPrices(nowMs),
      ...this.externalPrices(nowMs),
      ...normalizedOverrides(userOverrides),
    ]);
  }

  private *modelPrices(): IterableIterator<readonly [string, ModelPriceRate]> {
    for (const [key, meta] of this.cachedModels.entries()) {
      if (meta.pricing) yield [key, meta.pricing];
    }
  }

  private *tiersAsPrices(
    filePath: string | null,
    cache: TierFileCache,
    nowMs: number,
  ): IterableIterator<readonly [string, ModelPriceRate]> {
    this.refreshPriceTiersFile(filePath, cache);
    const todayKey = pricingDateKey(nowMs);
    for (const [key, tiers] of cache.tiers.entries()) {
      const active = tiers.find((t) => t.untilDate === null || todayKey < t.untilDate);
      if (key && active) yield [key, active.rate];
    }
  }

  private externalPrices(nowMs: number): IterableIterator<readonly [string, ModelPriceRate]> {
    return this.tiersAsPrices(this.resolvePricesPath(), this.externalCache, nowMs);
  }

  private syncedPrices(nowMs: number): IterableIterator<readonly [string, ModelPriceRate]> {
    return this.tiersAsPrices(this.resolveSyncedPricesPath(), this.syncedCache, nowMs);
  }
}
