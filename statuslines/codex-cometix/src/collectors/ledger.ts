import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { CostSource } from "../protocol/types.js";

type Checkpoint = {
  native?: number;
  nativeBanked?: number;
  nativeResets?: number;
  estimated?: number;
  estimatedBanked?: number;
  estimatedResets?: number;
  legacy?: number;
};
type Baseline = { lastDay: string; amounts: Checkpoint };
type TodaySummary = { cost: number; estimated: boolean };

const RESET_EPSILON = 1e-6;

const WRITE_DELAY_MS = 150;
const REFRESH_INTERVAL_MS = 4000;
const STALE_LOCK_MS = 60_000;
const HISTORY_DAYS = 30;
const MAX_INACTIVE_BASELINES = 2048;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const OWNER_NAME = /^owner-(\d+)-[0-9a-f-]{36}$/i;

export function getLedgerPath(): string {
  return process.env.CODEX_COMETIX_LEDGER
    || join(process.env.CODEX_HOME || join(homedir(), ".codex"), "cometix-ledger-v2.json");
}

export function localDateKey(nowMs = Date.now()): string {
  const timestamp = new Date(nowMs);
  const date = Number.isNaN(timestamp.getTime()) ? new Date() : timestamp;
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNonNegInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function decodeCheckpoint(value: unknown): Checkpoint | undefined {
  // V1 stored a number without its source.
  if (isAmount(value)) return { legacy: value };
  if (!isObject(value)) return undefined;
  const native = isAmount(value.native) ? value.native : undefined;
  const nativeBanked = native !== undefined && isAmount(value.nativeBanked) && value.nativeBanked > 0
    ? value.nativeBanked : undefined;
  const nativeResets = native !== undefined && isNonNegInt(value.nativeResets) && value.nativeResets > 0
    ? value.nativeResets : undefined;
  const estimated = isAmount(value.estimated) ? value.estimated : undefined;
  const estimatedBanked = estimated !== undefined && isAmount(value.estimatedBanked) && value.estimatedBanked > 0
    ? value.estimatedBanked : undefined;
  const estimatedResets = estimated !== undefined && isNonNegInt(value.estimatedResets) && value.estimatedResets > 0
    ? value.estimatedResets : undefined;
  const legacy = isAmount(value.legacy) ? value.legacy : undefined;
  if (native === undefined && estimated === undefined && legacy === undefined) return undefined;
  const out: Checkpoint = {};
  if (native !== undefined) out.native = native;
  if (nativeBanked !== undefined) out.nativeBanked = nativeBanked;
  if (nativeResets !== undefined) out.nativeResets = nativeResets;
  if (estimated !== undefined) out.estimated = estimated;
  if (estimatedBanked !== undefined) out.estimatedBanked = estimatedBanked;
  if (estimatedResets !== undefined) out.estimatedResets = estimatedResets;
  if (legacy !== undefined) out.legacy = legacy;
  return out;
}

function higher(a: number | undefined, b: number | undefined): number | undefined {
  return a === undefined ? b : b === undefined ? a : Math.max(a, b);
}

function mergeSourceTrack(
  prevVal: number | undefined,
  prevBanked: number | undefined,
  prevResets: number | undefined,
  incVal: number | undefined,
  incBanked: number | undefined,
  incResets: number | undefined,
): { val?: number; banked?: number; resets?: number } {
  if (prevVal === undefined) return { val: incVal, banked: incBanked, resets: incResets };
  if (incVal === undefined) return { val: prevVal, banked: prevBanked, resets: prevResets };
  const pr = prevResets ?? 0;
  const ir = incResets ?? 0;
  if (ir > pr) return { val: incVal, banked: incBanked, resets: incResets };
  if (pr > ir) return { val: prevVal, banked: prevBanked, resets: prevResets };
  const val = Math.max(prevVal, incVal);
  const banked = higher(prevBanked, incBanked);
  return { val, banked: banked && banked > 0 ? banked : undefined, resets: pr > 0 ? pr : undefined };
}

function mergeAmounts(previous: Checkpoint | undefined, incoming: Checkpoint): Checkpoint {
  if (!previous) return incoming;
  const nat = mergeSourceTrack(
    previous.native, previous.nativeBanked, previous.nativeResets,
    incoming.native, incoming.nativeBanked, incoming.nativeResets,
  );
  const est = mergeSourceTrack(
    previous.estimated, previous.estimatedBanked, previous.estimatedResets,
    incoming.estimated, incoming.estimatedBanked, incoming.estimatedResets,
  );
  const legacy = higher(previous.legacy, incoming.legacy);
  if (
    nat.val === previous.native &&
    nat.banked === previous.nativeBanked &&
    nat.resets === previous.nativeResets &&
    est.val === previous.estimated &&
    est.banked === previous.estimatedBanked &&
    est.resets === previous.estimatedResets &&
    legacy === previous.legacy
  ) {
    return previous;
  }
  const out: Checkpoint = {};
  if (nat.val !== undefined) out.native = nat.val;
  if (nat.banked !== undefined) out.nativeBanked = nat.banked;
  if (nat.resets !== undefined) out.nativeResets = nat.resets;
  if (est.val !== undefined) out.estimated = est.val;
  if (est.banked !== undefined) out.estimatedBanked = est.banked;
  if (est.resets !== undefined) out.estimatedResets = est.resets;
  if (legacy !== undefined) out.legacy = legacy;
  return out;
}

/**
 * Advances a baseline across strictly later days: for each source present on the newer day,
 * the newer day's end-of-day running counter supersedes the older day's counter (even if a
 * same-day /clear reset lowered it).
 */
function advanceEarlier(earlier: Checkpoint | undefined, laterDayAmounts: Checkpoint): Checkpoint {
  if (!earlier) {
    const init: Checkpoint = {};
    if (laterDayAmounts.native !== undefined) init.native = laterDayAmounts.native;
    if (laterDayAmounts.estimated !== undefined) init.estimated = laterDayAmounts.estimated;
    if (laterDayAmounts.legacy !== undefined) init.legacy = laterDayAmounts.legacy;
    return init;
  }
  const native = laterDayAmounts.native !== undefined ? laterDayAmounts.native : earlier.native;
  const estimated = laterDayAmounts.estimated !== undefined ? laterDayAmounts.estimated : earlier.estimated;
  const legacy = laterDayAmounts.legacy !== undefined ? laterDayAmounts.legacy : earlier.legacy;
  if (native === earlier.native && estimated === earlier.estimated && legacy === earlier.legacy) return earlier;
  const out: Checkpoint = {};
  if (native !== undefined) out.native = native;
  if (estimated !== undefined) out.estimated = estimated;
  if (legacy !== undefined) out.legacy = legacy;
  return out;
}

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code;
}

function ownerHasExited(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return codeOf(error) === "ESRCH";
  }
}

function readOptional<T>(action: () => T, fallback: T): T {
  try {
    return action();
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw error;
    return fallback;
  }
}

async function readOptionalAsync<T>(action: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw error;
    return fallback;
  }
}

function quiet(action: () => void): void {
  try {
    action();
  } catch {
    // Cleanup is best effort.
  }
}

export class CostLedger {
  private readonly filePath: string;
  private readonly directory: string;
  private readonly lockPath: string;
  private readonly pendingPrefix: string;
  private legacyImportPath: string | undefined;
  private readonly days = new Map<string, Map<string, Checkpoint>>();
  private readonly baselines = new Map<string, Baseline>();
  private retainedFrom = "";
  private total: { day: string; summary: TodaySummary } | undefined;
  private revision = 0;
  private savedRevision = 0;
  private timer: NodeJS.Timeout | undefined;
  private writing = false;
  private lastDiskRead = Date.now();

  constructor(filePath?: string) {
    this.filePath = resolve(filePath ?? getLedgerPath());
    this.directory = dirname(this.filePath);
    this.lockPath = `${this.filePath}.lock`;
    this.pendingPrefix = `${basename(this.filePath)}.`;
    if (filePath === undefined && !process.env.CODEX_COMETIX_LEDGER) {
      const legacy = join(this.directory, "cometix-ledger.json");
      if (existsSync(legacy)) this.legacyImportPath = legacy;
    }
    quiet(() => { this.mergeFromDiskSync(); });
    if (this.legacyImportPath) this.flushSync();
  }

  record(threadId: string, sessionCostUsd: number, source: CostSource = "native", nowMs = Date.now()): number {
    if (threadId && isAmount(sessionCostUsd)) {
      const day = localDateKey(nowMs);
      if (this.recordLiveCheckpoint(day, threadId, sessionCostUsd, source)) {
        this.revision += 1;
        this.scheduleWrite();
      }
    }
    return this.getTodayTotal(nowMs);
  }

  getTodayTotal(nowMs = Date.now()): number {
    return this.getTodaySummary(nowMs).cost;
  }

  private getEarlierBaseline(day: string, thread: string): Checkpoint {
    let earlier: Checkpoint | undefined = this.baselines.get(thread)?.amounts;
    const pastDays = Array.from(this.days.keys())
      .filter((d) => d < day)
      .sort();
    for (const pastDay of pastDays) {
      const amounts = this.days.get(pastDay)?.get(thread);
      if (amounts) earlier = advanceEarlier(earlier, amounts);
    }
    return earlier ?? {};
  }

  getTodaySummary(nowMs = Date.now()): TodaySummary {
    const now = Date.now();
    if (!this.writing && !this.timer && now - this.lastDiskRead >= REFRESH_INTERVAL_MS) {
      this.lastDiskRead = now;
      void this.mergeFromDisk().catch(() => {});
    }

    const day = localDateKey(nowMs);
    if (day === this.total?.day) return { ...this.total.summary };
    this.compactHistory(nowMs);
    const previous = new Map<string, Checkpoint>();
    const today = this.days.get(day);
    let cost = 0;
    let estimated = false;
    if (today) {
      const pastDays = Array.from(this.days.keys())
        .filter((d) => d < day)
        .sort();
      for (const pastDay of pastDays) {
        const threads = this.days.get(pastDay)!;
        for (const [thread, amounts] of threads) {
          if (today.has(thread)) previous.set(thread, advanceEarlier(previous.get(thread), amounts));
        }
      }
      for (const [thread, amounts] of today) {
        const baseFromHistory = this.baselines.get(thread)?.amounts;
        const prevDays = previous.get(thread);
        const earlier = prevDays ? advanceEarlier(baseFromHistory, prevDays) : (baseFromHistory ?? {});
        if (amounts.native !== undefined) {
          if ((amounts.nativeResets ?? 0) > 0) {
            // Prior segment(s) before /clear were already banked into nativeBanked.
            const delta = (amounts.nativeBanked ?? 0) + amounts.native;
            cost += delta;
          } else {
            // Preserve an old cumulative baseline when it agrees with the first native reading.
            const legacy = earlier.legacy ?? 0;
            const legacyBaseline = earlier.native === undefined && legacy <= amounts.native ? legacy : 0;
            const delta = Math.max(0, amounts.native - (earlier.native ?? legacyBaseline));
            cost += (amounts.nativeBanked ?? 0) + delta;
            estimated ||= delta > 0 && legacyBaseline > 0;
          }
        } else if (earlier.native === undefined) {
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

  flushSync(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.legacyImportPath && this.savedRevision === this.revision) return;

    let owner: string | undefined;
    let temporary: string | undefined;
    try {
      mkdirSync(this.directory, { recursive: true });
      owner = this.acquireLockSync();

      // An exiting process can publish its checkpoints while a peer owns the ledger lock.
      const pending = owner ? this.mergeFromDiskSync(true) : [];
      if (this.savedRevision === this.revision && !pending.length && !(owner && this.legacyImportPath)) return;
      const target = owner ? this.filePath : `${this.filePath}.${process.pid}-${randomUUID()}.pending`;
      temporary = `${target}.${randomUUID()}.tmp`;
      writeFileSync(temporary, this.serialize(), { flag: "wx", mode: 0o600 });
      renameSync(temporary, target);
      temporary = undefined;
      this.savedRevision = this.revision;
      if (owner) this.legacyImportPath = undefined;
      for (const path of pending) quiet(() => unlinkSync(path));
    } catch {
      // Retry if the process is still running.
    } finally {
      if (temporary) quiet(() => unlinkSync(temporary!));
      if (owner) {
        const marker = join(this.lockPath, owner);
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
  private recordLiveCheckpoint(day: string, thread: string, sessionCostUsd: number, source: CostSource): boolean {
    if (day < this.retainedFrom) return this.setBaseline(thread, day, { [source]: sessionCostUsd });
    let threads = this.days.get(day);
    if (!threads) {
      threads = new Map();
      this.days.set(day, threads);
    }
    const previous = threads.get(thread);
    const bankedKey = source === "native" ? "nativeBanked" : "estimatedBanked";
    const resetsKey = source === "native" ? "nativeResets" : "estimatedResets";
    const prevVal = previous?.[source];
    const prevBanked = previous?.[bankedKey] ?? 0;
    const prevResets = previous?.[resetsKey] ?? 0;

    if (prevVal !== undefined) {
      if (sessionCostUsd + RESET_EPSILON < prevVal) {
        // Same-day cumulative cost drop (e.g. /clear): bank the prior segment's contribution!
        let priorSegment = prevVal;
        if (prevResets === 0) {
          const earlier = this.getEarlierBaseline(day, thread);
          const earlierBase = source === "native"
            ? (earlier.native ?? (earlier.legacy !== undefined && earlier.legacy <= prevVal ? earlier.legacy : 0))
            : (higher(earlier.estimated, earlier.legacy) ?? 0);
          priorSegment = Math.max(0, prevVal - earlierBase);
        }
        const nextBanked = prevBanked + priorSegment;
        const next: Checkpoint = {
          ...previous,
          [source]: sessionCostUsd,
          [resetsKey]: prevResets + 1,
        };
        if (nextBanked > 0) next[bankedKey] = nextBanked;
        threads.set(thread, next);
        this.total = undefined;
        return true;
      }
      if (sessionCostUsd <= prevVal) return false;
      threads.set(thread, { ...previous, [source]: sessionCostUsd });
      this.total = undefined;
      return true;
    }

    // First reading for this source today: check if a reset happened across midnight before first tick.
    const earlier = this.getEarlierBaseline(day, thread);
    const earlierBase = source === "native"
      ? earlier.native
      : higher(earlier.estimated, earlier.legacy);
    const next: Checkpoint = { ...(previous ?? {}), [source]: sessionCostUsd };
    if (earlierBase !== undefined && sessionCostUsd + RESET_EPSILON < earlierBase) {
      next[resetsKey] = 1;
    }
    threads.set(thread, next);
    this.total = undefined;
    return true;
  }

  private setCheckpoint(day: string, thread: string, incoming: Checkpoint): boolean {
    if (day < this.retainedFrom) return this.setBaseline(thread, day, incoming);
    let threads = this.days.get(day);
    if (!threads) {
      threads = new Map();
      this.days.set(day, threads);
    }
    const previous = threads.get(thread);
    const amounts = mergeAmounts(previous, incoming);
    if (amounts === previous) return false;
    threads.set(thread, amounts);
    this.total = undefined;
    return true;
  }

  private setBaseline(thread: string, day: string, incoming: Checkpoint): boolean {
    const previous = this.baselines.get(thread);
    let amounts: Checkpoint;
    let lastDay: string;
    if (!previous) {
      amounts = advanceEarlier(undefined, incoming);
      lastDay = day;
    } else if (day > previous.lastDay) {
      amounts = advanceEarlier(previous.amounts, incoming);
      lastDay = day;
    } else if (day === previous.lastDay) {
      amounts = mergeAmounts(previous.amounts, incoming);
      lastDay = previous.lastDay;
    } else {
      // Strictly older day: only backfill sources missing from the newer baseline.
      amounts = advanceEarlier(incoming, previous.amounts);
      lastDay = previous.lastDay;
    }
    if (previous && amounts === previous.amounts && lastDay === previous.lastDay) return false;
    this.baselines.set(thread, { lastDay, amounts });
    this.total = undefined;
    return true;
  }

  private foldHistory(): boolean {
    let changed = false;
    const oldDays = Array.from(this.days.keys())
      .filter((day) => day < this.retainedFrom)
      .sort();
    for (const day of oldDays) {
      const threads = this.days.get(day)!;
      for (const [thread, amounts] of threads) this.setBaseline(thread, day, amounts);
      this.days.delete(day);
      changed = true;
    }
    if (changed) this.total = undefined;
    return changed;
  }

  private trimInactiveBaselines(): boolean {
    if (this.baselines.size <= MAX_INACTIVE_BASELINES) return false;
    const active = new Set<string>();
    for (const threads of this.days.values()) {
      for (const thread of threads.keys()) active.add(thread);
    }
    const inactive = [...this.baselines].filter(([thread]) => !active.has(thread));
    const excess = inactive.length - MAX_INACTIVE_BASELINES;
    if (excess <= 0) return false;
    inactive.sort((a, b) => a[1].lastDay.localeCompare(b[1].lastDay) || a[0].localeCompare(b[0]));
    for (const [thread] of inactive.slice(0, excess)) this.baselines.delete(thread);
    this.total = undefined;
    return true;
  }

  private compactHistory(nowMs: number): void {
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

  private merge(text: string): boolean {
    let data: unknown;
    try {
      data = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      return false;
    }
    if (!isObject(data)) return false;
    let days: unknown = data;
    if (data.version === 2) {
      const { retainedFrom, baselines } = data;
      if (typeof retainedFrom === "string" && DAY_KEY.test(retainedFrom) && retainedFrom > this.retainedFrom) {
        this.retainedFrom = retainedFrom;
        this.foldHistory();
      }
      if (isObject(baselines)) {
        for (const [thread, baseline] of Object.entries(baselines)) {
          if (!thread || !isObject(baseline) || typeof baseline.lastDay !== "string"
            || !DAY_KEY.test(baseline.lastDay) || baseline.lastDay >= this.retainedFrom) continue;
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

  private pendingFiles(names: string[]): string[] {
    return names.filter((name) => name.startsWith(this.pendingPrefix)
      && /^\d+-[0-9a-f-]{36}\.pending$/.test(name.slice(this.pendingPrefix.length)))
      .map((name) => join(this.directory, name));
  }

  private mergeFromDiskSync(importLegacy = false): string[] {
    const pending = this.pendingFiles(readOptional(() => readdirSync(this.directory), []));
    for (const path of pending) this.merge(readOptional(() => readFileSync(path, "utf8"), ""));
    const current = readOptional(() => readFileSync(this.filePath, "utf8"), undefined);
    const legacy = this.legacyImportPath;
    if (current !== undefined) {
      this.merge(current);
      this.legacyImportPath = undefined;
    } else if (importLegacy && legacy) {
      if (!this.merge(readOptional(() => readFileSync(legacy, "utf8"), ""))) this.legacyImportPath = undefined;
    }
    this.trimInactiveBaselines();
    this.lastDiskRead = Date.now();
    return pending;
  }

  private async mergeFromDisk(importLegacy = false): Promise<string[]> {
    const pending = this.pendingFiles(await readOptionalAsync(() => readdir(this.directory), []));
    const records = await Promise.all(pending.map((path) => readOptionalAsync(() => readFile(path, "utf8"), "")));
    for (const record of records) this.merge(record);
    // Read the ledger after the pending files in case a peer has just consolidated them.
    const current = await readOptionalAsync(() => readFile(this.filePath, "utf8"), undefined);
    const legacy = this.legacyImportPath;
    if (current !== undefined) {
      this.merge(current);
      this.legacyImportPath = undefined;
    } else if (importLegacy && legacy) {
      if (!this.merge(await readOptionalAsync(() => readFile(legacy, "utf8"), ""))) this.legacyImportPath = undefined;
    }
    this.trimInactiveBaselines();
    this.lastDiskRead = Date.now();
    return pending;
  }

  private serialize(): string {
    const days = Object.fromEntries(Array.from(this.days, ([day, threads]) => [day, Object.fromEntries(threads)] as const));
    return JSON.stringify({
      version: 2, retainedFrom: this.retainedFrom, baselines: Object.fromEntries(this.baselines), days,
    }) + "\n";
  }

  private scheduleWrite(): void {
    if (this.writing || this.timer || (!this.legacyImportPath && this.savedRevision === this.revision)) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.persist();
    }, WRITE_DELAY_MS);
    this.timer.unref();
  }

  private lockCandidate(): { owner: string; staging: string } {
    const owner = `owner-${process.pid}-${randomUUID()}`;
    return { owner, staging: `${this.lockPath}.${owner}.prepare` };
  }

  private acquireLockSync(): string | undefined {
    if (existsSync(this.lockPath)) return undefined;
    const { owner, staging } = this.lockCandidate();
    mkdirSync(staging);
    try {
      writeFileSync(join(staging, owner), "", { flag: "wx", mode: 0o600 });
      renameSync(staging, this.lockPath);
      return owner;
    } catch (error) {
      quiet(() => unlinkSync(join(staging, owner)));
      quiet(() => rmdirSync(staging));
      if (existsSync(this.lockPath)) return undefined;
      throw error;
    }
  }

  private async acquireLock(): Promise<string | undefined> {
    if (await readOptionalAsync(() => stat(this.lockPath), undefined)) return undefined;
    const { owner, staging } = this.lockCandidate();
    await mkdir(staging);
    try {
      // Publish a nonempty directory atomically so every valid lock already has an owner.
      await writeFile(join(staging, owner), "", { flag: "wx", mode: 0o600 });
      await rename(staging, this.lockPath);
      return owner;
    } catch (error) {
      await unlink(join(staging, owner)).catch(() => {});
      await rmdir(staging).catch(() => {});
      if (await readOptionalAsync(() => stat(this.lockPath), undefined)) return undefined;
      throw error;
    }
  }

  private async reclaimStaleLock(): Promise<void> {
    const entries = await readdir(this.lockPath);
    if (entries.length === 0) {
      const empty = await stat(this.lockPath);
      if (Date.now() - empty.mtimeMs >= STALE_LOCK_MS) await rmdir(this.lockPath);
      return;
    }
    const owner = entries.length === 1 ? entries[0]! : "";
    const match = OWNER_NAME.exec(owner);
    if (!match) return;
    const marker = join(this.lockPath, owner);
    const observed = await stat(marker);
    if (Date.now() - observed.mtimeMs < STALE_LOCK_MS || !ownerHasExited(Number(match[1]))) return;

    // Move only the observed token. A replaced lock has a different token, and
    // non-recursive rmdir cannot remove any newly published nonempty lock.
    const detached = `${this.lockPath}.reclaimed-${randomUUID()}`;
    await rename(marker, detached);
    try {
      await rmdir(this.lockPath);
    } finally {
      await unlink(detached).catch(() => {});
    }
  }

  private async persist(): Promise<void> {
    let owner: string | undefined;
    let temporary: string | undefined;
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
      await writeFile(temporary, this.serialize(), { flag: "wx", mode: 0o600 });
      await rename(temporary, this.filePath);
      temporary = undefined;
      this.savedRevision = Math.max(this.savedRevision, revision);
      this.legacyImportPath = undefined;
      await Promise.all(pending.map((path) => unlink(path).catch(() => {})));
    } catch {
      // Keep the pending checkpoints for another attempt.
    } finally {
      if (temporary) await unlink(temporary).catch(() => {});
      if (owner) await unlink(join(this.lockPath, owner)).then(() => rmdir(this.lockPath)).catch(() => {});
      this.writing = false;
      this.scheduleWrite();
    }
  }
}
