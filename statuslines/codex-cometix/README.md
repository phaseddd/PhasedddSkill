# codex-cometix

Custom MCP statusline for **Codex CLI (`v0.174.0+` / `v0.175.0`)**, visually aligned to [agy-zh-pack](https://github.com/ncdeng/agy-zh-pack) and [CCometixLine](https://github.com/Haleclipse/CCometixLine) — zero runtime dependencies, single-file Node ESM bundle (`dist/index.mjs`), **pure MCP `2026-07-28`**.

## Highlights

- **Aligned to `agy-zh-pack` + `CCometixLine` Aesthetics**:
  - **2-line balanced left-to-right visual flow (Plan A)** with crisp icons on every segment (no awkward wide empty gaps in the middle of telemetry):
    - Line 1 (workspace & live context): `󰖙 Model · effort │ 󰉋 dir │ 󰊢 branch* ↑2 +148/-39 │ 󰪢 61% · 311k │  98% hit │ ● working` + rightmost optional `badge` & `eggLink` via native `spacer` (model icon dynamically matches `Sol` 太阳 / `Luna` 月亮 / `Terra` 地球 / `Astra` 星辰; `dir` auto-deduplicates when a linked worktree matches the branch name)
    - Line 2 (spend, timing & quotas): `󰄔 $4.49 │  $12.80 today │  11s │ 󰥔 5h ━━──── 38% · 14:30 · ↑3% │  7d ━━──── 41% · Thu 09:00 · ↓3%`
  - **17 curated palettes** derived from `agy-zh-pack` (8 themes × Dark & Light: `cometix` default, `catppuccin`, `tokyo-night`, `rose-pine`, `gruvbox`, `nord`, `dracula`, `mono`) + `terminal` ANSI fallback, with **APCA (`|Lc|`) + OKLab (`ΔE_OK`) dark-shader normalization** (legible on dark/emerald shader terminals, crisp hierarchy `primary > muted > dot > rail`, automatic adjacent-segment separation in `powerline`)
  - **70% / 90% severity thresholds**: normal metrics keep their signature palette color until 70% (Warn) and 90% (Crit); pace deltas use native-font green `↓` (slower) and amber `↑` (faster), omitting `0%`
  - **Sleek `thin` quota bar by default** (`━━━───` matching `agy-zh-pack`, with visible subtle rail and zero chunky block squares) plus optional dual-line `pace` (`▀/▄/─`), `shapes` (`▰▱`), `blocks` (`█░`), or `none`
  - **Mutually exclusive context widget**: default `"gauge"` (Nerd Font 8-slice pie ring `\u{f0a9e}..\u{f0aa5}` / Unicode `○◔◑◕●`), or `"bar"` / `"text"`
  - **4 skins**: `plain` (default), `pill`, `powerline`, `bracket` (filled skins auto-degrade cleanly to `bracket` whenever `glyphs !== "nerd"`)
- **Native Codex CLI `v0.174.0+` / `v0.175.0` Engine**:
  - Native `col` + `row` + `spacer` + `preserveWhitespace` + `badge` + `icon` (zero `gap: 65536` or `\u00A0` hacks)
  - **Pure MCP `2026-07-28` stdio server**: strict per-request `_meta` validation, `server/discover` → `["2026-07-28"]`, `-32022` on unsupported versions, `-32602` on missing metadata or unknown URI; installer automatically enables `[features] mcp_2026_07_28 = true`, `tui_extensions_statusline = true`, and `[mcp_servers.codex-cometix.env] CODEX_MCP_PROTOCOL_VERSION = "2026-07-28"`
  - **Shared-connection safe**: per-`thread.id` isolation, bounded LRU caches, non-blocking SWR Git with `GIT_*` env isolation & smart linked-worktree dir/branch deduplication, owner-verified atomic daily cost ledger (`cometix-ledger-v2.json`, with `CCometixLine`-style `banked` protection so `/clear` or mid-day counter resets never lose prior same-day spend), honest session/turn timer (zero fabricated `t/s`)
  - **Reserved rightmost hyperlink slot (`eggLink`)**: 2–5 CJK chars (2–10 display columns) + strict `http(s)://` URL pushed cleanly to the right edge of Line 1 via `{ type: "spacer" }`, rendered with real clickable OSC 8 hyperlinks in preview

## Quick Start

```powershell
cd statuslines/codex-cometix
npm install
npm run check          # typecheck + esbuild bundle + full test suite
node dist/index.mjs install
```

Then restart Codex CLI (or run `/statusline` and select **Cometix · Statusline**).

To uninstall from `$CODEX_HOME/config.toml`:

```powershell
node dist/index.mjs uninstall
```

## Live Terminal Preview

One command previews the default `cometix` statusline with the built-in demo `eggLink` on your terminal's real transparent background:

```powershell
node dist/index.mjs preview
```

Optional preview flags:

```powershell
# Full showcase: celestial model icons + thin vs pace + all 4 skins × all 17 palettes
node dist/index.mjs preview --all

# Compare all 9 dark palettes (transparent background)
node dist/index.mjs preview --all-palettes

# Compare all 8 light palettes (on simulated light cards)
node dist/index.mjs preview --all-palettes --light

# Compare all 4 skins or try the CCometixLine dual-line pace bar
node dist/index.mjs preview --all-skins --palette cometix
node dist/index.mjs preview --quota-bar pace --palette tokyo-night

# Customize or hide the rightmost hyperlink slot
node dist/index.mjs preview --egg-label "大肥鱼" --egg-href "http://127.0.0.1:49152/dance"
node dist/index.mjs preview --no-egg
```

## Configuration

Create `$CODEX_HOME/cometix-statusline.json` (defaults to `~/.codex/cometix-statusline.json`, override with `CODEX_COMETIX_CONFIG`). Changes hot-reload automatically without restarting Codex.

```json
{
  "preset": "default",
  "skin": "plain",
  "palette": "cometix",
  "glyphs": "nerd",
  "percentMode": "used",
  "contextWidget": "gauge",
  "quotaBar": "thin",
  "barWidth": 8,
  "quotaBarWidth": 6,
  "eggLink": {
    "label": "摸大肥鱼",
    "href": "http://127.0.0.1:49152/dance"
  },
  "autoSyncPrices": true,
  "modules": {
    "runState": true,
    "permissions": true,
    "dir": true,
    "git": true,
    "gitLines": true,
    "cache": true,
    "quotas": true,
    "cost": true,
    "todayCost": true,
    "timer": true
  },
  "pricingOverrides": {}
}
```

Set `"eggLink": null` (default) to omit the hyperlink slot (0 UiTree nodes).

### Automatic Price Sync & Pricing Priority (Zero Built-in Hardcoded Table)

`codex-cometix` prefers Codex's native `usage.cost.total_cost_usd` (mirroring `CCometixLine`). When native cost is absent (e.g., personal ChatGPT Plus/Pro subscriptions), it resolves token pricing in strict 4-tier priority:
1. `pricingOverrides` in `cometix-statusline.json` (highest priority)
2. `$CODEX_HOME/cometix-prices.json` (manual external file; supports both flat `{ in, cache, cw?, out }` / `ModelPriceRate` and `agy-zh-pack` date-tiered format)
3. `$CODEX_HOME/cometix-prices-cache.json` (auto-synced in the background every 12h from `models.dev` with LiteLLM fallback, zero `git pull` required; disable background network sync with `"autoSyncPrices": false` or force an immediate refresh via `node dist/index.mjs sync-prices`)
4. `$CODEX_HOME/models_cache.json` (lowest, if Codex ever embeds pricing metadata)

`cacheWritePerMillion` (alias `cw` / `cache_write_per_million`) is optional and defaults to `inputPerMillion` when omitted. Daily totals in `cometix-ledger-v2.json` automatically bank prior same-day spend across `/clear` or session counter resets (`0 → 4 → 0 → 1.5 = $5.50`).

## Development

```powershell
npm run typecheck   # tsc --noEmit
npm run build       # esbuild -> dist/index.mjs
npm test            # bundle & run node --test suite
npm run check       # all of the above
```
