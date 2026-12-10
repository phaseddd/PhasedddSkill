import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import { CostLedger, getLedgerPath, localDateKey } from "../src/collectors/ledger.js";
import { GitCollector, parseGitPorcelainV2, parseGitShortStat } from "../src/collectors/git.js";
import {
  computeElapsedPct,
  computePaceDeltaPct,
  computeQuotaMetrics,
  formatResetTime,
  SessionTracker,
} from "../src/collectors/session-tracker.js";
import { LocalModelsRegistry } from "../src/config/models-cache.js";
import { DEFAULT_CONFIG } from "../src/config/schema.js";
import type { StatuslineState, UserConfig } from "../src/protocol/types.js";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function config(patch: {
  modules?: Partial<UserConfig["modules"]>;
  pricingOverrides?: UserConfig["pricingOverrides"];
} = {}): UserConfig {
  return {
    ...DEFAULT_CONFIG,
    modules: { ...DEFAULT_CONFIG.modules, ...patch.modules },
    pricingOverrides: { ...patch.pricingOverrides },
  };
}

describe("collectors", { concurrency: false }, () => {
  describe("ledger", () => {
    it("imports a v1 ledger once when the default v2 file is absent and leaves the v1 file untouched", () => {
      const dir = mkdtempSync(join(tmpdir(), "cometix-ledger-"));
      const previousHome = process.env.CODEX_HOME;
      const previousLedger = process.env.CODEX_COMETIX_LEDGER;
      const today = localDateKey(Date.UTC(2026, 11, 10, 20));
      const legacyBody = JSON.stringify({ [today]: { thread: 6.5 } });
      try {
        delete process.env.CODEX_COMETIX_LEDGER;
        process.env.CODEX_HOME = dir;
        writeFileSync(join(dir, "cometix-ledger.json"), legacyBody);
        const ledger = new CostLedger();
        try {
          assert.equal(getLedgerPath(), join(dir, "cometix-ledger-v2.json"));
          assert.equal(ledger.getTodayTotal(Date.UTC(2026, 11, 10, 20)), 6.5);
          assert.equal(ledger.getTodaySummary(Date.UTC(2026, 11, 10, 20)).estimated, true);
          assert.equal(existsSync(join(dir, "cometix-ledger-v2.json")), true);
          assert.equal(readFileSync(join(dir, "cometix-ledger.json"), "utf8"), legacyBody);
          const v2 = JSON.parse(readFileSync(join(dir, "cometix-ledger-v2.json"), "utf8")) as { version: number };
          assert.equal(v2.version, 2);
        } finally {
          ledger.flushSync();
        }
      } finally {
        if (previousHome === undefined) delete process.env.CODEX_HOME;
        else process.env.CODEX_HOME = previousHome;
        if (previousLedger === undefined) delete process.env.CODEX_COMETIX_LEDGER;
        else process.env.CODEX_COMETIX_LEDGER = previousLedger;
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("does not import v1 when the v2 file or an explicit path already exists", () => {
      const dir = mkdtempSync(join(tmpdir(), "cometix-ledger-skip-"));
      const today = localDateKey();
      const v2Path = join(dir, "cometix-ledger-v2.json");
      writeFileSync(join(dir, "cometix-ledger.json"), JSON.stringify({ [today]: { thread: 100 } }));
      writeFileSync(v2Path, JSON.stringify({
        version: 2,
        retainedFrom: "2020-01-01",
        baselines: {},
        days: { [today]: { thread: { native: 1.25 } } },
      }));
      const explicit = new CostLedger(v2Path);
      explicit.flushSync();
      assert.equal(explicit.getTodayTotal(), 1.25);
      assert.equal(explicit.getTodaySummary().estimated, false);

      const previous = process.env.CODEX_COMETIX_LEDGER;
      const envPath = join(dir, "env-ledger.json");
      process.env.CODEX_COMETIX_LEDGER = envPath;
      try {
        const fromEnv = new CostLedger();
        fromEnv.flushSync();
        assert.equal(fromEnv.getTodayTotal(), 0);
        assert.equal(existsSync(envPath), false);
      } finally {
        if (previous === undefined) delete process.env.CODEX_COMETIX_LEDGER;
        else process.env.CODEX_COMETIX_LEDGER = previous;
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("banks same-day drops (/clear), resists stale peer merges, lets native zero suppress estimates, and folds 30 days into baselines", () => {
      const dir = mkdtempSync(join(tmpdir(), "cometix-ledger-math-"));
      const file = join(dir, "ledger.json");
      const ledger = new CostLedger(file);
      const day0 = new Date(2026, 11, 9, 15, 0, 0).getTime();
      const now = new Date(2026, 11, 10, 15, 0, 0).getTime();
      const day2 = new Date(2026, 11, 11, 15, 0, 0).getTime();
      try {
        // CCometixLine-style banked: 0 -> 4 -> /clear(0) -> 1.5 = 5.5, second clear -> 0.2 = 5.7
        assert.equal(ledger.record("session", 0, "native", now), 0);
        assert.equal(ledger.record("session", 4, "native", now), 4);
        assert.equal(ledger.record("session", 0, "native", now), 4);
        assert.equal(ledger.record("session", 1.5, "native", now), 5.5);
        assert.equal(ledger.record("session", 0.2, "native", now), 5.7);
        assert.equal(ledger.getTodaySummary(now).estimated, false);
        ledger.flushSync();

        // Reload from disk preserves banked state and continues advancing cleanly
        const reloaded = new CostLedger(file);
        assert.equal(reloaded.getTodayTotal(now), 5.7);
        assert.equal(reloaded.record("session", 0.8, "native", now), 6.3);
        reloaded.flushSync();

        // Cross-day + mid-day /clear: Day0=10, Day1=14 -> clear(0) -> 1.5 => Day1=5.5; Day2=2.2 => Day2=0.7
        const cross = new CostLedger(join(dir, "cross.json"));
        cross.record("t-cross", 10, "native", day0);
        assert.equal(cross.record("t-cross", 14, "native", now), 4);
        assert.equal(cross.record("t-cross", 0, "native", now), 4);
        assert.equal(cross.record("t-cross", 1.5, "native", now), 5.5);
        assert.equal(Number(cross.record("t-cross", 2.2, "native", day2).toFixed(4)), 0.7);
        // Reset right after midnight before first Day1 tick (10 -> 1.5 => Day1=1.5)
        cross.record("t-midnight", 10, "native", day0);
        assert.equal(cross.record("t-midnight", 1.5, "native", now), 5.5 + 1.5);
        cross.flushSync();

        // Stale peer snapshot on disk (resets=0, native=3) must NOT double-bank active 5.0
        const peerFile = join(dir, "peer.json");
        const todayKey = localDateKey(now);
        writeFileSync(peerFile, JSON.stringify({
          version: 2,
          retainedFrom: "2020-01-01",
          baselines: {},
          days: { [todayKey]: { t: { native: 5 } } },
        }));
        writeFileSync(`${peerFile}.12345-${randomUUID()}.pending`, JSON.stringify({
          version: 2,
          retainedFrom: "2020-01-01",
          baselines: {},
          days: { [todayKey]: { t: { native: 3 } } },
        }));
        const peerLedger = new CostLedger(peerFile);
        assert.equal(peerLedger.getTodayTotal(now), 5);
        peerLedger.flushSync();

        const mixed = new CostLedger(join(dir, "mixed.json"));
        mixed.record("est", 4, "estimated", now);
        assert.equal(mixed.getTodaySummary(now).cost, 4);
        assert.equal(mixed.getTodaySummary(now).estimated, true);
        mixed.record("est", 0, "native", now);
        assert.equal(mixed.getTodaySummary(now).cost, 0);
        assert.equal(mixed.getTodaySummary(now).estimated, false);

        const folded = new CostLedger(join(dir, "fold.json"));
        const old = new Date(2026, 11, 10, 15, 0, 0);
        old.setDate(old.getDate() - 40);
        folded.record("thread", 2, "native", old.getTime());
        folded.record("thread", 5, "native", now);
        assert.equal(folded.getTodayTotal(now), 3);
        assert.equal(folded.getTodaySummary(now).estimated, false);
        folded.flushSync();
        mixed.flushSync();
      } finally {
        ledger.flushSync();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("reclaims a dead stale lock and refuses a live owner's lock", async () => {
      const dir = mkdtempSync(join(tmpdir(), "cometix-lock-"));
      const file = join(dir, "ledger.json");
      const lock = `${file}.lock`;
      const dead = `owner-2147483646-${randomUUID()}`;
      mkdirSync(lock);
      const marker = join(lock, dead);
      writeFileSync(marker, "");
      const stale = new Date(Date.now() - 120_000);
      utimesSync(marker, stale, stale);
      utimesSync(lock, stale, stale);
      const ledger = new CostLedger(file);
      try {
        ledger.record("thread", 2.5, "native");
        let reclaimed = false;
        for (let i = 0; i < 40; i += 1) {
          if (existsSync(file) && !existsSync(lock)) {
            reclaimed = true;
            break;
          }
          await delay(50);
        }
        assert.equal(reclaimed, true);
        const revived = new CostLedger(file);
        assert.equal(revived.getTodayTotal(), 2.5);
        revived.flushSync();
      } finally {
        ledger.flushSync();
      }

      const liveFile = join(dir, "live.json");
      const liveLock = `${liveFile}.lock`;
      const liveName = `owner-${process.pid}-${randomUUID()}`;
      mkdirSync(liveLock);
      const liveMarker = join(liveLock, liveName);
      writeFileSync(liveMarker, "");
      utimesSync(liveMarker, stale, stale);
      const live = new CostLedger(liveFile);
      try {
        live.record("thread", 8, "native");
        await delay(500);
        assert.equal(existsSync(liveLock), true);
        assert.equal(existsSync(liveFile), false);
      } finally {
        rmSync(liveLock, { recursive: true, force: true });
        live.flushSync();
        await delay(200);
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      }
    });
  });

  describe("session tracker", () => {
    const now = Date.UTC(2026, 11, 10, 18, 0, 0);

    function state(patch: Partial<StatuslineState> = {}): StatuslineState {
      return {
        app: { cli_version: "0.175.0", display_mode: "standard" },
        thread: {
          id: "thread-1",
          name: null,
          agent: { state: "ready" },
          model: { id: "gpt-5", display_name: "GPT-5", provider: "openai" },
          workspace: { cwd: "D:/repos/cometix" },
          usage: { context: { used_percentage: 40, used_tokens: 40, context_window_size: 100 } },
        },
        ...patch,
      };
    }

    it("keeps quota percents above 100 and leaves elapsed null when the reset is unknown", () => {
      const metrics = computeQuotaMetrics([
        {
          limit_id: "other",
          limit_name: null,
          primary_limit: { used_percent: 1, window_minutes: 300, resets_at: 1 },
          secondary_limit: null,
        },
        {
          limit_id: "codex",
          limit_name: null,
          primary_limit: { used_percent: 137.4, window_minutes: 10080, resets_at: now / 1000 + 86_400 },
          secondary_limit: { used_percent: 12, window_minutes: 300, resets_at: null },
        },
      ], now);
      assert.deepEqual(metrics.map((metric) => metric.label), ["5h", "7d"]);
      const five = metrics[0]!;
      const week = metrics[1]!;
      assert.equal(five.usedPct, 12);
      assert.equal(five.remainingPct, 88);
      assert.equal(five.elapsedPct, null);
      assert.equal(five.paceDeltaPct, null);
      assert.equal(five.expired, false);
      assert.equal(week.usedPct, 137.4);
      assert.equal(week.remainingPct, 0);
      assert.equal(week.expired, false);

      const expiredAt = now / 1000 - 10;
      const expired = computeQuotaMetrics([{
        limit_id: "codex",
        limit_name: null,
        primary_limit: { used_percent: 80, window_minutes: 300, resets_at: expiredAt },
        secondary_limit: null,
      }], now);
      assert.equal(expired[0]!.expired, true);
      assert.equal(expired[0]!.resetText, null);
      assert.equal(expired[0]!.paceDeltaPct, null);
      assert.equal(formatResetTime(Number.NaN, now), "");
      assert.match(formatResetTime(now / 1000 + 3600, now), /^\d{2}:\d{2}$/);
      assert.match(formatResetTime(now / 1000 + 3 * 86_400, now), /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{2}:\d{2}$/);
    });

    it("computes pace from the remaining window and does not invent a zero elapsed percent", () => {
      const resetsAt = now / 1000 + 9_000;
      assert.equal(computeElapsedPct(300, resetsAt, now), 50);
      assert.equal(computePaceDeltaPct(60, 300, resetsAt, now), 10);
      assert.equal(computePaceDeltaPct(40, 300, resetsAt, now), -10);
      assert.equal(computeElapsedPct(300, null, now), null);
      assert.equal(computeElapsedPct(0, resetsAt, now), null);
      assert.equal(computePaceDeltaPct(60, null, resetsAt, now), null);
    });

    it("records native cost without an estimate and prices tokens only when native cost is absent", () => {
      const dir = mkdtempSync(join(tmpdir(), "cometix-session-"));
      const ledger = new CostLedger(join(dir, "ledger.json"));
      const tracker = new SessionTracker({
        ledger,
        git: new GitCollector(),
        modelsRegistry: new LocalModelsRegistry({
          modelsCachePath: join(dir, "missing-models.json"),
          externalPricesPath: join(dir, "missing-prices.json"),
        }),
      });
      try {
        const native = tracker.buildRenderContext(state({
          thread: {
            id: "priced",
            name: null,
            agent: { state: "working" },
            model: { id: "gpt-5", display_name: "GPT-5", provider: "openai" },
            workspace: { cwd: "D:/repos/cometix" },
            usage: {
              context: { used_tokens: 25, context_window_size: 200 },
              cost: { total_cost_usd: 2 },
            },
          },
        }), config({ modules: { git: false } }), now);
        assert.equal(native.cost.sessionUsd, 2);
        assert.equal(native.cost.estimated, false);
        assert.equal(native.cost.todayUsd, 2);
        assert.equal(native.cost.todayEstimated, false);
        assert.equal(native.context.usedPct, 12.5);
        assert.equal(native.git, null);

        const estimated = tracker.buildRenderContext(state({
          thread: {
            id: "estimated",
            name: null,
            agent: { state: "ready" },
            model: { id: "gpt-5", display_name: "GPT-5", provider: "openai" },
            workspace: { cwd: "D:/repos/cometix" },
            usage: {
              context: {},
              total: {
                total_input_tokens: 1_000_000,
                cache_read_input_tokens: 0,
                cache_write_input_tokens: 0,
                other_input_tokens: 1_000_000,
                output_tokens: 0,
              },
            },
          },
        }), config({
          modules: { git: false },
          pricingOverrides: { "gpt-5": { inputPerMillion: 3, cachedInputPerMillion: 0, outputPerMillion: 0 } },
        }), now);
        assert.equal(estimated.cost.sessionUsd, 3);
        assert.equal(estimated.cost.estimated, true);
        assert.equal(estimated.cost.todayEstimated, true);
        assert.equal(estimated.context.usedPct, null);
      } finally {
        tracker.dispose();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("drops idle threads after two hours and caps the live set at 128", () => {
      const dir = mkdtempSync(join(tmpdir(), "cometix-threads-"));
      const ledger = new CostLedger(join(dir, "ledger.json"));
      const tracker = new SessionTracker({ ledger, git: new GitCollector() });
      const quiet = config({ modules: { git: false, cost: false, todayCost: false } });
      try {
        const first = tracker.buildRenderContext(state(), quiet, now);
        assert.equal(first.timing.sessionElapsedSec, 0);
        const later = tracker.buildRenderContext(state(), quiet, now + 5_000);
        assert.equal(later.timing.sessionElapsedSec, 5);
        const restarted = tracker.buildRenderContext(state(), quiet, now + 5_000 + 2 * 60 * 60 * 1000);
        assert.equal(restarted.timing.sessionElapsedSec, 0);

        for (let i = 0; i < 129; i += 1) {
          tracker.buildRenderContext(state({
            thread: {
              id: `id-${i}`,
              name: null,
              agent: { state: "ready" },
              model: { display_name: "GPT-5", provider: "openai" },
              workspace: { cwd: "D:/repos/cometix" },
              usage: { context: {} },
            },
          }), quiet, now);
        }
        const evicted = tracker.buildRenderContext(state({
          thread: {
            id: "id-0",
            name: null,
            agent: { state: "ready" },
            model: { display_name: "GPT-5", provider: "openai" },
            workspace: { cwd: "D:/repos/cometix" },
            usage: { context: {} },
          },
        }), quiet, now + 1_000);
        assert.equal(evicted.timing.sessionElapsedSec, 0);
      } finally {
        tracker.dispose();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe("git", () => {
    const shimDir = mkdtempSync(join(tmpdir(), "cometix-git-shim-"));
    const csc = "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe";
    let previousPath: string | undefined;

    before(() => {
      assert.equal(existsSync(csc), true);
      const source = join(shimDir, "GitShim.cs");
      writeFileSync(source, `
using System;
using System.IO;
using System.Text;
using System.Threading;
class GitShim {
  static int Main(string[] args) {
    string log = Environment.GetEnvironmentVariable("GIT_SHIM_LOG");
    if (!string.IsNullOrEmpty(log)) {
      var sb = new StringBuilder();
      sb.Append("ARGS");
      foreach (var arg in args) sb.Append('\\t').Append(arg);
      sb.Append('\\n');
      foreach (System.Collections.DictionaryEntry entry in Environment.GetEnvironmentVariables()) {
        string key = (string)entry.Key;
        if (key.StartsWith("GIT_", StringComparison.OrdinalIgnoreCase) || key == "LC_ALL" || key == "LANGUAGE") {
          sb.Append("ENV\\t").Append(key).Append('=').Append(entry.Value).Append('\\n');
        }
      }
      using (var mutex = new Mutex(false, "CometixGitShimLog")) {
        mutex.WaitOne();
        try { File.AppendAllText(log, sb.ToString()); }
        finally { mutex.ReleaseMutex(); }
      }
    }
    string sleep = Environment.GetEnvironmentVariable("GIT_SHIM_SLEEP_MS");
    if (!string.IsNullOrEmpty(sleep)) Thread.Sleep(int.Parse(sleep));
    string joined = string.Join(" ", args);
    if (joined.Contains("status")) {
      Console.Write(File.ReadAllText(Environment.GetEnvironmentVariable("GIT_SHIM_STATUS")));
      return 0;
    }
    if (joined.Contains("rev-parse")) {
      Console.WriteLine(Environment.GetEnvironmentVariable("GIT_SHIM_GIT_DIR") ?? "C:/repo/.git");
      Console.WriteLine(Environment.GetEnvironmentVariable("GIT_SHIM_COMMON") ?? "C:/repo/.git");
      return 0;
    }
    if (joined.Contains("diff")) {
      if (Environment.GetEnvironmentVariable("GIT_SHIM_DIFF_FAIL") == "1") return 1;
      Console.WriteLine(Environment.GetEnvironmentVariable("GIT_SHIM_SHORTSTAT") ?? " 1 file changed, 4 insertions(+), 1 deletion(-)");
      return 0;
    }
    return 0;
  }
}
`);
      execFileSync(csc, ["/nologo", `/out:${join(shimDir, "git.exe")}`, source], { windowsHide: true });
      previousPath = process.env.PATH;
      process.env.PATH = `${shimDir}${delimiter}${previousPath ?? ""}`;
    });

    after(async () => {
      if (previousPath === undefined) delete process.env.PATH;
      else process.env.PATH = previousPath;
      await delay(300);
      rmSync(shimDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    });

    function porcelain(branch: string): string {
      return [
        `# branch.head ${branch}`,
        "# branch.oid abcdef1234567890abcdef1234567890abcd",
        "# branch.ab +2 -1",
        "1 .M N... 100644 100644 100644 abc def file.txt",
        "",
      ].join("\0");
    }

    function arm(logPath: string, statusPath: string, status: string): void {
      writeFileSync(statusPath, status);
      process.env.GIT_SHIM_LOG = logPath;
      process.env.GIT_SHIM_STATUS = statusPath;
      process.env.GIT_SHIM_SHORTSTAT = " 1 file changed, 4 insertions(+), 1 deletion(-)";
      process.env.GIT_SHIM_GIT_DIR = "C:/repo/.git";
      process.env.GIT_SHIM_COMMON = "C:/repo/.git";
      delete process.env.GIT_SHIM_DIFF_FAIL;
      delete process.env.GIT_SHIM_SLEEP_MS;
    }

    function statusCalls(logPath: string): number {
      if (!existsSync(logPath)) return 0;
      return readFileSync(logPath, "utf8").split("\n").filter((row) => row.includes("\tstatus")).length;
    }

    async function waitFor(pred: () => boolean, ms = 4000): Promise<void> {
      const start = Date.now();
      while (Date.now() - start < ms) {
        if (pred()) return;
        await delay(20);
      }
      throw new Error("timed out waiting for git collector");
    }

    it("parses porcelain v2 without treating untracked or staged-only files as dirty worktree edits", () => {
      const parsed = parseGitPorcelainV2([
        "# branch.head (detached)",
        "# branch.oid abcdef1234567890",
        "# branch.ab +3 -4",
        "? untracked.txt",
        "1 M. N... 100644 100644 100644 abc def staged.txt",
        "u UU N... 100644 100644 100644 abc def conflict.txt",
      ].join("\n"));
      assert.equal(parsed.detached, true);
      assert.equal(parsed.branch, "abcdef1");
      assert.equal(parsed.ahead, 3);
      assert.equal(parsed.behind, 4);
      assert.equal(parsed.untracked, true);
      assert.equal(parsed.staged, true);
      assert.equal(parsed.dirty, true);
      const untrackedOnly = parseGitPorcelainV2("# branch.head main\n? only.txt\n");
      assert.equal(untrackedOnly.dirty, false);
      assert.equal(untrackedOnly.untracked, true);
      assert.equal(untrackedOnly.staged, false);
      assert.deepEqual(parseGitShortStat(" 2 files changed, 10 insertions(+)\n"), { added: 10, deleted: 0 });
      assert.deepEqual(parseGitShortStat(" 1 file changed, 1 insertion(+), 2 deletions(-)\n"), { added: 1, deleted: 2 });
    });

    it("strips repository env and isolates the worktree flag", async () => {
      const dir = mkdtempSync(join(tmpdir(), "cometix-git-env-"));
      const cwd = join(dir, "repo");
      mkdirSync(cwd);
      const logPath = join(dir, "git.log");
      arm(logPath, join(dir, "status"), porcelain("main"));
      process.env.GIT_SHIM_GIT_DIR = "C:/repo/.git/worktrees/main";
      process.env.GIT_SHIM_COMMON = "C:/repo/.git";
      process.env.GIT_DIR = "SENTINEL_GIT_DIR";
      process.env.GIT_WORK_TREE = "SENTINEL_WORK_TREE";
      process.env.GIT_COMMON_DIR = "SENTINEL_COMMON";
      process.env.GIT_INDEX_FILE = "SENTINEL_INDEX";
      process.env.GIT_OBJECT_DIRECTORY = "SENTINEL_OBJECTS";
      process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES = "SENTINEL_ALTERNATE";
      process.env.GIT_SUPER_PREFIX = "SENTINEL_SUPER";
      const git = new GitCollector({ ttlMs: 50, timeoutMs: 3000 });
      try {
        await waitFor(() => git.get(cwd)?.isRepo === true);
        const snap = git.get(cwd);
        assert.equal(snap?.worktree, true);
        assert.equal(snap?.repoName, "repo");
        assert.equal(snap?.added, 4);
        assert.equal(snap?.deleted, 1);
        const log = readFileSync(logPath, "utf8");
        assert.match(log, /--no-optional-locks/);
        assert.match(log, /LC_ALL=C/);
        assert.match(log, /LANGUAGE=C/);
        assert.equal(log.includes("SENTINEL_"), false);
      } finally {
        git.dispose();
        for (const key of [
          "GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE",
          "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_SUPER_PREFIX",
        ]) delete process.env[key];
        await delay(100);
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      }
    });

    it("keeps diff counts on the same branch and clears them when the branch changed", async () => {
      const dir = mkdtempSync(join(tmpdir(), "cometix-git-diff-"));
      const cwd = join(dir, "repo");
      mkdirSync(cwd);
      const logPath = join(dir, "git.log");
      const statusPath = join(dir, "status");
      arm(logPath, statusPath, porcelain("main"));
      const git = new GitCollector({ ttlMs: 40, timeoutMs: 3000 });
      try {
        await waitFor(() => git.get(cwd)?.added === 4 && git.get(cwd)?.branch === "main");
        const calls = statusCalls(logPath);
        process.env.GIT_SHIM_DIFF_FAIL = "1";
        await waitFor(() => {
          git.get(cwd);
          return statusCalls(logPath) > calls && git.get(cwd)?.added === 4 && git.get(cwd)?.deleted === 1;
        });
        writeFileSync(statusPath, porcelain("feature"));
        const switched = statusCalls(logPath);
        await waitFor(() => {
          const snap = git.get(cwd);
          return statusCalls(logPath) > switched && snap?.branch === "feature" && snap.added === 0 && snap.deleted === 0;
        });
      } finally {
        delete process.env.GIT_SHIM_DIFF_FAIL;
        git.dispose();
        await delay(100);
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      }
    });

    it("runs at most three refreshes at once", async () => {
      const dir = mkdtempSync(join(tmpdir(), "cometix-git-cap-"));
      const logPath = join(dir, "git.log");
      arm(logPath, join(dir, "status"), porcelain("main"));
      process.env.GIT_SHIM_SLEEP_MS = "1500";
      const collectors: GitCollector[] = [];
      try {
        for (let i = 0; i < 4; i += 1) {
          const cwd = join(dir, `repo-${i}`);
          mkdirSync(cwd);
          const git = new GitCollector({ ttlMs: 50, timeoutMs: 5000 });
          collectors.push(git);
          git.get(cwd);
        }
        await delay(250);
        assert.equal(statusCalls(logPath), 3);
      } finally {
        for (const git of collectors) git.dispose();
        delete process.env.GIT_SHIM_SLEEP_MS;
        await delay(800);
        rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
      }
    });
  });
});
