import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { describe, test } from "node:test";
import { getConfigPath, normalizeConfig } from "../src/config/schema.js";
import { ConfigLoader, DEFAULT_CONFIG } from "../src/config/schema.js";
import { LocalModelsRegistry } from "../src/config/models-cache.js";
import { GitCollector, parseGitPorcelainV2, parseGitShortStat } from "../src/collectors/git.js";
import { CostLedger, getLedgerPath, localDateKey } from "../src/collectors/ledger.js";
import { computeElapsedPct, computePaceDeltaPct, SessionTracker } from "../src/collectors/session-tracker.js";
import type { StatuslineState, UserConfig } from "../src/protocol/types.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const CSC = "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "cometix-v2-"));
}

function restoreEnv(snapshot: NodeJS.ProcessEnv): void {
  for (const key of ["CODEX_HOME", "CODEX_COMETIX_LEDGER", "CODEX_COMETIX_CONFIG", "PATH", "Path", "GIT_SHIM_LOG"]) {
    const value = snapshot[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function trackerConfig(git = false): UserConfig {
  return { ...DEFAULT_CONFIG, modules: { ...DEFAULT_CONFIG.modules, git } };
}

function threadState(id: string, cwd = "C:/work"): StatuslineState {
  return {
    thread: {
      id,
      name: null,
      agent: { state: "ready" },
      model: { display_name: "M", provider: "openai" },
      workspace: { cwd },
      usage: { context: {} },
    },
  };
}

describe("collectors", { concurrency: false }, () => {
  test("CODEX_HOME and the explicit ledger override resolve the same way", () => {
    const previous = { ...process.env };
    const home = tempDir();
    try {
      process.env.CODEX_HOME = home;
      delete process.env.CODEX_COMETIX_LEDGER;
      delete process.env.CODEX_COMETIX_CONFIG;
      assert.equal(getLedgerPath(), join(home, "cometix-ledger.json"));
      assert.equal(getConfigPath(), join(home, "cometix-statusline.json"));
      process.env.CODEX_COMETIX_LEDGER = join(home, "custom-ledger.json");
      assert.equal(getLedgerPath(), join(home, "custom-ledger.json"));
    } finally {
      restoreEnv(previous);
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("native cost replaces a higher estimate, including a native zero", () => {
    const dir = tempDir();
    const ledger = new CostLedger(join(dir, "ledger.json"));
    const now = new Date(2026, 5, 15, 12, 0, 0).getTime();
    try {
      assert.equal(ledger.record("t", 9.5, "estimated", now), 9.5);
      assert.equal(ledger.record("t", 1.25, "native", now), 1.25);
      assert.equal(ledger.getTodayTotal(now), 1.25);

      const zeroed = new CostLedger(join(dir, "zero.json"));
      zeroed.record("t", 4, "estimated", now);
      assert.equal(zeroed.record("t", 0, "native", now), 0);
      assert.equal(zeroed.record("", 99, "native", now), 0);
      assert.equal(zeroed.record("t", -3, "native", now), 0);
      zeroed.flushSync();
    } finally {
      ledger.flushSync();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a v1 numeric ledger still counts, and days older than 30 fold into baselines", () => {
    const dir = tempDir();
    const now = new Date(2026, 5, 15, 12, 0, 0).getTime();
    const today = localDateKey(now);
    const legacyPath = join(dir, "v1.json");
    writeFileSync(legacyPath, JSON.stringify({ [today]: { "old-thread": 4.25 } }));
    const legacy = new CostLedger(legacyPath);
    try {
      assert.equal(legacy.getTodayTotal(now), 4.25);

      const path = join(dir, "v2.json");
      const ledger = new CostLedger(path);
      const ancient = now - 45 * DAY_MS;
      const recent = now - 10 * DAY_MS;
      ledger.record("thr", 2, "native", ancient);
      ledger.record("thr", 3, "native", recent);
      ledger.record("thr", 5, "native", now);
      ledger.getTodayTotal(now);
      ledger.flushSync();
      const saved = JSON.parse(readFileSync(path, "utf8")) as {
        version: number;
        days: Record<string, Record<string, { native?: number }>>;
        baselines: Record<string, { amounts: { native?: number } }>;
      };
      assert.equal(saved.version, 2);
      assert.equal(localDateKey(ancient) in saved.days, false);
      assert.equal(saved.baselines.thr?.amounts.native, 2);
      assert.equal(saved.days[localDateKey(recent)]?.thr?.native, 3);
      assert.equal(saved.days[today]?.thr?.native, 5);
      assert.equal(ledger.getTodayTotal(now), 2);
    } finally {
      legacy.flushSync();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a new tab with no session cost still exposes today's ledger total and no throughput series", () => {
    const dir = tempDir();
    const now = new Date(2026, 5, 15, 12, 0, 0).getTime();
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
      ledger.record("other", 2.5, "native", now);
      const ctx = tracker.buildRenderContext(threadState("brand-new"), trackerConfig(false), now);
      assert.equal(ctx.cost.sessionUsd, null);
      assert.equal(ctx.cost.estimated, false);
      assert.equal(ctx.cost.todayUsd, 2.5);
      assert.equal(Object.hasOwn(ctx.timing, "outputTps"), false);
      assert.equal(Object.hasOwn(ctx, "series"), false);
      assert.equal(JSON.stringify(ctx).includes("sparkline"), false);
      assert.equal(JSON.stringify(ctx).includes("t/s"), false);
    } finally {
      tracker.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("quota windows report elapsed percent and signed pace, preferring the codex limit", () => {
    const nowMs = 1_700_000_000_000;
    const nowSec = nowMs / 1000;
    assert.equal(computeElapsedPct(300, nowSec + 9_000, nowMs), 50);
    assert.equal(computePaceDeltaPct(70, 300, nowSec + 9_000, nowMs), 20);
    assert.equal(computeElapsedPct(null, nowSec, nowMs), null);
    assert.equal(computePaceDeltaPct(10, 0, nowSec, nowMs), null);

    const dir = tempDir();
    const tracker = new SessionTracker({
      ledger: new CostLedger(join(dir, "ledger.json")),
      git: new GitCollector(),
      modelsRegistry: new LocalModelsRegistry({
        modelsCachePath: join(dir, "missing-models.json"),
        externalPricesPath: join(dir, "missing-prices.json"),
      }),
    });
    try {
      const state: StatuslineState = {
        account: {
          rate_limits: [
            {
              limit_id: "other",
              limit_name: null,
              primary_limit: { used_percent: 99, window_minutes: 60, resets_at: nowSec + 100 },
              secondary_limit: null,
            },
            {
              limit_id: "codex",
              limit_name: null,
              primary_limit: { used_percent: 10, window_minutes: 10080, resets_at: nowSec + 10080 * 60 },
              secondary_limit: { used_percent: 70, window_minutes: 300, resets_at: nowSec + 9_000 },
            },
          ],
        },
        thread: threadState("q").thread,
      };
      const ctx = tracker.buildRenderContext(state, trackerConfig(false), nowMs);
      assert.deepEqual(ctx.quotas.map((quota) => quota.label), ["5h", "7d"]);
      assert.equal(ctx.quotas[0]?.usedPct, 70);
      assert.equal(ctx.quotas[0]?.elapsedPct, 50);
      assert.equal(ctx.quotas[0]?.paceDeltaPct, 20);
      assert.match(ctx.quotas[0]?.resetText ?? "", /^\d{2}:\d{2}$/);
      assert.equal(ctx.quotas[1]?.usedPct, 10);
      assert.equal(ctx.quotas[1]?.paceDeltaPct !== null, true);
    } finally {
      tracker.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("idle threads and the 128-thread cap are evicted", () => {
    const dir = tempDir();
    const tracker = new SessionTracker({
      ledger: new CostLedger(join(dir, "ledger.json")),
      git: new GitCollector(),
      modelsRegistry: new LocalModelsRegistry({
        modelsCachePath: join(dir, "missing-models.json"),
        externalPricesPath: join(dir, "missing-prices.json"),
      }),
    });
    const config = trackerConfig(false);
    try {
      const t0 = 1_700_000_000_000;
      tracker.buildRenderContext(threadState("A"), config, t0);
      for (let i = 0; i < 128; i += 1) {
        tracker.buildRenderContext(threadState(`n${i}`), config, t0);
      }
      const capped = tracker.buildRenderContext(threadState("A"), config, t0 + 60_000);
      assert.ok(capped.timing.sessionElapsedSec < 1);

      const idle = new SessionTracker({
        ledger: new CostLedger(join(dir, "idle.json")),
        git: new GitCollector(),
        modelsRegistry: new LocalModelsRegistry({
          modelsCachePath: join(dir, "missing-models.json"),
          externalPricesPath: join(dir, "missing-prices.json"),
        }),
      });
      idle.buildRenderContext(threadState("A"), config, t0);
      idle.buildRenderContext(threadState("B"), config, t0 + 2 * 60 * 60 * 1000);
      const revived = idle.buildRenderContext(threadState("A"), config, t0 + 2 * 60 * 60 * 1000 + 5_000);
      assert.ok(revived.timing.sessionElapsedSec < 1);
      idle.dispose();
    } finally {
      tracker.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("porcelain v2 and shortstat parse branch, divergence, and line counts", () => {
    const status = parseGitPorcelainV2([
      "# branch.oid abcdef1234567890",
      "# branch.head main",
      "# branch.ab +2 -1",
      "1 M. N... 100 100 1 file.txt",
      "? untracked.txt",
    ].join("\n"));
    assert.equal(status.branch, "main");
    assert.equal(status.detached, false);
    assert.equal(status.ahead, 2);
    assert.equal(status.behind, 1);
    assert.equal(status.staged, true);
    assert.equal(status.untracked, true);

    const worktree = parseGitPorcelainV2("# branch.head main\n1 .M N... 100 100 1 file.txt\n");
    assert.equal(worktree.dirty, true);
    assert.equal(worktree.staged, false);

    const detached = parseGitPorcelainV2("# branch.head (detached)\n# branch.oid abcdef1234567890\n");
    assert.equal(detached.detached, true);
    assert.equal(detached.branch, "abcdef1");

    assert.deepEqual(
      parseGitShortStat(" 3 files changed, 10 insertions(+), 2 deletions(-)\n"),
      { added: 10, deleted: 2 },
    );
    assert.deepEqual(parseGitShortStat(" 1 file changed, 1 insertion(+)\n"), { added: 1, deleted: 0 });
  });

  test("resolved paths share one git snapshot and at most three refreshes run at once", async () => {
    const dir = tempDir();
    const collector = new GitCollector({ ttlMs: 30_000, timeoutMs: 2_000 });
    try {
      const nested = join(dir, "nested", "..");
      collector.get(dir);
      collector.get(nested);
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 800));
      const left = collector.get(dir);
      const right = collector.get(resolve(nested));
      assert.ok(left);
      assert.equal(left.isRepo, false);
      assert.equal(left.updatedAt, right?.updatedAt);
    } finally {
      collector.dispose();
    }

    const bin = join(tempDir(), "shim");
    mkdirSync(bin, { recursive: true });
    let shimReady = false;
    if (process.platform === "win32" && existsSync(CSC)) {
      const source = join(bin, "shim.cs");
      const exe = join(bin, "git.exe");
      writeFileSync(source, `
using System;
using System.IO;
using System.Threading;
class Program {
  static int Main() {
    string log = Environment.GetEnvironmentVariable("GIT_SHIM_LOG");
    if (!string.IsNullOrEmpty(log)) {
      using (var mutex = new Mutex(false, "CometixGitShimLog")) {
        mutex.WaitOne();
        File.AppendAllText(log, "start\\n");
        mutex.ReleaseMutex();
      }
    }
    Thread.Sleep(700);
    return 1;
  }
}
`);
      execFileSync(CSC, ["/nologo", "/t:exe", `/out:${exe}`, source], { windowsHide: true });
      shimReady = true;
    } else if (process.platform !== "win32") {
      const sh = join(bin, "git");
      writeFileSync(sh, "#!/bin/sh\necho start >> \"$GIT_SHIM_LOG\"\nsleep 0.7\nexit 1\n");
      chmodSync(sh, 0o755);
      shimReady = true;
    }
    if (!shimReady) {
      rmSync(dir, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
      return;
    }
    const previous = { ...process.env };
    const log = join(bin, "git.log");
    const roots = Array.from({ length: 5 }, (_, index) => {
      const path = join(bin, `repo-${index}`);
      mkdirSync(path);
      return path;
    });
    process.env.GIT_SHIM_LOG = log;
    process.env.PATH = `${bin}${delimiter}${process.env.PATH ?? ""}`;
    if (process.platform === "win32") process.env.Path = process.env.PATH;
    const limited = new GitCollector({ ttlMs: 60_000, timeoutMs: 5_000 });
    const count = () => existsSync(log) ? readFileSync(log, "utf8").split(/\r?\n/).filter((line) => line === "start").length : 0;
    try {
      for (const root of roots) limited.get(root);
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 350));
      assert.equal(count(), 3);
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 800));
      assert.equal(count(), 3);
      const mid = roots.map((root) => limited.get(root));
      assert.equal(mid.filter((snapshot) => snapshot !== null).length, 3);
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 400));
      assert.equal(count(), 5);
    } finally {
      limited.dispose();
      restoreEnv(previous);
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 350));
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      rmSync(bin, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });

  test("config reloads after a bad read and drops an invalid egg link", () => {
    const dir = tempDir();
    const file = join(dir, "cometix-statusline.json");
    try {
      writeFileSync(file, "{");
      const loader = new ConfigLoader(file);
      assert.equal(loader.get().palette, "terminal");
      writeFileSync(file, JSON.stringify({
        palette: "tokyo-night",
        eggLink: { label: "摸鱼", href: "https://example.com/fish" },
      }));
      assert.equal(loader.get().palette, "tokyo-night");
      assert.equal(loader.get().eggLink?.href, "https://example.com/fish");
      writeFileSync(file, "{");
      assert.equal(loader.get().palette, "tokyo-night");
      writeFileSync(file, JSON.stringify({ palette: "nord" }));
      assert.equal(loader.get().palette, "nord");
      assert.equal(loader.get().eggLink, null);

      assert.equal(normalizeConfig({ eggLink: { label: "摸鱼", href: "file:///C:/evil.exe" } }).eggLink, null);
      assert.equal(normalizeConfig({ eggLink: { label: "摸鱼", href: "https://example.com/\u0000x" } }).eggLink, null);
      assert.equal(normalizeConfig({ eggLink: { label: "摸鱼摸鱼摸鱼", href: "https://example.com/x" } }).eggLink, null);
      assert.deepEqual(
        normalizeConfig({ eggLink: { label: " 摸鱼 ", href: "https://example.com/ok" } }).eggLink,
        { label: "摸鱼", href: "https://example.com/ok" },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
