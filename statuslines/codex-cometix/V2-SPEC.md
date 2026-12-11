# codex-cometix Specification (Codex CLI v0.174.0+ / v0.175.0)

> Single Source of Truth for `statuslines/codex-cometix`.
> Grounded in:
> - `ncdeng/agy-zh-pack` (`main @ 43594d2d`) two-line visual rhythm, icons, 70%/90% severity thresholds, and 8 Dark/Light palettes
> - `Haleclipse/CCometixLine` (`master @ 1749ff85`) terminal architecture (`Metric → Piece(Role) → Painter(Palette + Skin) → UiTree`), Nerd Font v3 icons, and dual-line `Pace` quota bar
> - `openai/codex` (`rust-v0.175.0 @ e238de1b`) native `UiTree` (`col`, `row`, `box`, `spacer`, `icon`, `badge`, `list`, `list-item`, `code`, `TextProps.preserveWhitespace`, `TextProps.maxLines`) & **pure MCP `2026-07-28`** stdio protocol

---

## 1. Non-Goals & Hard Constraints

1. **Single unified entrypoint**: server `codex-cometix`, tool `statusline`, title `"Cometix · Statusline"`, URI `ui://codex-cometix/statusline`, single bundle `dist/index.mjs`. No dual entrypoints, no Fat Fish ASCII animation (`whale.ts`), no hardcoded model price table (`pricing.ts`), no fake `t/s` speed estimates, no subagent rows.
2. **Pure MCP `2026-07-28` only**: zero `2025-06-18` compatibility, zero `initialize`/`ping`/`-32002` legacy branches.
3. **Native Codex `0.174.0+` `UiTree` layout only**: root `col({ gap: 0 })` + child `row`s + `spacer` + `preserveWhitespace: true` + `badge`/`icon`. Zero `gap: 65536` newline hacks, zero `\u00A0` NBSP hacks.
4. **Reserved `eggLink` hyperlink slot**: 2–5 CJK chars (2–10 display columns) + strict absolute `http(s)://` URL at the trailing right edge of Line 1 via native `{ type: "spacer" }`. Omitted (0 nodes) when unset or invalid; demonstrated out-of-the-box in the single `preview` command.

---

## 2. Protocol & Installer Contract (Pure MCP `2026-07-28`)

### 2.1 `src/protocol/mcp-server.ts`
- Every JSON-RPC request (`id` present) MUST carry `params._meta`:
  - `io.modelcontextprotocol/protocolVersion` (string) AND `io.modelcontextprotocol/clientCapabilities` (plain object; `clientInfo` optional).
  - Missing `_meta` or missing/malformed required keys → `-32602` (`Invalid parameters`).
  - Unsupported version (anything other than `"2026-07-28"`, including `"2025-06-18"`) → `-32022` (`Unsupported protocol version`, `data: { requested, supported: ["2026-07-28"] }`).
- Supported methods:
  - `server/discover` → `{ resultType: "complete", supportedVersions: ["2026-07-28"], capabilities: { tools: {}, resources: {} }, _meta: { "io.modelcontextprotocol/serverInfo": { name: "codex-cometix", version } }, ttlMs: 0, cacheScope: "private" }`
  - `tools/list`, `resources/list`, `resources/templates/list`, `resources/read` → same modern envelope with `resultType: "complete"`, `ttlMs: 0`, `cacheScope: "private"`, `_meta["io.modelcontextprotocol/serverInfo"]`.
  - `tools/call` → `resultType: "complete"`, `_meta["io.modelcontextprotocol/serverInfo"]` (NO `ttlMs`/`cacheScope`).
  - Unknown resource URI → `-32602`.
  - Any unsupported method (including legacy `initialize`, `ping`) → `-32601`.
  - Notifications (no `id`, e.g., `notifications/cancelled`) → no response.

### 2.2 `src/cli/installer.ts`
Codex `rust-v0.175.0` requires BOTH feature flag AND stdio server opt-in env for `2026-07-28` even when connection sharing is disabled:
- `[features]`: `mcp_2026_07_28 = true` AND `tui_extensions_statusline = true`
- `[tui]`: `status_line_provider = { server = "codex-cometix", tool = "statusline" }`
- `[mcp_servers.codex-cometix]`: `command`, `args` (strip HTTP/OAuth-only keys: `url`, `bearer_token_env_var`, `http_headers`, `env_http_headers`, `oauth`, `oauth_resource`, `enabled`)
- `[mcp_servers.codex-cometix.env]`: `CODEX_MCP_PROTOCOL_VERSION = "2026-07-28"` (overwrite stale values while preserving unrelated env keys).

---

## 3. Collectors, Ledger & Pricing Reliability

1. **Ledger (`src/collectors/ledger.ts`)**:
   - Default file: `$CODEX_HOME/cometix-ledger-v2.json` (isolates from any running v1 process writing `cometix-ledger.json`, with one-way read-only import of legacy `cometix-ledger.json` when v2 file does not yet exist).
   - Owner-verified atomic lock (`mkdir` lock dir + unique owner token file; stale-lock recovery verifies owner/mtime atomically before reclaim so concurrent processes cannot delete another live writer's lock).
   - `CCometixLine`-style `banked` protection: detects same-day cumulative cost drops (`incoming + 1e-6 < previous`, e.g., `/clear` or session counter reset `0 → 4 → 0 → 1.5 = 5.5`) and banks prior spend with monotonic reset counters so concurrent stale disk merges never double-bank while cross-day baselines advance cleanly.
   - Tracks `todayEstimated` alongside `todayUsd`.
2. **Git (`src/collectors/git.ts`)**:
   - Strip inherited `GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`, `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_SUPER_PREFIX` from child env so linked worktrees never resolve another checkout.
   - Reset `added`/`deleted` to `0` on branch switch when diff fails; compute TTL from refresh completion time.
3. **Pricing & Background Auto-Sync (`src/config/models-cache.ts` + `src/collectors/price-sync.ts`)**:
   - Boundary-safe key matching (prefix match requires `-`, `.`, or end of string so `gpt-5` never matches `gpt-50`).
   - Strict 4-tier priority: `user pricingOverrides` > manual `cometix-prices.json` > auto-synced `cometix-prices-cache.json` > `models_cache.json` (longer lower-tier key never overrides higher-tier key).
   - Non-blocking background SWR price sync (`autoSyncPrices`, default `true`, 12h TTL via file `mtimeMs` shared across peer processes, 30m retry backoff on failure, `models.dev` primary + LiteLLM fallback, sanity bounds + atomic write so bad upstream data never clobbers a working local cache; manual CLI `node dist/index.mjs sync-prices`).
   - Supports optional independent cache-write price `cacheWritePerMillion` (aliases `cache_write_per_million`, `cw` from `agy-zh-pack`), defaulting to `inputPerMillion` when omitted.
4. **Session Tracker (`src/collectors/session-tracker.ts`)**:
   - Preserve unclamped upstream `used_percent` (`> 100` allowed) for display & pace math; compute `remainingPct = Math.max(0, 100 - usedPct)`.
   - Mark `expired = true` when `resetsAt * 1000 <= nowMs` (suppressing stale reset text and pace delta). Preserve `elapsedPct: null` without fabricating `0`.

---

## 4. Visual Architecture (Aligned to `agy-zh-pack` + `CCometixLine`)

### 4.1 Palettes, APCA Normalization & Severity
- **Default palette**: `"cometix"` (aligned to `agy-zh-pack` dark default).
- **17 Palettes**: 8 `agy-zh-pack` themes in Dark & Light (`cometix` / `cometix-light`, `catppuccin-mocha` / `catppuccin-latte`, `tokyo-night` / `tokyo-night-day`, `rose-pine` / `rose-pine-dawn`, `gruvbox-dark` / `gruvbox-light`, `nord` / `nord-light`, `dracula` / `dracula-light`, `mono-dark` / `mono-light`) + `terminal` (ANSI semantic). Legacy `"cometix-dark"` normalizes to `"cometix"`.
- **Dark-shader perceptual normalization (`palettes.ts` + `painter.ts`)**:
  - Dark hex palettes preserve each theme's original identity while meeting APCA `|Lc| >= 54` on emerald shader hotspots (`#193d2d`), `<= 92` on pure dark (`#0b0e14`), and `>= 55` for Powerline `onFill`.
  - `calibrateContrast()` keeps strict visual hierarchy (`primary > muted > dot > track/divider`) across transparent dark terminals, `pill`, and `powerline`.
  - `powerline` automatically separates adjacent blocks with `ΔE_OK < 0.068` via subtle tone stepping (falling back to thin `` / `` chevron on identical ANSI named colors in `terminal`).
- **Severity thresholds**: `< 70%` Normal (retains segment's own palette color), `70%–89%` Warn, `≥ 90%` Crit.
- **Pace delta**: omitted when `0`; `< 0` renders `↓N%` in `Good`; `> 0` renders `↑N%` in `Warn` (native font glyphs, zero missing tofu boxes).
- **Skins**: `plain` (default), `pill`, `powerline`, `bracket`. Filled skins (`pill`/`powerline`) degrade to `bracket` whenever `glyphs !== "nerd"`.

### 4.2 Default 2-Line Balanced Layout — Plan A (`col({ gap: 0 })`)
- **Line 1 (Developer Workspace & Live Context)**: Left-to-right tight flow + optional right edge via native `{ type: "spacer" }`:
  - Left: `󰖙 Model · effort` (celestial icon for `Sol`/`Luna`/`Terra`/`Astra`, fallback `✦`) │ `󰉋 dir` (auto-deduplicated when normalized dir matches linked worktree branch!) │ `󰊢 branch* ↑2 +148/-39` │ `󰪢 61% · 311k` (default `contextWidget: "gauge"`, no `"ctx "` prefix) │ ` 98% hit` │ `● working`
  - Right (only when present, pushed by `spacer`): native `badge` (`AUTO` / `UNSAFE`, hidden when safe) + `eggLink` (clickable `{ type: "link" }`)
- **Line 2 (Spend, Timing & Quota Meters)**: Left-to-right tight flow:
  - `󰄔 $4.49` │ ` $12.80 today` │ ` 11s` │ `󰥔 5h [bar] 38% · 14:30 · ↑3%` │ ` 7d [bar] 41% · Thu 09:00 · ↓3%`
- **Quota bar styles (`quotaBar`)**:
  - `"thin"` (default): `━` filled / `─` empty in crisp visible subtle track (1:1 match to `agy-zh-pack` thin horizontal bar, zero fat block squares!)
  - `"pace"`: sleek dual-line bar (`▀` fg+bg when both, `▀` fg-only when used only, `▄` fg-only when elapsed only, visible `─` rail when empty — run-length merged ≤ 3 runs)
  - `"shapes"` (`▰▱`), `"blocks"` (`█░`), `"none"`
- **Version Gate**: if `app.cli_version` is known `< 0.174.0` (or missing/unknown), fall back cleanly to literal string summary (per Codex `SKILL.md`).

### 4.3 Preview & ANSI Engine (`src/cli/ansi.ts` & `src/cli/preview.ts`)
- Simulates all Codex `0.175.0` elements (`col`, `row`, `box`, `spacer`, `icon`, `badge`, `list`, `list-item`, `code`, `preserveWhitespace`, `maxLines`), grapheme widths, and real clickable **OSC 8** hyperlinks.
- Transparent terminal canvas by default (zero forced white `#eff1f5` slab!). Optional `--card` for simulated theme background card; `--all-palettes` shows Dark themes by default (use `--light` for Light themes on cards).
- Single unified `node dist/index.mjs preview` command includes a built-in demo `eggLink` (`摸大肥鱼`) by default (`--no-egg` to hide); `node dist/index.mjs preview --all` showcases celestial icons, `thin`/`pace` comparison, and all 4 skins × 17 palettes.
