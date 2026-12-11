import path from "node:path";
import { fileURLToPath } from "node:url";
import { ConfigLoader, DEFAULT_CONFIG } from "./config/schema.js";
import { GitCollector } from "./collectors/git.js";
import { CostLedger } from "./collectors/ledger.js";
import { PriceSyncer } from "./collectors/price-sync.js";
import { SessionTracker } from "./collectors/session-tracker.js";
import { renderStatusline } from "./design/renderer.js";
import { startMcpServer } from "./protocol/mcp-server.js";
import { runPreview } from "./cli/preview.js";
import { installStatusline, uninstallStatusline } from "./cli/installer.js";
import type {
  ContextWidget,
  GlyphMode,
  PaletteId,
  PresetId,
  QuotaBarStyle,
  SkinId,
} from "./protocol/types.js";

function parseFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  const prefixed = args.find((a) => a.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : undefined;
}

function parsePositiveWidth(raw: string | undefined): number | undefined {
  if (!raw || !/^\d+$/.test(raw.trim())) return undefined;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isSafeInteger(n) && n >= 40 && n <= 300 ? n : undefined;
}

function printHelp(): void {
  console.log(`codex-cometix — agy-zh-pack & CCometixLine aligned Custom Statusline for Codex CLI (v0.174.0+ / v0.175.0)

Usage:
  codex-cometix                             Start pure MCP 2026-07-28 stdio statusline server
  codex-cometix preview [options]           Preview statusline directly in terminal (includes demo eggLink)
    --preset <default|minimal>              Override layout preset (2-line default / 1-line minimal)
    --skin <plain|pill|powerline|bracket>   Override skin (default: plain)
    --palette <name>                        Override palette (default: cometix; 8 Dark + 8 Light + terminal)
    --glyphs <nerd|unicode|ascii>           Override glyph tier (default: nerd)
    --context <gauge|bar|text>              Override context widget (default: gauge)
    --quota-bar <thin|pace|shapes|blocks|none> Override quota bar style (default: thin)
    --egg-label <text> --egg-href <url>     Customize rightmost hyperlink slot (2-5 CJK chars + http(s) URL)
    --no-egg                                Hide demo hyperlink slot in preview
    --all                                   Full showcase: all 4 skins x all 17 dark/light palettes + bar styles
    --all-skins                             Compare all 4 skins
    --all-palettes                          Compare all 9 dark palettes (combine with --light for 8 light palettes)
    --light                                 Show light palette set with --all-palettes
    --card                                  Paint palette surface color as preview card background
    --width <40..300>                       Simulate terminal width
  codex-cometix install                     Configure $CODEX_HOME/config.toml (MCP 2026-07-28 + statusline)
  codex-cometix uninstall                   Remove codex-cometix from $CODEX_HOME/config.toml
  codex-cometix sync-prices [--if-stale]    Sync model prices from models.dev (LiteLLM fallback) to local cache
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === "mcp" || cmd === "serve") {
    const configLoader = new ConfigLoader();
    const git = new GitCollector();
    const ledger = new CostLedger();
    const priceSyncer = new PriceSyncer();
    const tracker = new SessionTracker({ git, ledger, priceSyncer });

    // tracker.dispose() already flushes ledger synchronously once.
    process.on("exit", () => {
      tracker.dispose();
    });

    startMcpServer({
      serverVersion: "2.1.0",
      render: (state) => {
        const config = configLoader.get();
        const ctx = tracker.buildRenderContext(state, config);
        return renderStatusline(ctx);
      },
    });
    return;
  }

  if (cmd === "-h" || cmd === "--help" || cmd === "help") {
    printHelp();
    return;
  }

  if (cmd === "preview") {
    const configLoader = new ConfigLoader();
    const loaded = configLoader.get();

    await runPreview(loaded ?? DEFAULT_CONFIG, {
      preset: parseFlagValue(args, "--preset") as PresetId | undefined,
      skin: parseFlagValue(args, "--skin") as SkinId | undefined,
      palette: parseFlagValue(args, "--palette") as PaletteId | undefined,
      glyphs: parseFlagValue(args, "--glyphs") as GlyphMode | undefined,
      contextWidget: parseFlagValue(args, "--context") as ContextWidget | undefined,
      quotaBar: parseFlagValue(args, "--quota-bar") as QuotaBarStyle | undefined,
      eggLabel: parseFlagValue(args, "--egg-label"),
      eggHref: parseFlagValue(args, "--egg-href"),
      noEgg: args.includes("--no-egg"),
      all: args.includes("--all"),
      allSkins: args.includes("--all-skins"),
      allPalettes: args.includes("--all-palettes"),
      light: args.includes("--light"),
      card: args.includes("--card"),
      width: parsePositiveWidth(parseFlagValue(args, "--width")),
    });
    return;
  }

  if (cmd === "install") {
    const currentFile = fileURLToPath(import.meta.url);
    const bundlePath = currentFile.endsWith(".mjs")
      ? currentFile
      : path.resolve(path.dirname(currentFile), "../dist/index.mjs");
    const result = installStatusline({ bundlePath });
    console.log(`Installed codex-cometix (MCP 2026-07-28) -> ${result.configPath}`);
    console.log("Restart Codex CLI or run /statusline to activate Cometix · Statusline.");
    return;
  }

  if (cmd === "uninstall") {
    const result = uninstallStatusline();
    console.log(
      result.changed
        ? `Removed codex-cometix from ${result.configPath}`
        : `codex-cometix was not present in ${result.configPath}`,
    );
    return;
  }

  if (cmd === "sync-prices") {
    const syncer = new PriceSyncer();
    const force = !args.includes("--if-stale");
    const result = await syncer.syncNow({ force });
    if (result.ok) {
      if (result.skipped) {
        console.log(`Prices cache is already fresh -> ${result.cachePath}`);
      } else {
        console.log(
          `Synced ${result.modelCount ?? 0} model prices from ${result.source} -> ${result.cachePath}`,
        );
      }
      return;
    }
    console.error(`Failed to sync model prices: ${result.error ?? "unknown error"}`);
    process.exitCode = 1;
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exitCode = 1;
}

void main();
