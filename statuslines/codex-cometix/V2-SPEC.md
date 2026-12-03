# codex-cometix v2 Specification

> Single Source of Truth for the v2 refactor of `statuslines/codex-cometix`.
> Grounded in:
> - `Haleclipse/CCometixLine` (`master @ 1749ff85`) terminal architecture (`Category / Role / Severity → Palette → Skin`)
> - `ncdeng/agy-zh-pack` (`main @ 310f73c5`) two-line readability & light-mode palettes
> - `openai/codex` (`rust-v0.173.0 @ fcff6f6`) `UiTree` layout engine (`RowProps.justify`) & `rmcp-client` MCP `2026-07-28` / `2025-06-18` contract

---

## 1. Non-Goals (Permanently Removed)

1. **No DS Fat Fish ASCII animation**: delete `whale.ts`, `statusline-whale` entrypoint, whale palettes, animation frames, and `--whale` CLI paths. (Replaced by an optional 2–5 CJK char `eggLink` hyperlink slot.)
2. **No hardcoded model pricing table**: delete `BUILTIN_PRICING` (`pricing.ts`). Cost comes from Codex native `usage.cost.total_cost_usd`, with optional user-supplied `$CODEX_HOME/cometix-prices.json` or `config.pricingOverrides` fallback.
3. **No stacked redundant graphs**: never render ring + bar + sparkline together on the same context metric. Context uses a single mutually exclusive form (`bar` | `gauge` | `text`).
4. **No subagent rows, SVG assumptions, or fake `t/s` estimates**: Codex `StatuslineState` exposes only the active `thread` with cumulative `output_tokens` jumping discontinuously per completed API call (verified across `StatuslineState`, `rollout-*.jsonl`, and `logs_2.sqlite` — Codex does not record `first_token` / `viewableAt` timestamps anywhere locally). Rather than displaying an algorithmic/EWMA or TTFT-polluted fake speed, `t/s` is removed until Codex natively exposes generation timing.

---

## 2. Codex `0.173.0` UiTree & Protocol Hard Contracts

### 2.1 UiTree Constraints
- Limits: JSON ≤ 64 KiB, non-null nodes ≤ 256, depth ≤ 16 (root at 0), UTF-8 leaf text ≤ 16 KiB.
- Single MCP statusline entrypoint: server `codex-cometix`, tool `statusline`, title `"Cometix · Statusline"`, URI `ui://codex-cometix/statusline`.
- `RowProps`: `{ gap: number; background?: Color | null; wrap?: "nowrap" | "wrap"; justify?: "start" | "center" | "end" | "between" }`.
- **Two-Line Independent Flush-Right Pattern (verified against `rust-v0.173.0`)**:
  - Only the **root `row`** receives full footer width `W`; nested `row`s receive at most their preferred content width (`vstack([row(between), row(between)])` does **not** flush-right!).
  - Use one root `row({ gap: 1, wrap: "wrap", justify: "between" })` containing `[line1Left, line1Right, LINE_BREAK, line2Left, line2Right]` (omitting missing right groups).
  - `LINE_BREAK` is a zero-height forced group divider:
    ```json
    {
      "type": "row",
      "props": { "gap": 65536, "justify": "start" },
      "children": [
        { "type": "text", "children": [] },
        { "type": "text", "children": [] }
      ]
    }
    ```
  - This guarantees Line 1 and Line 2 independently distribute spare width across their own left/right groups even when right-hand widths differ.
- **Dual-Line Pace Bar (`▀`)**:
  - Render contiguous identical `(used, elapsed)` cells as run-length merged chunks:
    `{ type: "row", props: { gap: 0, background: bottomColor }, children: [{ type: "text", props: { color: topColor }, children: ["▀▀▀"] }] }`.
  - Any bar width (6–12 cells) produces at most **3 runs ≈ 8–9 nodes**.
- **`LinkHref` Validation (strict)**:
  - UTF-8 length ≤ 8192 bytes, contains zero control characters (`[\u0000-\u001F\u007F-\u009F]`), parses with `new URL(href)`, `protocol` is `http:` or `https:`, and `hostname` is non-empty.
  - Invalid `eggLink.href` MUST be ignored silently (never emit an invalid `link`, which would fail the entire UiTree decode in Codex).

### 2.2 MCP `2026-07-28` + Legacy `2025-06-18` Dual-Compatibility
- **Per-request protocol detection**: inspect `params._meta?.["io.modelcontextprotocol/protocolVersion"]` (never rely solely on `_meta` presence, since legacy `resources/read` also carries `_meta["com.openai/codex-statusline-state"]`).
- **Modern (`2026-07-28`) lifecycle**:
  - `server/discover`:
    - If client requests an unsupported version, return JSON-RPC error `-32022` with `data: { requested, supported: ["2026-07-28", "2025-06-18"] }`.
    - Otherwise return:
      ```json
      {
        "resultType": "complete",
        "supportedVersions": ["2026-07-28", "2025-06-18"],
        "capabilities": { "tools": {}, "resources": {} },
        "_meta": { "io.modelcontextprotocol/serverInfo": { "name": "codex-cometix", "version": "2.0.0" } },
        "ttlMs": 0,
        "cacheScope": "private"
      }
      ```
  - `tools/list`, `resources/list`, `resources/templates/list`, `resources/read`: wrap with `resultType: "complete"`, `ttlMs: 0`, `cacheScope: "private"`, and `_meta["io.modelcontextprotocol/serverInfo"]`.
  - `tools/call`: wrap with `resultType: "complete"` and `_meta["io.modelcontextprotocol/serverInfo"]` (no `ttlMs`/`cacheScope`).
  - Unknown resource URI in modern mode: error code `-32602`.
  - `notifications/cancelled`: accepted as notification (no response).
- **Legacy (`2025-06-18`) lifecycle**:
  - `initialize` → `{ protocolVersion: "2025-06-18", capabilities: { tools: {}, resources: {} }, serverInfo: { name, version } }`.
  - `notifications/initialized` → notification (no response).
  - `ping` → `{}`.
  - `tools/list`, `tools/call`, `resources/list`, `resources/templates/list`, `resources/read` → standard 2025-06-18 payloads (no `resultType`/`ttlMs`/`cacheScope`).
  - Unknown resource URI in legacy mode: error code `-32002`.
- **Installer (`cli/installer.ts`)**:
  - Register `command` + `args` under `[mcp_servers.codex-cometix]` and set `[tui] status_line_provider = { server = "codex-cometix", tool = "statusline" }` + `[features] tui_extensions_statusline = true`.
  - Do **not** force `CODEX_MCP_PROTOCOL_VERSION` in `env` by default (Codex `0.173.0` enables `mcp_connection_sharing` by default and auto-probes `server/discover`, falling back seamlessly).

---

## 3. Shared-Process & Collector Requirements (`#62552` Audit Fixes)

1. **Consistent `CODEX_HOME` resolution**: `schema.ts`, `ledger.ts`, `models-cache.ts`, and `installer.ts` all resolve via `process.env.CODEX_HOME || join(homedir(), ".codex")` (preserving explicit env overrides `CODEX_COMETIX_CONFIG`, `CODEX_COMETIX_LEDGER`, `CODEX_COMETIX_PRICES`).
2. **Decoupled `cost` vs `todayCost`**:
   - A new tab with `sessionUsd === null` MUST still read and display `todayUsd` from the ledger when `modules.todayCost` is enabled and `todayUsd > 0`.
   - `modules.cost = false` MUST NOT suppress `modules.todayCost = true`.
3. **Native vs Estimated Ledger Isolation**:
   - Store per-thread daily checkpoints with source awareness (`native` vs `estimated`) so a native `total_cost_usd` always supersedes an earlier higher estimate for the same thread instead of getting stuck at a bogus high watermark.
   - Maintain per-day historical baseline compaction so ledger size stays bounded without losing cross-day deltas for active threads.
4. **Bounded Memory & Concurrency**:
   - `SessionTracker.threads`: evict entries idle > 2 hours or LRU cap (e.g., 128 threads).
   - `GitCollector.entries`: normalize cache key with `path.resolve(cwd)`, evict idle entries (cap 64), and limit global concurrent `git` refreshes (max 3 in-flight) so shared MCP connections cannot stall the 1s poll budget.
5. **Atomic Config Reload**:
   - `ConfigLoader` MUST commit `fileVersion` ONLY after `readFileSync` + `JSON.parse` succeed (matching `models-cache.ts`), preventing a transient read error from sticking all tabs on `DEFAULT_CONFIG`.
   - Deduplicate `models_cache.json` `statSync` to at most once per render frame.
6. **Honest Turn / Session Timer (No Fake `t/s`)**:
   - Track exact turn elapsed seconds (while `working`/`thinking`) and session elapsed seconds per `thread.id`. Do not fabricate `outputTps` from discontinuous 1s polls.

---

## 4. Visual Architecture & Metrics (Aligned to `CCometixLine`)

### 4.1 Three-Layer Rendering Pipeline
`RenderContext → Metric Pieces (Category, Severity, Piece[]) → Painter(Palette, Skin, GlyphTier) → UiTree`

- **Categories**: `identity`, `workspace`, `vcs`, `context`, `quota`, `cost`, `cache`, `timing`, `system`, `custom`.
- **Roles**: `Icon`, `Text`, `Strong`, `Muted`, `Sep`, `Fill(Severity)`, `Empty`, `Good`, `Bad`, `Pace(used, elapsed)`.
- **Severity thresholds (CCometixLine)**: `< 50%` Normal, `≥ 50%` Warn, `≥ 80%` Crit.
- **Palettes**:
  - `terminal` (default CCometixLine ANSI/semantic), `catppuccin-mocha`, `catppuccin-latte`, `tokyo-night`, `rose-pine`, `gruvbox-dark`, `gruvbox-light`, `nord`, `cometix-dark`, `cometix-light`.
  - Exact hex/ANSI tables from `CCometixLine @ 1749ff85` and `agy-zh-pack @ 310f73c5` (light editions).
- **Skins**:
  - `plain` (default): `│` separator (`|` in ASCII), no pill/box backgrounds, clean foreground coloring.
  - `pill`: `\uE0B6` / `\uE0B4` caps (auto-degrades to `bracket` `[...]` when `glyphs === "ascii"`), segment bg + contrast-safe fg, `inset` track `mix(segBg, segFg, 0.22)` for solid bars.
  - `powerline`: adjacent colored segments with flat or `\uE0B0`/`\uE0B2` edges (auto-degrades to `bracket` in ASCII), `inset` track.
  - `bracket`: `[item] [item]` fallback.

### 4.2 Metrics & Default Layouts

#### Default 2-Line Preset (`preset: "default"`)
- **Line 1 Left**:
  - `model`: `display_name` + `· effort` (+ fast tier if non-default)
  - `run-state`: compact glyph/label (`● ready`, `✧ working/thinking`, `◌ waiting`, `… starting`)
  - `permissions` (safety badge, auto-hidden when safe): shown ONLY when `approval.policy === "never"` or `permissions.type === "disabled"` or `permissions.file_system?.type === "unrestricted"` (e.g., `⚡AUTO` / `⚠UNSAFE` in `Warn`/`Crit`)
  - `dir`: basename of `workspace.cwd`
  - `git`: `{branch}` + dirty marker (`*` / `●`, omitted when clean) + worktree badge (`⑂`/`wt`, shown ONLY when `git.worktree === true`) + `↑ahead ↓behind` (non-zero only) + `+added/-deleted` (`Good`/`Bad`, non-zero only)
- **Line 1 Right (flush-right)**:
  - `cost` / `todayCost`: `[~]$session` + `· $today day` (each independently toggleable; if only `todayCost` exists, render `$today day`)
  - `timing`: turn duration when active or session duration when idle
  - `eggLink` (rightmost slot, optional): `{ type: "link", props: { href }, children: [text] }`, 2–5 CJK chars, colored `muted`/`accent` (never severity-colored), omitted (0 nodes) when unset or invalid URL
- **Line 2 Left**:
  - `context`: mutually exclusive form controlled by `config.contextWidget` (`"bar"` default 8-cell, `"gauge"` Nerd 8-slice `\u{f0a9e}..\u{f0aa5}` / Unicode `○◔◑◕●`, or `"text"`) + `{pct}%` + `· {usedTokens}`
  - `cache`: `{hitPct}% hit` (shown when `totalInputTokens > 0`)
- **Line 2 Right (flush-right)**:
  - `quotas` (`5h`, `7d`): `{label}` + dual-line `Pace ▀` bar (default 6 cells, run-length merged, `CCometixLine` 4-state fg/bg colors) + `{pct}%` + `{resetText}` + pace delta (`⇡N%` `Bad/crit` when `points > 0`, `⇣N%` `Good/ok` when `< 0`, `±0%` `Muted` when `== 0`; ASCII `+N%`/`-N%`/`0%`)

#### 1-Line Minimal Preset (`preset: "minimal"`)
- **Line 1 Left**: `model` + `dir` + `git` (compact `{branch}[*] [wt]`) + `context` (text/gauge `{pct}%`)
- **Line 1 Right (flush-right)**: primary quota (`5h` compact `%` + pace arrow) + `cost` + `eggLink` (if configured)

### 4.3 Graceful Degradation
If `inspectUiTree(tree)` exceeds limits (256 nodes / 16 depth / 16 KiB text / 64 KiB JSON):
1. Retry with `Compact` density (plain skin, shorter bars, drop secondary details).
2. Retry with `Minimal` single-line text summary (`Model · ctx N% · state`).
3. Final fallback: `"Codex"`.

---

## 5. Configuration Schema (`$CODEX_HOME/cometix-statusline.json`)

```ts
interface UserConfig {
  preset: "default" | "minimal";
  skin: "plain" | "pill" | "powerline" | "bracket";
  palette:
    | "terminal"
    | "catppuccin-mocha"
    | "catppuccin-latte"
    | "tokyo-night"
    | "rose-pine"
    | "gruvbox-dark"
    | "gruvbox-light"
    | "nord"
    | "cometix-dark"
    | "cometix-light";
  glyphs: "nerd" | "unicode" | "ascii";
  percentMode: "used" | "remaining";
  contextWidget: "bar" | "gauge" | "text";
  barWidth: number;       // default 8
  quotaBarWidth: number;  // default 6
  eggLink?: { label: string; href: string } | null;
  modules: {
    runState: boolean;
    permissions: boolean;
    dir: boolean;
    git: boolean;
    gitLines: boolean;
    cache: boolean;
    quotas: boolean;
    paceBar: boolean;
    cost: boolean;
    todayCost: boolean;
    timer: boolean;
  };
  pricingOverrides: Record<string, ModelPriceRate>;
}
```
