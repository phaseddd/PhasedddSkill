import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ConfigLoader, DEFAULT_CONFIG, normalizeConfig } from "../src/config/schema.js";
import {
  estimateTokenCostUsd,
  isModelPriceRate,
  LocalModelsRegistry,
  type CachedModelMetadata,
} from "../src/config/models-cache.js";
import type { ModelPriceRate } from "../src/protocol/types.js";

const USER: ModelPriceRate = { inputPerMillion: 1, cachedInputPerMillion: 0.25, outputPerMillion: 2 };
const CACHE_GPT5: ModelPriceRate = { inputPerMillion: 5, cachedInputPerMillion: 0.5, outputPerMillion: 15 };
const CACHE_GPT50: ModelPriceRate = { inputPerMillion: 50, cachedInputPerMillion: 5, outputPerMillion: 50 };
const EXTERNAL_EARLY: ModelPriceRate = { inputPerMillion: 7, cachedInputPerMillion: 1, outputPerMillion: 8 };
const EXTERNAL_LATE: ModelPriceRate = { inputPerMillion: 9, cachedInputPerMillion: 1.5, outputPerMillion: 11 };

function writeFixtures(dir: string): { models: string; prices: string } {
  const models = join(dir, "models_cache.json");
  const prices = join(dir, "cometix-prices.json");
  writeFileSync(models, JSON.stringify({
    models: [
      {
        slug: "gpt-5",
        display_name: "GPT-5",
        context_window: 128_000,
        effective_context_window_percent: 80,
        pricing: CACHE_GPT5,
      },
      { slug: "gpt-50", display_name: "GPT-50", context_window: 1_000, pricing: CACHE_GPT50 },
    ],
  }));
  writeFileSync(prices, JSON.stringify({
    models: {
      "gpt-5.1": {
        t: [
          ["2026-12-10", { in: 7, cache: 1, out: 8 }],
          [null, { in: 9, cache: 1.5, out: 11 }],
        ],
      },
    },
  }));
  return { models, prices };
}

function registry(dir: string): LocalModelsRegistry {
  const paths = writeFixtures(dir);
  return new LocalModelsRegistry({ modelsCachePath: paths.models, externalPricesPath: paths.prices });
}

describe("models cache and config", () => {
  it("does not let gpt-5 price gpt-50, and lets a user key beat a longer external key", () => {
    const dir = mkdtempSync(join(tmpdir(), "cometix-prices-"));
    try {
      const models = registry(dir);
      const fifty = models.resolveForRender("gpt-50", undefined, { overrides: { "gpt-5": USER }, nowMs: Date.UTC(2026, 11, 10, 12) });
      assert.equal(fifty.model?.contextWindow, 1_000);
      assert.deepEqual(fifty.price, CACHE_GPT50);

      const exact = models.resolveForRender("GPT 5", undefined, { overrides: { "gpt-5": USER }, nowMs: Date.UTC(2026, 11, 10, 12) });
      assert.equal(exact.model?.slug, "gpt-5");
      assert.deepEqual(exact.price, USER);

      const beforeBoundary = Date.UTC(2026, 11, 10, 7, 30, 0);
      const onBoundary = Date.UTC(2026, 11, 10, 8, 0, 0);
      const early = models.resolveForRender("gpt-5.1", undefined, { overrides: {}, nowMs: beforeBoundary });
      assert.deepEqual(early.price, EXTERNAL_EARLY);
      const late = models.resolveForRender("gpt-5.1", undefined, { overrides: {}, nowMs: onBoundary });
      assert.deepEqual(late.price, EXTERNAL_LATE);

      const userWins = models.resolveForRender("gpt-5.1", undefined, {
        overrides: { "gpt-5": USER },
        nowMs: onBoundary,
      });
      assert.deepEqual(userWins.price, USER);

      const merged = models.getMergedPricingOverrides({ "gpt-50": USER }, onBoundary);
      assert.deepEqual(merged["gpt-50"], USER);
      assert.deepEqual(merged["gpt-5"], CACHE_GPT5);
      assert.deepEqual(merged["gpt-5.1"], EXTERNAL_LATE);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reuses the cached model object until the file identity changes", () => {
    const dir = mkdtempSync(join(tmpdir(), "cometix-cache-id-"));
    const modelsPath = join(dir, "models_cache.json");
    const pricesPath = join(dir, "prices.json");
    writeFileSync(pricesPath, "{}");
    writeFileSync(modelsPath, JSON.stringify({
      models: [{ slug: "gpt-5", display_name: "GPT-5", context_window: 1000 }],
    }));
    try {
      const models = new LocalModelsRegistry({ modelsCachePath: modelsPath, externalPricesPath: pricesPath });
      const first = models.resolveForRender("gpt-5").model;
      const second = models.resolveForRender("gpt-5").model;
      assert.equal(first, second);
      assert.equal(first?.contextWindow, 1000);
      writeFileSync(modelsPath, JSON.stringify({
        models: [{ slug: "gpt-5", display_name: "GPT-5", context_window: 2000, extra: true }],
      }));
      const bumped = new Date(Date.now() + 5_000);
      utimesSync(modelsPath, bumped, bumped);
      const third = models.resolveForRender("gpt-5").model;
      const fourth = models.resolveForRender("gpt-5").model;
      assert.notEqual(third, first);
      assert.equal(third, fourth);
      assert.equal(third?.contextWindow, 2000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("prices finite token mixes including optional cacheWritePerMillion (cw) and rejects invalid rates", () => {
    const rate = { inputPerMillion: 2, cachedInputPerMillion: 0.5, outputPerMillion: 4 };
    const rateWithCw = { ...rate, cacheWritePerMillion: 3.75 };
    assert.equal(isModelPriceRate(rate), true);
    assert.equal(isModelPriceRate(rateWithCw), true);
    assert.equal(isModelPriceRate({ ...rate, outputPerMillion: -1 }), false);
    assert.equal(isModelPriceRate({ ...rate, cacheWritePerMillion: -0.5 }), false);
    assert.equal(estimateTokenCostUsd(undefined, rate), null);
    assert.equal(estimateTokenCostUsd({
      total_input_tokens: 0,
      other_input_tokens: 0,
      cache_read_input_tokens: 0,
      cache_write_input_tokens: 0,
      output_tokens: 0,
    }, rate), null);
    // Without cw, cache_write_input_tokens falls back to inputPerMillion
    assert.equal(estimateTokenCostUsd({
      total_input_tokens: 4_000_000,
      other_input_tokens: 1_000_000,
      cache_write_input_tokens: 1_000_000,
      cache_read_input_tokens: 2_000_000,
      output_tokens: 500_000,
    }, rate), 2 + 2 + 1 + 2);
    // With cw, cache_write_input_tokens is billed at cacheWritePerMillion
    assert.equal(estimateTokenCostUsd({
      total_input_tokens: 4_000_000,
      other_input_tokens: 1_000_000,
      cache_write_input_tokens: 1_000_000,
      cache_read_input_tokens: 2_000_000,
      output_tokens: 500_000,
    }, rateWithCw), 2 + 3.75 + 1 + 2);

    const dir = mkdtempSync(join(tmpdir(), "cometix-cw-"));
    try {
      const modelsPath = join(dir, "models_cache.json");
      const pricesPath = join(dir, "cometix-prices.json");
      writeFileSync(modelsPath, JSON.stringify({ models: [] }));
      writeFileSync(pricesPath, JSON.stringify({
        models: {
          "claude-sonnet-4-5": { t: [[null, { in: 3, cache: 0.3, cw: 3.75, out: 15 }]] },
        },
      }));
      const reg = new LocalModelsRegistry({ modelsCachePath: modelsPath, externalPricesPath: pricesPath });
      const resolved = reg.resolveForRender("claude-sonnet-4.5", undefined, { overrides: {}, nowMs: Date.UTC(2026, 11, 10) });
      assert.deepEqual(resolved.price, {
        inputPerMillion: 3,
        cachedInputPerMillion: 0.3,
        cacheWritePerMillion: 3.75,
        outputPerMillion: 15,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const unused: CachedModelMetadata = { slug: "gpt-5" };
    assert.equal(unused.pricing, undefined);
  });

  it("defaults to cometix gauge thin bars and normalizes legacy keys", () => {
    assert.equal(DEFAULT_CONFIG.palette, "cometix");
    assert.equal(DEFAULT_CONFIG.contextWidget, "gauge");
    assert.equal(DEFAULT_CONFIG.quotaBar, "thin");
    assert.equal(DEFAULT_CONFIG.skin, "plain");
    assert.equal(DEFAULT_CONFIG.autoSyncPrices, true);
    assert.equal(normalizeConfig(null).palette, "cometix");
    assert.equal(normalizeConfig(null).autoSyncPrices, true);
    assert.equal(normalizeConfig({ autoSyncPrices: false }).autoSyncPrices, false);
    assert.equal(normalizeConfig({ autoSyncPrices: "nope" }).autoSyncPrices, true);
    assert.equal(normalizeConfig({ palette: "cometix-dark" }).palette, "cometix");
    assert.equal(normalizeConfig({ modules: { paceBar: false } }).quotaBar, "none");
    assert.equal(normalizeConfig({ quotaBar: "thin", modules: { paceBar: false } }).quotaBar, "thin");
    const priced = normalizeConfig({
      pricingOverrides: {
        " gpt-5 ": { inputPerMillion: 1, cachedInputPerMillion: 0, cacheWritePerMillion: 1.25, outputPerMillion: 2 },
        bad: { inputPerMillion: -1, cachedInputPerMillion: 0, outputPerMillion: 1 },
        badCw: { inputPerMillion: 1, cachedInputPerMillion: 0, cacheWritePerMillion: -2, outputPerMillion: 1 },
      },
    });
    assert.deepEqual(priced.pricingOverrides["gpt-5"], {
      inputPerMillion: 1,
      cachedInputPerMillion: 0,
      cacheWritePerMillion: 1.25,
      outputPerMillion: 2,
    });
    assert.equal(priced.pricingOverrides.bad, undefined);
    assert.equal(priced.pricingOverrides.badCw, undefined);
    assert.equal(normalizeConfig({ eggLink: { label: "x", href: "https://example.com" } }).eggLink, null);
  });

  it("reloads config when the file changes and keeps the last good document", () => {
    const dir = mkdtempSync(join(tmpdir(), "cometix-config-"));
    const file = join(dir, "cometix-statusline.json");
    writeFileSync(file, JSON.stringify({ palette: "nord", quotaBar: "blocks" }));
    try {
      const loader = new ConfigLoader(file);
      assert.equal(loader.get().palette, "nord");
      assert.equal(loader.get().quotaBar, "blocks");
      writeFileSync(file, JSON.stringify({ palette: "dracula", quotaBar: "none" }));
      const bumped = new Date(Date.now() + 5_000);
      utimesSync(file, bumped, bumped);
      assert.equal(loader.get().palette, "dracula");
      assert.equal(loader.get().quotaBar, "none");
      writeFileSync(file, "{");
      utimesSync(file, new Date(Date.now() + 10_000), new Date(Date.now() + 10_000));
      assert.equal(loader.get().palette, "dracula");
      rmSync(file);
      assert.equal(loader.get().palette, "cometix");
      assert.equal(loader.get().contextWidget, "gauge");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
