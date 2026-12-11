import { estimateTokenCostUsd, LocalModelsRegistry } from "../config/models-cache.js";
import type {
  QuotaMetric, RateLimitSnapshot, RenderContext, StatuslineState, UserConfig,
} from "../protocol/types.js";
import { GitCollector } from "./git.js";
import { CostLedger } from "./ledger.js";
import type { PriceSyncer } from "./price-sync.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_MS = 24 * 60 * 60 * 1000;
const THREAD_IDLE_MS = 2 * 60 * 60 * 1000;
const MAX_THREADS = 128;

interface ThreadMetrics {
  startedAt: number;
  turnStartedAt: number | null;
  lastSeenAt: number;
}

function clamp(value: number, max: number): number {
  return Math.min(max, Math.max(0, value));
}

function counter(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

export function formatResetTime(resetsAtSec: number, nowMs: number): string {
  const date = new Date(resetsAtSec * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  const time = `${hour}:${minute}`;
  return Math.abs(date.getTime() - nowMs) <= DAY_MS ? time : `${WEEKDAYS[date.getDay()]} ${time}`;
}

export function computeElapsedPct(
  windowMinutes: number | null,
  resetsAtSec: number | null,
  nowMs: number,
): number | null {
  const windowSec = (windowMinutes ?? 0) * 60;
  if (!Number.isFinite(windowSec) || windowSec <= 0
    || resetsAtSec === null || !Number.isFinite(resetsAtSec) || !Number.isFinite(nowMs)) {
    return null;
  }
  const elapsedSec = windowSec - (resetsAtSec - nowMs / 1000);
  return clamp(elapsedSec / windowSec, 1) * 100;
}

function paceDelta(usedPct: number, elapsedPct: number | null): number | null {
  return elapsedPct === null || !Number.isFinite(usedPct) ? null : Math.round(usedPct - elapsedPct) || 0;
}

export function computePaceDeltaPct(
  usedPct: number,
  windowMinutes: number | null,
  resetsAtSec: number | null,
  nowMs: number,
): number | null {
  return paceDelta(usedPct, computeElapsedPct(windowMinutes, resetsAtSec, nowMs));
}

function quotaWindows(snapshot: RateLimitSnapshot, nowMs: number): QuotaMetric[] {
  const metrics: QuotaMetric[] = [];
  for (const window of [snapshot?.primary_limit, snapshot?.secondary_limit]) {
    if (!window) continue;
    const usedPct = counter(window.used_percent);
    if (usedPct === null) continue;
    const minutes = window.window_minutes;
    const label = minutes === 300 ? "5h" : minutes === 10080 ? "7d" : null;
    if (label === null || minutes === null || metrics.some((metric) => metric.label === label)) continue;
    const resetsAt = counter(window.resets_at);
    const expired = resetsAt !== null && resetsAt * 1000 <= nowMs;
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
      paceDeltaPct: expired ? null : paceDelta(usedPct, elapsedPct),
    });
  }
  if (metrics[0]?.label === "7d" && metrics.length === 2) metrics.reverse();
  return metrics;
}

export function computeQuotaMetrics(snapshots: unknown, nowMs = Date.now()): QuotaMetric[] {
  if (!Array.isArray(snapshots)) return [];
  let fallback: QuotaMetric[] = [];
  for (const snapshot of snapshots as RateLimitSnapshot[]) {
    if (fallback.length && snapshot?.limit_id !== "codex") continue;
    const metrics = quotaWindows(snapshot, nowMs);
    if (!metrics.length) continue;
    if (snapshot.limit_id === "codex") return metrics;
    fallback = metrics;
  }
  return fallback;
}

export class SessionTracker {
  private readonly git: GitCollector;
  private readonly ledger: CostLedger;
  private readonly modelsRegistry: LocalModelsRegistry;
  private readonly priceSyncer: PriceSyncer | undefined;
  private readonly threads = new Map<string, ThreadMetrics>();

  constructor(options: {
    git?: GitCollector;
    ledger?: CostLedger;
    modelsRegistry?: LocalModelsRegistry;
    priceSyncer?: PriceSyncer;
  } = {}) {
    this.git = options.git ?? new GitCollector();
    this.ledger = options.ledger ?? new CostLedger();
    this.modelsRegistry = options.modelsRegistry ?? new LocalModelsRegistry();
    this.priceSyncer = options.priceSyncer;
  }

  buildRenderContext(
    state: StatuslineState,
    config: UserConfig,
    nowMs = Date.now(),
  ): RenderContext {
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
      nativeCost === null && usage ? { overrides: config.pricingOverrides, nowMs } : undefined,
    );
    const sessionUsd = nativeCost ?? estimateTokenCostUsd(usage, price);
    const estimated = sessionUsd !== null && nativeCost === null;
    if (sessionUsd !== null) this.ledger.record(threadId, sessionUsd, estimated ? "estimated" : "native", nowMs);
    const today = this.ledger.getTodaySummary(nowMs);
    const context = thread?.usage?.context;
    const usedTokens = counter(context?.used_tokens);
    const windowSize = counter(context?.context_window_size) || counter(model?.contextWindow) || null;
    const tokenPct = windowSize && usedTokens !== null ? (usedTokens / windowSize) * 100 : null;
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
        windowSize,
      },
      cache: { hitPct, cachedTokens, totalInputTokens },
      quotas: computeQuotaMetrics(state.account?.rate_limits, nowMs),
      cost: { sessionUsd, todayUsd: today.cost > 0 ? today.cost : null, estimated, todayEstimated: today.estimated },
      timing: {
        turnElapsedSec: turnStartedAt === null ? null : Math.max(0, nowMs - turnStartedAt) / 1000,
        sessionElapsedSec: metrics ? Math.max(0, nowMs - metrics.startedAt) / 1000 : 0,
      },
    };
  }

  private observeThread(threadId: string, nowMs: number): ThreadMetrics | undefined {
    for (const [id, metrics] of this.threads) {
      if (nowMs - metrics.lastSeenAt >= THREAD_IDLE_MS) this.threads.delete(id);
    }
    if (!threadId) return undefined;
    const metrics = this.threads.get(threadId) ?? { startedAt: nowMs, turnStartedAt: null, lastSeenAt: nowMs };
    metrics.lastSeenAt = nowMs;
    this.threads.delete(threadId);
    this.threads.set(threadId, metrics);
    if (this.threads.size > MAX_THREADS) this.threads.delete(this.threads.keys().next().value!);
    return metrics;
  }

  dispose(): void {
    this.git.dispose();
    this.priceSyncer?.dispose();
    this.ledger.flushSync();
    this.threads.clear();
  }
}
