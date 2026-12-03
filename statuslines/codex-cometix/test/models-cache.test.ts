import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { GitCollector } from "../src/collectors/git.js";
import { CostLedger } from "../src/collectors/ledger.js";
import { SessionTracker } from "../src/collectors/session-tracker.js";
import { DEFAULT_CONFIG } from "../src/config/schema.js";
import { estimateTokenCostUsd, LocalModelsRegistry } from "../src/config/models-cache.js";
import type { ModelPriceRate, StatuslineState, UserConfig } from "../src/protocol/types.js";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "cometix-prices-"));
}

function rate(input: number, cached = 0, output = 0): ModelPriceRate {
  return { inputPerMillion: input, cachedInputPerMillion: cached, outputPerMillion: output };
}

function registry(dir: string, models: unknown, prices: unknown): LocalModelsRegistry {
  const modelsPath = join(dir, "models_cache.json");
  const pricesPath = join(dir, "cometix-prices.json");
  writeFileSync(modelsPath, JSON.stringify(models));
  writeFileSync(pricesPath, JSON.stringify(prices));
  return new LocalModelsRegistry({ modelsCachePath: modelsPath, externalPricesPath: pricesPath });
}

test("there is no built-in price table", () => {
  const source = readFileSync(fileURLToPath(new URL("../src/config/models-cache.ts", import.meta.url)), "utf8");
  assert.equal(source.includes("BUILTIN_PRICING"), false);
  assert.equal(estimateTokenCostUsd({
    total_input_tokens: 1_000_000,
    cache_read_input_tokens: 0,
    cache_write_input_tokens: 0,
    other_input_tokens: 1_000_000,
    output_tokens: 0,
  }, null), null);
});

test("models_cache context_window fills a thread that did not report one", () => {
  const dir = tempDir();
  const models = new LocalModelsRegistry({
    modelsCachePath: join(dir, "models_cache.json"),
    externalPricesPath: join(dir, "cometix-prices.json"),
  });
  writeFileSync(join(dir, "models_cache.json"), JSON.stringify({
    models: [{ slug: "gpt-test", display_name: "GPT Test", context_window: 200_000 }],
  }));
  writeFileSync(join(dir, "cometix-prices.json"), "{}");
  const tracker = new SessionTracker({
    ledger: new CostLedger(join(dir, "ledger.json")),
    git: new GitCollector(),
    modelsRegistry: models,
  });
  const config: UserConfig = { ...DEFAULT_CONFIG, modules: { ...DEFAULT_CONFIG.modules, git: false } };
  const state: StatuslineState = {
    thread: {
      id: "ctx",
      name: null,
      agent: { state: "ready" },
      model: { id: "gpt-test", display_name: "GPT Test", provider: "openai" },
      workspace: { cwd: dir },
      usage: { context: { used_tokens: 20_000 } },
    },
  };
  try {
    const ctx = tracker.buildRenderContext(state, config, 1_700_000_000_000);
    assert.equal(ctx.context.windowSize, 200_000);
    assert.equal(ctx.context.usedPct, 10);
    assert.equal(ctx.context.remainingPct, 90);

    const reported: StatuslineState = {
      ...state,
      thread: state.thread && {
        ...state.thread,
        usage: { context: { used_tokens: 20_000, used_percentage: 40 } },
      },
    };
    const overridden = tracker.buildRenderContext(reported, config, 1_700_000_000_000);
    assert.equal(overridden.context.usedPct, 40);
    assert.equal(overridden.context.windowSize, 200_000);
  } finally {
    tracker.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("dated cometix-prices tiers lose to pricingOverrides and beat models_cache", () => {
  const dir = tempDir();
  const now = Date.UTC(2026, 0, 15, 12, 0, 0);
  const today = new Date(now - 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const book = registry(dir, {
    models: [{ slug: "gpt-test", context_window: 1000, pricing: rate(1, 0, 0) }],
  }, {
    "gpt-test": { t: [[today, rate(4, 0, 0)], [null, rate(2, 0, 0)]] },
  });
  try {
    assert.equal(book.resolveForRender("gpt-test", "GPT Test", { overrides: {}, nowMs: now }).price?.inputPerMillion, 2);
    writeFileSync(join(dir, "cometix-prices.json"), JSON.stringify({
      "gpt-test": { t: [["2099-01-01", rate(4, 1, 8)], [null, rate(2, 0, 0)]] },
    }));
    const dated = new LocalModelsRegistry({
      modelsCachePath: join(dir, "models_cache.json"),
      externalPricesPath: join(dir, "cometix-prices.json"),
    });
    assert.equal(dated.resolveForRender("gpt-test", undefined, { overrides: {}, nowMs: now }).price?.inputPerMillion, 4);
    const overridden = dated.resolveForRender("GPT-Test", "GPT Test", {
      overrides: { "GPT-Test": rate(7, 0, 0) },
      nowMs: now,
    });
    assert.equal(overridden.price?.inputPerMillion, 7);
    assert.equal(estimateTokenCostUsd({
      total_input_tokens: 1_000_000,
      cache_read_input_tokens: 0,
      cache_write_input_tokens: 0,
      other_input_tokens: 1_000_000,
      output_tokens: 0,
    }, overridden.price), 7);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("resolveForRender reuses one parsed model until the file fingerprint changes", () => {
  const dir = tempDir();
  const modelsPath = join(dir, "models_cache.json");
  const pricesPath = join(dir, "cometix-prices.json");
  writeFileSync(modelsPath, JSON.stringify({ models: [{ slug: "m", context_window: 10 }] }));
  writeFileSync(pricesPath, "{}");
  const book = new LocalModelsRegistry({ modelsCachePath: modelsPath, externalPricesPath: pricesPath });
  try {
    const pricing = { overrides: {}, nowMs: 1_700_000_000_000 };
    const first = book.resolveForRender("m", undefined, pricing).model;
    const second = book.resolveForRender("m", undefined, pricing).model;
    assert.equal(first, second);
    assert.equal(first?.contextWindow, 10);
    writeFileSync(modelsPath, JSON.stringify({ models: [{ slug: "m", context_window: 20 }] }));
    const third = book.resolveForRender("m", undefined, pricing).model;
    assert.notEqual(third, first);
    assert.equal(third?.contextWindow, 20);
    assert.equal(book.resolveForRender("m").model, third);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
