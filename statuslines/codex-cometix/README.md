# codex-cometix (v2)

CCometixLine-aligned custom MCP statusline for **Codex CLI (`v0.173.0+`)** — zero runtime dependencies, single-file Node ESM bundle (`dist/index.mjs`), supporting both **MCP `2026-07-28`** and **Legacy `2025-06-18`**.

## Highlights

- **Aligned to `Haleclipse/CCometixLine` terminal aesthetics**:
  - Three-layer rendering pipeline (`Metric → Piece(Role) → Painter(Palette + Skin) → UiTree`)
  - **10 curated palettes** (`terminal`, `catppuccin-mocha`, `catppuccin-latte`, `tokyo-night`, `rose-pine`, `gruvbox-dark`, `gruvbox-light`, `nord`, `cometix-dark`, `cometix-light`) with WCAG AA (≥ 4.5:1) contrast enforcement on filled skins
  - **4 skins** (`plain`, `pill`, `powerline`, `bracket`) with automatic ASCII degradation (`pill`/`powerline` → `bracket`)
  - **Dual-line `Pace ▀` quota bars** (`5h` & `7d`): upper half = usage%, lower half = elapsed window%, run-length merged to ≤ 9 UiTree nodes regardless of bar width, paired with `⇡` / `⇣` / `±` pace delta
  - **Mutually exclusive context widget**: choose `bar`, `gauge` (Nerd Font 8-slice ring / Unicode 5-slice), or `text` — never cluttered
- **Built for Codex CLI `v0.173.0+`**:
  - True independent **flush-right alignment on both lines** via `RowProps.justify: "between"` + zero-height forced group divider
  - **Dual MCP stdio lifecycle**: native `2026-07-28` (`server/discover`, `resultType: "complete"`, `ttlMs: 0`, `cacheScope: "private"`) + seamless `2025-06-18` (`initialize`, `ping`) fallback
  - **Shared-connection safe (`#62552`)**: per-`thread.id` isolation, bounded LRU caches, non-blocking SWR Git with worktree detection & max 3 concurrent refreshes, atomic config hot-reload, decoupled `session` vs `today` cost ledger with native-over-estimate correction
  - **AI + Worktree ergonomics**: compact Git (`branch*`, `⑂`/`wt` worktree marker, `↑↓`, `+add/-del`), auto-hiding permission safety badge (`⚠AUTO` / `⚠UNSAFE` shown only when approval is `never` or sandbox is disabled/unrestricted), and an optional rightmost `eggLink` (`http(s)://` hyperlink slot, hidden when unset)

## Quick Start

```bash
cd statuslines/codex-cometix
npm install
npm run check          # typecheck + esbuild bundle + full test suite
node dist/index.mjs install
```

Then restart Codex CLI (or run `/statusline` and select **Cometix · Statusline**).

To remove from `$CODEX_HOME/config.toml`:

```bash
node dist/index.mjs uninstall
```

## Live Terminal Preview

```bash
# Default 2-line preview
node dist/index.mjs preview

# Compare all 4 skins with a palette & optional rightmost link slot
node dist/index.mjs preview --all-skins --palette catppuccin-mocha \
  --egg-label "摸大肥鱼" --egg-href "http://127.0.0.1:49152/dance"

# Compare all 10 palettes
node dist/index.mjs preview --all-palettes --skin pill

# 1-line minimal preset with ASCII fallback
node dist/index.mjs preview --preset minimal --skin pill --glyphs ascii --width 100
```

## Configuration

Create `$CODEX_HOME/cometix-statusline.json` (defaults to `~/.codex/cometix-statusline.json`, override with `CODEX_COMETIX_CONFIG`). Changes hot-reload automatically on the next 1s poll without restarting Codex.

```json
{
  "preset": "default",
  "skin": "plain",
  "palette": "catppuccin-mocha",
  "glyphs": "nerd",
  "percentMode": "used",
  "contextWidget": "bar",
  "barWidth": 8,
  "quotaBarWidth": 6,
  "eggLink": null,
  "modules": {
    "runState": true,
    "permissions": true,
    "dir": true,
    "git": true,
    "gitLines": true,
    "cache": true,
    "quotas": true,
    "paceBar": true,
    "cost": true,
    "todayCost": true,
    "timer": true
  },
  "pricingOverrides": {}
}
```

### Optional Pricing Fallback (No Built-in Hardcoded Table)

`codex-cometix` v2 does **not** ship a hardcoded model price list. It prefers Codex's native `usage.cost.total_cost_usd`. If you want local token-cost estimation when native cost is absent, supply either:
- `pricingOverrides` in `cometix-statusline.json`, or
- `$CODEX_HOME/cometix-prices.json` (supports both flat `{ "model-slug": { "inputPerMillion": ..., "cachedInputPerMillion": ..., "outputPerMillion": ... } }` and `agy-zh-pack` date-tiered `{ "models": { ... } }` format).

### Optional Rightmost Hyperlink Slot (`eggLink`)

Codex `0.173.0` validates `LinkHref` strictly as an absolute `http://` or `https://` URL with a non-empty host (≤ 8 KiB, no control characters). Configure `eggLink` with a short label (1–10 display columns, e.g. 2–5 CJK characters):

```json
{
  "eggLink": {
    "label": "摸大肥鱼",
    "href": "http://127.0.0.1:49152/dance"
  }
}
```

Unset or invalid URLs are silently omitted (0 nodes).

## Architecture

```text
src/
├── index.ts                 # CLI & stdio MCP entrypoint
├── protocol/
│   ├── types.ts             # Codex v0.173.0 UiTree / StatuslineState contract + validator
│   └── mcp-server.ts        # Dual-protocol stdio JSON-RPC (MCP 2026-07-28 + 2025-06-18)
├── config/
│   ├── schema.ts            # Atomic-reload UserConfig loader ($CODEX_HOME aware)
│   └── models-cache.ts      # models_cache.json + optional cometix-prices.json reader
├── collectors/
│   ├── git.ts               # Non-blocking SWR Git collector (worktree + max 3 concurrency)
│   ├── ledger.ts            # Source-isolated daily cost ledger (native > estimated + 30d compaction)
│   └── session-tracker.ts   # Multi-thread RenderContext aggregator (bounded LRU, decoupled cost)
├── design/
│   ├── palettes.ts          # 10 CCometixLine / agy-zh-pack palettes + WCAG contrast helpers
│   ├── glyphs.ts            # Nerd / Unicode / ASCII glyph sets & 8-slice gauge rings
│   ├── painter.ts           # Role -> Palette -> Skin painter + Pace run-length merging
│   └── renderer.ts          # Pure UiTree layout engine (root justify:between + 3-tier fallback)
└── cli/
    ├── ansi.ts              # Faithful Codex v0.173.0 justify ANSI preview renderer
    ├── preview.ts           # Multi-skin / multi-palette CLI previewer
    └── installer.ts         # Lossless TOML config installer/uninstaller
```

## Development

```bash
npm run typecheck   # tsc --noEmit
npm run build       # esbuild -> dist/index.mjs
npm test            # bundle & run node --test suite
npm run check       # all of the above
```
