import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { mkdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { getSyncedPricesPath } from "../config/models-cache.js";
import type { UserConfig } from "../protocol/types.js";

export const MODELS_DEV_URL = "https://models.dev/api.json";
export const LITELLM_PRICES_URL =
  "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";

export const DEFAULT_SYNC_INTERVAL_MS = 12 * 60 * 60 * 1000;
export const DEFAULT_RETRY_MS = 30 * 60 * 1000;
export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MIN_MODELS = 10;

const MAX_RATE_PER_MILLION = 10_000;
const CLOCK_SKEW_TOLERANCE_MS = 60_000;

/**
 * First-party canonical providers in models.dev ordered so official direct rates
 * take precedence over multi-model hubs or regional aliases.
 */
const CANONICAL_MODELS_DEV_PROVIDERS = [
  "openai",
  "anthropic",
  "google",
  "deepseek",
  "xai",
  "mistral",
  "moonshotai",
  "zhipuai",
  "minimax",
  "alibaba",
] as const;

const LITELLM_CANONICAL_PREFIXES = [
  "openai/",
  "anthropic/",
  "gemini/",
  "deepseek/",
  "xai/",
  "mistral/",
  "moonshot/",
  "zhipuai/",
  "minimax/",
  "dashscope/",
] as const;

const LITELLM_BARE_MODEL_RE =
  /^(?:gpt-|o[134](?:-|$)|chatgpt-|codex(?:-|$)|claude-|gemini-|deepseek-|grok-|mistral-|ministral-|magistral-|kimi-|glm-|minimax-|qwen)/i;

export interface CompactPriceEntry {
  in: number;
  cache: number;
  cw?: number;
  out: number;
}

export interface SyncedPricesDocument {
  schema: 1;
  source: "models.dev" | "litellm";
  syncedAt: string;
  syncedAtMs: number;
  modelCount: number;
  models: Record<string, CompactPriceEntry>;
}

export interface PriceSyncResult {
  ok: boolean;
  skipped?: boolean;
  source?: "models.dev" | "litellm";
  modelCount?: number;
  cachePath: string;
  error?: string;
}

export interface PriceSyncerOptions {
  cachePath?: string;
  intervalMs?: number;
  retryMs?: number;
  timeoutMs?: number;
  minModels?: number;
  modelsDevUrl?: string;
  litellmUrl?: string;
  fetchImpl?: typeof fetch;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_RATE_PER_MILLION;
}

function roundRate(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function sanitizeKey(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || /:(?:batch|free|extended)$/i.test(cleaned) || cleaned.includes("@")) return "";
  return cleaned;
}

function buildCompactEntry(
  input: unknown,
  output: unknown,
  cacheRead: unknown,
  cacheWrite: unknown,
): CompactPriceEntry | undefined {
  if (!validRate(input) || !validRate(output)) return undefined;
  if (input === 0 && output === 0) return undefined;
  const cache = validRate(cacheRead) ? cacheRead : input;
  const entry: CompactPriceEntry = {
    in: roundRate(input),
    cache: roundRate(cache),
    out: roundRate(output),
  };
  if (validRate(cacheWrite)) {
    entry.cw = roundRate(cacheWrite);
  }
  return entry;
}

/**
 * Extracts official first-party USD/1M token rates from `https://models.dev/api.json`.
 */
export function parseModelsDevPrices(raw: unknown): Record<string, CompactPriceEntry> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, CompactPriceEntry> = {};

  for (const providerId of CANONICAL_MODELS_DEV_PROVIDERS) {
    const provider = raw[providerId];
    if (!isPlainObject(provider) || !isPlainObject(provider.models)) continue;
    for (const [rawModelKey, modelVal] of Object.entries(provider.models)) {
      if (!isPlainObject(modelVal) || !isPlainObject(modelVal.cost)) continue;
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

/**
 * Fallback parser for LiteLLM's `model_prices_and_context_window.json` (USD per token -> USD per 1M).
 */
export function parseLiteLlmPrices(raw: unknown): Record<string, CompactPriceEntry> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, CompactPriceEntry> = {};

  const toPerMillion = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value * 1_000_000 : undefined;

  const tryRecord = (key: string, entryVal: unknown): void => {
    if (!key || out[key] || !isPlainObject(entryVal)) return;
    const mode = entryVal.mode;
    if (mode !== undefined && mode !== "chat" && mode !== "responses") return;
    const entry = buildCompactEntry(
      toPerMillion(entryVal.input_cost_per_token),
      toPerMillion(entryVal.output_cost_per_token),
      toPerMillion(entryVal.cache_read_input_token_cost),
      toPerMillion(entryVal.cache_creation_input_token_cost),
    );
    if (entry) out[key] = entry;
  };

  // Pass 1: bare canonical model slugs take precedence.
  for (const [rawKey, entryVal] of Object.entries(raw)) {
    if (rawKey.includes("/")) continue;
    const key = sanitizeKey(rawKey);
    if (key && LITELLM_BARE_MODEL_RE.test(key)) {
      tryRecord(key, entryVal);
    }
  }

  // Pass 2: first-party prefixed slugs backfill any missing bare slugs.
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

async function atomicWriteJson(filePath: string, payload: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}-${randomUUID()}.tmp`;
  try {
    await writeFile(tempPath, payload, { encoding: "utf8", flag: "wx", mode: 0o600 });
    for (let attempt = 0; ; attempt += 1) {
      try {
        await rename(tempPath, filePath);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (attempt >= 2 || (code !== "EPERM" && code !== "EACCES" && code !== "EBUSY")) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
      }
    }
  } catch (error) {
    await unlink(tempPath).catch(() => {});
    throw error;
  }
}

export class PriceSyncer {
  private readonly cachePathOption: string | undefined;
  private readonly intervalMs: number;
  private readonly retryMs: number;
  private readonly timeoutMs: number;
  private readonly minModels: number;
  private readonly modelsDevUrl: string;
  private readonly litellmUrl: string;
  private readonly fetchImpl: typeof fetch;
  private inFlight = false;
  private nextCheckAt = 0;
  private controller: AbortController | undefined;
  private disposed = false;

  constructor(options: PriceSyncerOptions = {}) {
    this.cachePathOption = options.cachePath;
    this.intervalMs = options.intervalMs ?? DEFAULT_SYNC_INTERVAL_MS;
    this.retryMs = options.retryMs ?? DEFAULT_RETRY_MS;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.minModels = options.minModels ?? DEFAULT_MIN_MODELS;
    this.modelsDevUrl = options.modelsDevUrl ?? MODELS_DEV_URL;
    this.litellmUrl = options.litellmUrl ?? LITELLM_PRICES_URL;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  resolveCachePath(): string {
    return this.cachePathOption ?? getSyncedPricesPath();
  }

  /**
   * Non-blocking SWR hook called from the 1s statusline poll.
   * Never blocks rendering and coordinates across peer processes via cache file mtime.
   */
  maybeSync(config: Pick<UserConfig, "autoSyncPrices">, nowMs = Date.now()): void {
    if (!config.autoSyncPrices || this.disposed || this.inFlight || nowMs < this.nextCheckAt) return;

    const cachePath = this.resolveCachePath();
    try {
      const info = statSync(cachePath, { throwIfNoEntry: false });
      if (info?.isFile()) {
        const ageMs = nowMs - info.mtimeMs;
        if (ageMs >= -CLOCK_SKEW_TOLERANCE_MS && ageMs < this.intervalMs) {
          this.nextCheckAt = info.mtimeMs + this.intervalMs;
          return;
        }
      }
    } catch {
      // Fall through to async attempt if sync stat transiently fails.
    }

    this.inFlight = true;
    const startedRealMs = Date.now();
    const clock = () => nowMs + Math.max(0, Date.now() - startedRealMs);
    setImmediate(() => {
      void this.runBackgroundSync(clock);
    });
  }

  async syncNow(options: { force?: boolean; nowMs?: number } = {}): Promise<PriceSyncResult> {
    const cachePath = this.resolveCachePath();
    const nowMs = options.nowMs ?? Date.now();

    if (!options.force) {
      try {
        const info = await stat(cachePath);
        if (info.isFile()) {
          const ageMs = nowMs - info.mtimeMs;
          if (ageMs >= -CLOCK_SKEW_TOLERANCE_MS && ageMs < this.intervalMs) {
            this.nextCheckAt = info.mtimeMs + this.intervalMs;
            return { ok: true, skipped: true, cachePath };
          }
        }
      } catch {
        // Missing or unreadable cache file -> proceed to fetch.
      }
    }

    const controller = new AbortController();
    this.controller = controller;
    const errors: string[] = [];

    try {
      const primary = await this.fetchAndParse(
        "models.dev",
        this.modelsDevUrl,
        parseModelsDevPrices,
        controller.signal,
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
        controller.signal,
      );
      if (fallback.models) {
        return await this.persistResult(cachePath, "litellm", fallback.models, nowMs);
      }
      if (fallback.error) errors.push(fallback.error);

      this.nextCheckAt = nowMs + this.retryMs;
      return { ok: false, cachePath, error: errors.join("; ") || "All price sources failed" };
    } finally {
      if (this.controller === controller) this.controller = undefined;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.controller?.abort();
    this.controller = undefined;
  }

  private async runBackgroundSync(clock: () => number): Promise<void> {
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

  private async fetchAndParse(
    label: "models.dev" | "litellm",
    url: string,
    parser: (raw: unknown) => Record<string, CompactPriceEntry>,
    parentSignal: AbortSignal,
  ): Promise<{ models?: Record<string, CompactPriceEntry>; error?: string }> {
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
          "User-Agent": "codex-cometix/2.1",
        },
        signal: timeoutController.signal,
      });
      if (!response.ok) {
        return { error: `${label}: HTTP ${response.status}` };
      }
      const raw: unknown = await response.json();
      const models = parser(raw);
      const count = Object.keys(models).length;
      if (count < this.minModels) {
        return { error: `${label}: only ${count} valid models (min ${this.minModels})` };
      }
      return { models };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { error: `${label}: ${message}` };
    } finally {
      clearTimeout(timer);
      parentSignal.removeEventListener("abort", onParentAbort);
    }
  }

  private async persistResult(
    cachePath: string,
    source: "models.dev" | "litellm",
    models: Record<string, CompactPriceEntry>,
    nowMs: number,
  ): Promise<PriceSyncResult> {
    const sortedModels = Object.fromEntries(
      Object.entries(models).sort(([a], [b]) => a.localeCompare(b)),
    );
    const modelCount = Object.keys(sortedModels).length;
    const doc: SyncedPricesDocument = {
      schema: 1,
      source,
      syncedAt: new Date(nowMs).toISOString(),
      syncedAtMs: nowMs,
      modelCount,
      models: sortedModels,
    };
    try {
      await atomicWriteJson(cachePath, JSON.stringify(doc, null, 2) + "\n");
      this.nextCheckAt = nowMs + this.intervalMs;
      return { ok: true, source, modelCount, cachePath };
    } catch (error) {
      this.nextCheckAt = nowMs + this.retryMs;
      return {
        ok: false,
        cachePath,
        error: `write failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
}
