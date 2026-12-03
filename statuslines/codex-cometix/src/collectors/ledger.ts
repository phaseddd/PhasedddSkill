import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { CostSource } from "../protocol/types.js";

type Checkpoint = Partial<Record<CostSource | "legacy", number>>;
type Baseline = { lastDay: string; amounts: Checkpoint };

const WRITE_DELAY_MS = 150;
const REFRESH_INTERVAL_MS = 4000;
const STALE_LOCK_MS = 60_000;
const HISTORY_DAYS = 30;
const MAX_INACTIVE_BASELINES = 2048;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function getLedgerPath(): string {
  return process.env.CODEX_COMETIX_LEDGER
    || join(process.env.CODEX_HOME || join(homedir(), ".codex"), "cometix-ledger.json");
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

function decodeCheckpoint(value: unknown): Checkpoint | undefined {
  // V1 stored a number without its source.
  if (isAmount(value)) return { legacy: value };
  if (!isObject(value)) return undefined;
  const native = isAmount(value.native) ? value.native : undefined;
  const estimated = isAmount(value.estimated) ? value.estimated : undefined;
  const legacy = isAmount(value.legacy) ? value.legacy : undefined;
  return native === undefined && estimated === undefined && legacy === undefined ? undefined : { native, estimated, legacy };
}

function higher(a: number | undefined, b: number | undefined): number | undefined {
  return a === undefined ? b : b === undefined ? a : Math.max(a, b);
}

function mergeAmounts(previous: Checkpoint | undefined, incoming: Checkpoint): Checkpoint {
  if (!previous) return incoming;
  const native = higher(previous.native, incoming.native);
  const estimated = higher(previous.estimated, incoming.estimated);
  const legacy = higher(previous.legacy, incoming.legacy);
  if (native === previous.native && estimated === previous.estimated && legacy === previous.legacy) return previous;
  return { native, estimated, legacy };
}

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code;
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
  private readonly days = new Map<string, Map<string, Checkpoint>>();
  private readonly baselines = new Map<string, Baseline>();
  private retainedFrom = "";
  private total: { day: string; cost: number } | undefined;
  private revision = 0;
  private savedRevision = 0;
  private timer: NodeJS.Timeout | undefined;
  private writing = false;
  private lastDiskRead = Date.now();

  constructor(filePath = getLedgerPath()) {
    this.filePath = resolve(filePath);
    this.directory = dirname(this.filePath);
    this.lockPath = `${this.filePath}.lock`;
    this.pendingPrefix = `${basename(this.filePath)}.`;
    quiet(() => { this.mergeFromDiskSync(); });
  }

  record(threadId: string, sessionCostUsd: number, source: CostSource = "native", nowMs = Date.now()): number {
    if (threadId && isAmount(sessionCostUsd)
      && this.setCheckpoint(localDateKey(nowMs), threadId, { [source]: sessionCostUsd })) {
      this.revision += 1;
      this.scheduleWrite();
    }
    return this.getTodayTotal(nowMs);
  }

  getTodayTotal(nowMs = Date.now()): number {
    const now = Date.now();
    if (!this.writing && !this.timer && now - this.lastDiskRead >= REFRESH_INTERVAL_MS) {
      this.lastDiskRead = now;
      void this.mergeFromDisk().catch(() => {});
    }

    const day = localDateKey(nowMs);
    if (day === this.total?.day) return this.total.cost;
    this.compactHistory(nowMs);
    const previous = new Map<string, Checkpoint>();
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
        if (amounts.native !== undefined) {
          // Preserve an old cumulative baseline when it agrees with the first native reading.
          const legacy = earlier.legacy ?? 0;
          const baseline = earlier.native ?? (legacy <= amounts.native ? legacy : 0);
          cost += Math.max(0, amounts.native - baseline);
        } else if (earlier.native === undefined) {
          const cumulative = higher(amounts.estimated, amounts.legacy) ?? 0;
          cost += Math.max(0, cumulative - (higher(earlier.estimated, earlier.legacy) ?? 0));
        }
      }
    }
    this.total = { day, cost };
    return cost;
  }

  flushSync(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.savedRevision === this.revision) return;

    let locked = false;
    let temporary: string | undefined;
    try {
      mkdirSync(this.directory, { recursive: true });
      try {
        mkdirSync(this.lockPath);
        locked = true;
      } catch (error) {
        if (codeOf(error) !== "EEXIST") throw error;
      }

      // An exiting process can publish its checkpoints while a peer owns the ledger lock.
      const pending = locked ? this.mergeFromDiskSync() : [];
      const target = locked ? this.filePath : `${this.filePath}.${process.pid}-${randomUUID()}.pending`;
      temporary = `${target}.${randomUUID()}.tmp`;
      writeFileSync(temporary, this.serialize(), { flag: "wx", mode: 0o600 });
      renameSync(temporary, target);
      temporary = undefined;
      this.savedRevision = this.revision;
      for (const path of pending) quiet(() => unlinkSync(path));
    } catch {
      this.scheduleWrite();
    } finally {
      if (temporary) quiet(() => unlinkSync(temporary!));
      if (locked) quiet(() => rmdirSync(this.lockPath));
    }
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
    const amounts = mergeAmounts(previous?.amounts, incoming);
    const lastDay = previous && previous.lastDay > day ? previous.lastDay : day;
    if (previous && amounts === previous.amounts && lastDay === previous.lastDay) return false;
    this.baselines.set(thread, { lastDay, amounts });
    this.total = undefined;
    return true;
  }

  private foldHistory(): boolean {
    let changed = false;
    for (const [day, threads] of this.days) {
      if (day >= this.retainedFrom) continue;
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

  private merge(text: string): void {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return;
    }
    if (!isObject(data)) return;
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
    if (!isObject(days)) return;
    for (const [day, threads] of Object.entries(days)) {
      if (!DAY_KEY.test(day) || !isObject(threads)) continue;
      for (const [thread, value] of Object.entries(threads)) {
        const amounts = decodeCheckpoint(value);
        if (thread && amounts) this.setCheckpoint(day, thread, amounts);
      }
    }
  }

  private pendingFiles(names: string[]): string[] {
    return names.filter((name) => name.startsWith(this.pendingPrefix)
      && /^\d+-[0-9a-f-]{36}\.pending$/.test(name.slice(this.pendingPrefix.length)))
      .map((name) => join(this.directory, name));
  }

  private mergeFromDiskSync(): string[] {
    const pending = this.pendingFiles(readOptional(() => readdirSync(this.directory), []));
    for (const path of pending) this.merge(readOptional(() => readFileSync(path, "utf8"), ""));
    this.merge(readOptional(() => readFileSync(this.filePath, "utf8"), ""));
    this.trimInactiveBaselines();
    this.lastDiskRead = Date.now();
    return pending;
  }

  private async mergeFromDisk(): Promise<string[]> {
    const pending = this.pendingFiles(await readOptionalAsync(() => readdir(this.directory), []));
    const records = await Promise.all(pending.map((path) => readOptionalAsync(() => readFile(path, "utf8"), "")));
    for (const record of records) this.merge(record);
    // Read the ledger after the pending files in case a peer has just consolidated them.
    this.merge(await readOptionalAsync(() => readFile(this.filePath, "utf8"), ""));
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
    if (this.writing || this.timer || this.savedRevision === this.revision) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.persist();
    }, WRITE_DELAY_MS);
    this.timer.unref();
  }

  private async persist(): Promise<void> {
    let locked = false;
    let temporary: string | undefined;
    this.writing = true;
    try {
      await mkdir(this.directory, { recursive: true });
      try {
        await mkdir(this.lockPath);
      } catch (error) {
        if (codeOf(error) !== "EEXIST") throw error;
        const lock = await stat(this.lockPath);
        if (Date.now() - lock.mtimeMs >= STALE_LOCK_MS) await rmdir(this.lockPath);
        return;
      }
      locked = true;
      const pending = await this.mergeFromDisk();
      const revision = this.revision;
      temporary = `${this.filePath}.${process.pid}-${randomUUID()}.tmp`;
      await writeFile(temporary, this.serialize(), { flag: "wx", mode: 0o600 });
      await rename(temporary, this.filePath);
      temporary = undefined;
      this.savedRevision = Math.max(this.savedRevision, revision);
      await Promise.all(pending.map((path) => unlink(path).catch(() => {})));
    } catch {
      // Keep the pending checkpoints for another attempt.
    } finally {
      if (temporary) await unlink(temporary).catch(() => {});
      if (locked) await rmdir(this.lockPath).catch(() => {});
      this.writing = false;
      this.scheduleWrite();
    }
  }
}
