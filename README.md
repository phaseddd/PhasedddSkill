# PhasedddSkill

My personal collection of open-source Claude Code & Codex CLI skills, output styles, and statuslines.

## Skills

### triad-orchestrate

Cross-domain 3 → N multi-agent & multi-harness orchestration framework and hard-gate execution engine ("三生万物"). Built on a domain-agnostic tri-core kernel (5 system invariants × extensible N-dimensional problem state space × adaptive OODA control loop), 12 full-depth standard orchestration patterns with 2nd/3rd-order backfire guardrails, 3 → N scaling laws with anti-weak-link firewalls, and dual extension sockets (Socket A for domain physics & execution roster binding; Socket B for open pattern composition with 4 mandatory legality gates). Ships a zero-dependency Node.js CLI (`scripts/orchestrate.mjs`) that enforces physical 5-zone isolation, SHA-256 immutable versioned anchors, compiled `Visible`/`Blind` dispatch packets (`PACKET.md`), live no-stereotype harness telemetry (`roster.json`), and atomic native-modality human decision cards.

### council

Multi-agent council debate system. Spawns independent AI agents with distinct personas who engage in real cross-talk debate on any topic. Designed for decisions, architecture choices, strategy discussions, or any complex topic where a single viewpoint is insufficient.

Key design concepts: perspective spectrum, unexpected voices, irreplaceable observation positions, friction saturation, Speaker/facilitator role, AskUserQuestion lifecycle integration.

### council-zh

Chinese adaptation of the council skill (not a translation). Aligned with the English version's behavioral specification while using natural Chinese expression. All tool names (AskUserQuestion, TeamCreate, etc.) remain in English.

### mimo-search

Real-time web search via Xiaomi MiMo API. Uses MiMo's `web_search` tool calling to fetch live public information — news, weather, stock prices, technical docs, and more. Requires a pay-as-you-go MiMo API Key (`sk-` prefix) with Web Search enabled in the console. Explicit invocation only (`/mimo-search`), no automatic triggering.

### grok-vision

Image and video analysis via xAI Grok — screenshots, UI review, layout/color checks, design mockups, and video timelines. Prefer when the current model cannot read images/video directly, or when the user explicitly wants Grok; requires a local file path or public image URL (not for pure text/code/docs). Zero-dependency Node script (`image` / `video` / `convert` / `check`); credentials from `GROK_API_KEY` or `~/.grok/auth.json`. Optional local `grok` CLI fallback for large images or API failures; optional `ffmpeg` for format convert. `check` requires credentials only by default (`check --strict` for full stack).

### tim-mediastorm

Writing skill that emulates Tim's (潘天鸿, founder of MediaStorm/影视飓风) distinctive writing style — blending tech rationality with humanistic poetry. Includes a comprehensive style guide covering HKRR theory, narrative arc, elevation techniques, golden sentences, and scenario-specific adaptations. Only activates when the user explicitly requests Tim or MediaStorm style.

## Output Styles

Output styles define Claude's persona, tone, and behavior — they change *how* Claude speaks, not what Claude can do. See [output-styles/README.md](./output-styles/README.md) for installation and usage.

### teochew-fun

潮汕话输出风格，把 Claude 变成讲话粗粝直白的胶己人开发搭子。Just For Fun，不推荐生产使用。

## Statuslines

Custom terminal statuslines for AI coding CLIs. See [statuslines/README.md](./statuslines/README.md) for overview and quick setup.

### codex-cometix

Zero-runtime-dependency TypeScript → single-file Node.js custom statusline for **Codex CLI v0.174.0+ / v0.175.0** using **pure MCP `2026-07-28`** and native `UiTree` layout (`col`, `row`, `spacer`, `badge`, `icon`, `preserveWhitespace`), visually aligned to [agy-zh-pack](https://github.com/ncdeng/agy-zh-pack) and [CCometixLine](https://github.com/Haleclipse/CCometixLine). Ships pre-built (`statuslines/codex-cometix/dist/index.mjs`) with one-command `install` / `preview`, 17 curated light/dark palettes (8 themes × Dark/Light + ANSI `terminal`), 4 skins (`plain` / `pill` / `powerline` / `bracket`), pie-ring context gauge, sleek dual-line pace quota bars, non-blocking SWR Git telemetry with worktree deduplication, atomic daily cost ledger, and an optional rightmost clickable hyperlink slot (`eggLink`). See [statuslines/codex-cometix/README.md](./statuslines/codex-cometix/README.md).

## Community

This project is shared with the [LINUX DO](https://linux.do/) community.

## License

MIT
