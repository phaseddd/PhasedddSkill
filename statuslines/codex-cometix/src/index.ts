import path from "node:path";
import { fileURLToPath } from "node:url";
import { ConfigLoader, DEFAULT_CONFIG } from "./config/schema.js";
import { GitCollector } from "./collectors/git.js";
import { CostLedger } from "./collectors/ledger.js";
import { SessionTracker } from "./collectors/session-tracker.js";
import { renderStatusline } from "./design/renderer.js";
import { startMcpServer } from "./protocol/mcp-server.js";
import { runPreview } from "./cli/preview.js";
import { installStatusline, uninstallStatusline } from "./cli/installer.js";
import type { ContextWidget, GlyphMode, PaletteId, PresetId, SkinId } from "./protocol/types.js";

function parseFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  const prefixed = args.find((a) => a.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : undefined;
}

function printHelp(): void {
  console.log(`codex-cometix v2 — CCometixLine-aligned Custom Statusline for Codex CLI (v0.173.0+)

Usage:
  codex-cometix                           Start stdio MCP statusline server (2026-07-28 + 2025-06-18)
  codex-cometix preview [options]         Preview statusline directly in terminal
    --preset <default|minimal>            Override layout preset (2-line default / 1-line minimal)
    --skin <plain|pill|powerline|bracket> Override skin
    --palette <name>                      Override palette (default: terminal)
    --glyphs <nerd|unicode|ascii>         Override glyph tier
    --context <bar|gauge|text>            Override context widget form
    --egg-label <text> --egg-href <url>   Preview optional rightmost hyperlink slot
    --all-skins                           Compare all 4 skins
    --all-palettes                        Compare all 10 palettes
    --width <cols>                        Simulate terminal width
  codex-cometix install [--clean-legacy]  Configure $CODEX_HOME/config.toml automatically
  codex-cometix uninstall                 Remove codex-cometix from $CODEX_HOME/config.toml
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === "mcp" || cmd === "serve") {
    const configLoader = new ConfigLoader();
    const git = new GitCollector();
    const ledger = new CostLedger();
    const tracker = new SessionTracker({ git, ledger });

    process.on("exit", () => {
      tracker.dispose();
      ledger.flushSync();
    });

    startMcpServer({
      serverVersion: "2.0.0",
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
    const widthRaw = parseFlagValue(args, "--width");
    const width = widthRaw ? Number.parseInt(widthRaw, 10) : undefined;

    await runPreview(loaded ?? DEFAULT_CONFIG, {
      preset: parseFlagValue(args, "--preset") as PresetId | undefined,
      skin: parseFlagValue(args, "--skin") as SkinId | undefined,
      palette: parseFlagValue(args, "--palette") as PaletteId | undefined,
      glyphs: parseFlagValue(args, "--glyphs") as GlyphMode | undefined,
      contextWidget: parseFlagValue(args, "--context") as ContextWidget | undefined,
      eggLabel: parseFlagValue(args, "--egg-label"),
      eggHref: parseFlagValue(args, "--egg-href"),
      allSkins: args.includes("--all-skins"),
      allPalettes: args.includes("--all-palettes"),
      width: width && !Number.isNaN(width) ? width : undefined,
    });
    return;
  }

  if (cmd === "install") {
    const currentFile = fileURLToPath(import.meta.url);
    const bundlePath = currentFile.endsWith(".mjs")
      ? currentFile
      : path.resolve(path.dirname(currentFile), "../dist/index.mjs");
    const result = installStatusline({
      bundlePath,
      removeLegacyPython: args.includes("--clean-legacy"),
    });
    console.log(`Installed codex-cometix (v2) -> ${result.configPath}`);
    if (result.removedLegacyFile) {
      console.log("Removed legacy session-status.py");
    }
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

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exitCode = 1;
}

void main();
