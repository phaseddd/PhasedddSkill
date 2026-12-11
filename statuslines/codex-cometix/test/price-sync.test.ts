import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { CostLedger } from "../src/collectors/ledger.js";
import { GitCollector } from "../src/collectors/git.js";
import {
  parseLiteLlmPrices,
  parseModelsDevPrices,
  PriceSyncer,
  type SyncedPricesDocument,
} from "../src/collectors/price-sync.js";
import { SessionTracker } from "../src/collectors/session-tracker.js";
import { LocalModelsRegistry } from "../src/config/models-cache.js";
import { DEFAULT_CONFIG } from "../src/config/schema.js";
import type { StatuslineState, UserConfig } from "../src/protocol/types.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeConfig(patch: Omit<Partial<UserConfig>, "modules"> & {
  modules?: Partial<UserConfig["modules"]>;
} = {}): UserConfig {
  return {
    ...DEFAULT_CONFIG,
    ...patch,
    modules: { ...DEFAULT_CONFIG.modules, ...patch.modules },
    pricingOverrides: { ...DEFAULT_CONFIG.pricingOverrides, ...patch.pricingOverrides },
  };
}

describe("price syncer", () => {
  it("parses canonical models.dev providers with first-party precedence and rejects invalid entries", () => {
    const parsed = parseModelsDevPrices({
      openai: {
        models: {
          "gpt-6.2-sol": {
            id: "gpt-6.2-sol",
            cost: { input: 2, output: 10, cache_read: 0.1, cache_write: 2.5 },
          },
          "gpt-free": {
            id: "gpt-free",
            cost: { input: 0, output: 0 },
          },
          "gpt-insane": {
            id: "gpt-insane",
            cost: { input: 99_999, output: 10 },
          },
          "gpt-batch:batch": {
            id: "gpt-batch:batch",
            cost: { input: 1, output: 5 },
          },
        },
      },
      anthropic: {
        models: {
          "claude-sonnet-5-5": {
            id: "claude-sonnet-5-5",
            cost: { input: 2, output: 10, cache_read: 0.1, cache_write: 2.5 },
          },
        },
      },
      alibaba: {
        models: {
          // Lower-priority provider attempting to override an OpenAI model must not win.
          "gpt-6.2-sol": {
            id: "gpt-6.2-sol",
            cost: { input: 99, output: 99 },
          },
          "qwen-plus": {
            id: "qwen-plus",
            cost: { input: 0.4, output: 1.2 },
          },
        },
      },
      "unknown-reseller": {
        models: {
          "reseller-only": {
            id: "reseller-only",
            cost: { input: 1, output: 2 },
          },
        },
      },
    });

    assert.deepEqual(parsed["gpt-6.2-sol"], { in: 2, cache: 0.1, cw: 2.5, out: 10 });
    assert.deepEqual(parsed["claude-sonnet-5-5"], { in: 2, cache: 0.1, cw: 2.5, out: 10 });
    assert.deepEqual(parsed["qwen-plus"], { in: 0.4, cache: 0.4, out: 1.2 });
    assert.equal(parsed["gpt-free"], undefined);
    assert.equal(parsed["gpt-insane"], undefined);
    assert.equal(parsed["gpt-batch:batch"], undefined);
    assert.equal(parsed["reseller-only"], undefined);
  });

  it("parses LiteLLM per-token rates into clean USD/1M entries with bare-key precedence", () => {
    const parsed = parseLiteLlmPrices({
      "gpt-6.2-sol": {
        mode: "chat",
        input_cost_per_token: 0.000002,
        cache_read_input_token_cost: 0.0000001,
        output_cost_per_token: 0.00001,
      },
      "openai/gpt-6.2-sol": {
        mode: "chat",
        input_cost_per_token: 0.000099,
        output_cost_per_token: 0.000099,
      },
      "openai/gpt-6.2-astra": {
        mode: "responses",
        input_cost_per_token: 0.000008,
        cache_read_input_token_cost: 0.0000004,
        cache_creation_input_token_cost: 0.00001,
        output_cost_per_token: 0.00004,
      },
      "openai/dall-e-3": {
        mode: "image_generation",
        input_cost_per_token: 0.00001,
        output_cost_per_token: 0.00002,
      },
      "azure/gpt-6.2-sol": {
        mode: "chat",
        input_cost_per_token: 0.00005,
        output_cost_per_token: 0.00005,
      },
    });

    assert.deepEqual(parsed["gpt-6.2-sol"], { in: 2, cache: 0.1, out: 10 });
    assert.deepEqual(parsed["gpt-6.2-astra"], { in: 8, cache: 0.4, cw: 10, out: 40 });
    assert.equal(parsed["dall-e-3"], undefined);
    assert.equal(parsed["azure/gpt-6.2-sol"], undefined);
  });

  it("falls back to LiteLLM when models.dev fails, and preserves existing cache if all sources fail", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cometix-price-sync-"));
    const cachePath = join(dir, "cometix-prices-cache.json");
    const calls: string[] = [];

    try {
      const fallbackSyncer = new PriceSyncer({
        cachePath,
        minModels: 2,
        fetchImpl: async (input) => {
          const url = String(input);
          calls.push(url);
          if (url.includes("models.dev")) {
            return new Response("upstream error", { status: 503 });
          }
          return jsonResponse({
            "gpt-6.2-sol": {
              mode: "chat",
              input_cost_per_token: 0.000002,
              cache_read_input_token_cost: 0.0000001,
              output_cost_per_token: 0.00001,
            },
            "gpt-6.2-astra": {
              mode: "chat",
              input_cost_per_token: 0.000008,
              cache_read_input_token_cost: 0.0000004,
              output_cost_per_token: 0.00004,
            },
          });
        },
      });

      const okRes = await fallbackSyncer.syncNow({ force: true, nowMs: Date.UTC(2026, 11, 11, 1, 0, 0) });
      assert.equal(okRes.ok, true);
      assert.equal(okRes.source, "litellm");
      assert.equal(okRes.modelCount, 2);
      assert.equal(calls.length, 2);

      const saved = JSON.parse(readFileSync(cachePath, "utf8")) as SyncedPricesDocument;
      assert.equal(saved.schema, 1);
      assert.equal(saved.source, "litellm");
      assert.deepEqual(saved.models["gpt-6.2-sol"], { in: 2, cache: 0.1, out: 10 });

      // All-fail must preserve the previously synced valid cache untouched.
      const failingSyncer = new PriceSyncer({
        cachePath,
        minModels: 2,
        fetchImpl: async () => new Response("down", { status: 500 }),
      });
      const failRes = await failingSyncer.syncNow({ force: true, nowMs: Date.UTC(2026, 11, 11, 2, 0, 0) });
      assert.equal(failRes.ok, false);
      const stillGood = JSON.parse(readFileSync(cachePath, "utf8")) as SyncedPricesDocument;
      assert.deepEqual(stillGood.models["gpt-6.2-sol"], { in: 2, cache: 0.1, out: 10 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("enforces 4-tier pricing priority (overrides > manual > synced > models_cache)", () => {
    const dir = mkdtempSync(join(tmpdir(), "cometix-price-tiers-"));
    const modelsPath = join(dir, "models_cache.json");
    const manualPath = join(dir, "cometix-prices.json");
    const syncedPath = join(dir, "cometix-prices-cache.json");
    const nowMs = Date.UTC(2026, 11, 11, 12, 0, 0);

    try {
      writeFileSync(modelsPath, JSON.stringify({
        models: [
          { slug: "m-all", pricing: { inputPerMillion: 1, cachedInputPerMillion: 0.1, outputPerMillion: 1 } },
          { slug: "m-cache-only", pricing: { inputPerMillion: 1, cachedInputPerMillion: 0.1, outputPerMillion: 1 } },
        ],
      }));
      writeFileSync(syncedPath, JSON.stringify({
        schema: 1,
        source: "models.dev",
        models: {
          "m-all": { in: 2, cache: 0.2, cw: 2.5, out: 2 },
          "m-synced": { in: 2, cache: 0.1, cw: 2.5, out: 10 },
        },
      }));
      writeFileSync(manualPath, JSON.stringify({
        models: {
          "m-all": { in: 3, cache: 0.3, out: 3 },
          "m-manual": { in: 3, cache: 0.3, out: 3 },
        },
      }));

      const reg = new LocalModelsRegistry({
        modelsCachePath: modelsPath,
        externalPricesPath: manualPath,
        syncedPricesPath: syncedPath,
      });

      const overrideWins = reg.resolveForRender("m-all", undefined, {
        overrides: { "m-all": { inputPerMillion: 4, cachedInputPerMillion: 0.4, outputPerMillion: 4 } },
        nowMs,
      });
      assert.equal(overrideWins.price?.inputPerMillion, 4);

      const manualWins = reg.resolveForRender("m-all", undefined, { overrides: {}, nowMs });
      assert.equal(manualWins.price?.inputPerMillion, 3);

      const syncedWins = reg.resolveForRender("m-synced", undefined, { overrides: {}, nowMs });
      assert.deepEqual(syncedWins.price, {
        inputPerMillion: 2,
        cachedInputPerMillion: 0.1,
        cacheWritePerMillion: 2.5,
        outputPerMillion: 10,
      });

      const cacheFallback = reg.resolveForRender("m-cache-only", undefined, { overrides: {}, nowMs });
      assert.equal(cacheFallback.price?.inputPerMillion, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("syncs non-blockingly from SessionTracker, respects autoSyncPrices=false and fresh mtime", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cometix-tracker-sync-"));
    const cachePath = join(dir, "cometix-prices-cache.json");
    const ledger = new CostLedger(join(dir, "ledger.json"));
    const modelsRegistry = new LocalModelsRegistry({
      modelsCachePath: join(dir, "missing-models.json"),
      externalPricesPath: join(dir, "missing-manual.json"),
      syncedPricesPath: cachePath,
    });

    let fetchCount = 0;
    const syncer = new PriceSyncer({
      cachePath,
      minModels: 1,
      intervalMs: 12 * 60 * 60 * 1000,
      fetchImpl: async () => {
        fetchCount += 1;
        return jsonResponse({
          openai: {
            models: {
              "gpt-6.2-sol": {
                id: "gpt-6.2-sol",
                cost: { input: 2, output: 10, cache_read: 0.1, cache_write: 2.5 },
              },
            },
          },
        });
      },
    });
    const tracker = new SessionTracker({
      git: new GitCollector(),
      ledger,
      modelsRegistry,
      priceSyncer: syncer,
    });

    const sampleState: StatuslineState = {
      app: { cli_version: "0.177.0", display_mode: "standard" },
      thread: {
        id: "t-sync",
        name: null,
        agent: { state: "working" },
        model: { id: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", provider: "openai" },
        workspace: { cwd: dir },
        usage: {
          context: { used_tokens: 100_000, context_window_size: 500_000 },
          total: {
            total_input_tokens: 1_000_000,
            other_input_tokens: 500_000,
            cache_read_input_tokens: 500_000,
            cache_write_input_tokens: 0,
            output_tokens: 100_000,
          },
        },
      },
    };

    try {
      const now = Date.now();
      // Disabled autoSyncPrices must make zero network calls.
      const disabledCtx = tracker.buildRenderContext(
        sampleState,
        makeConfig({ autoSyncPrices: false, modules: { git: false } }),
        now,
      );
      await delay(30);
      assert.equal(fetchCount, 0);
      assert.equal(disabledCtx.cost.sessionUsd, null);

      // Enabled autoSyncPrices triggers background sync without blocking the current frame.
      const firstCtx = tracker.buildRenderContext(
        sampleState,
        makeConfig({ autoSyncPrices: true, modules: { git: false } }),
        now,
      );
      assert.equal(firstCtx.cost.sessionUsd, null);

      for (let i = 0; i < 40 && !existsSync(cachePath); i += 1) {
        await delay(25);
      }
      assert.equal(existsSync(cachePath), true);
      assert.equal(fetchCount, 1);

      // Next poll immediately hot-reloads the synced price cache and computes session + today USD.
      // 0.5M * $2 + 0.5M * $0.1 + 0.1M * $10 = 1.0 + 0.05 + 1.0 = $2.05
      const secondCtx = tracker.buildRenderContext(
        sampleState,
        makeConfig({ autoSyncPrices: true, modules: { git: false } }),
        now + 1000,
      );
      assert.equal(Number(secondCtx.cost.sessionUsd?.toFixed(4)), 2.05);
      assert.equal(secondCtx.cost.estimated, true);
      assert.equal(Number(secondCtx.cost.todayUsd?.toFixed(4)), 2.05);

      // A brand-new peer syncer seeing the fresh cache mtime must NOT refetch.
      let peerFetches = 0;
      const peerSyncer = new PriceSyncer({
        cachePath,
        minModels: 1,
        intervalMs: 12 * 60 * 60 * 1000,
        fetchImpl: async () => {
          peerFetches += 1;
          return jsonResponse({});
        },
      });
      peerSyncer.maybeSync({ autoSyncPrices: true }, now + 5000);
      await delay(30);
      assert.equal(peerFetches, 0);

      // Aging the cache past 12h triggers a refresh on the next poll.
      const oldTime = new Date(now - 13 * 60 * 60 * 1000);
      utimesSync(cachePath, oldTime, oldTime);
      const stalePeer = new PriceSyncer({
        cachePath,
        minModels: 1,
        intervalMs: 12 * 60 * 60 * 1000,
        fetchImpl: async () => {
          peerFetches += 1;
          return jsonResponse({
            openai: { models: { "gpt-6.2-sol": { id: "gpt-6.2-sol", cost: { input: 2, output: 10, cache_read: 0.1 } } } },
          });
        },
      });
      stalePeer.maybeSync({ autoSyncPrices: true }, now);
      for (let i = 0; i < 40 && peerFetches === 0; i += 1) {
        await delay(25);
      }
      assert.equal(peerFetches, 1);
      peerSyncer.dispose();
      stalePeer.dispose();
    } finally {
      tracker.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
