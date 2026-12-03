import type { Color, PaletteId } from "../protocol/types.js";

export type Category =
  | "identity"
  | "workspace"
  | "vcs"
  | "context"
  | "quota"
  | "cost"
  | "cache"
  | "timing"
  | "system"
  | "custom";

export interface Palette {
  id: PaletteId;
  light: boolean;
  good: Color;
  warn: Color;
  crit: Color;
  accent: Color;
  muted: Color;
  separator: Color;
  ink: Color;
  surface: Color;
  onFill: Color;
  categories: Record<Category, Color>;
}

function definePalette(
  id: PaletteId,
  light: boolean,
  [good, warn, crit, accent, muted, separator, ink, surface, onFill]: [
    Color,
    Color,
    Color,
    Color,
    Color,
    Color,
    Color,
    Color,
    Color,
  ],
  [identity, workspace, vcs, context, quota, cost, cache, timing, system]: [
    Color,
    Color,
    Color,
    Color,
    Color,
    Color,
    Color,
    Color,
    Color,
  ],
): Palette {
  return {
    id,
    light,
    good,
    warn,
    crit,
    accent,
    muted,
    separator,
    ink,
    surface,
    onFill,
    categories: {
      identity,
      workspace,
      vcs,
      context,
      quota,
      cost,
      cache,
      timing,
      system,
      custom: accent,
    },
  };
}

/**
 * Curated palettes aligned to Haleclipse/CCometixLine (master @ 1749ff85)
 * plus Gruvbox Light and Cometix Light/Dark from ncdeng/agy-zh-pack (main @ 310f73c5).
 */
export const PALETTES: Record<PaletteId, Palette> = {
  terminal: definePalette(
    "terminal",
    false,
    ["green", "yellow", "red", "accent", "status-metadata", "white", "primary", "surface", "black"],
    ["cyan", "green", "blue", "magenta", "cyan", "yellow", "blue", "magenta", "status-metadata"],
  ),
  "catppuccin-mocha": definePalette(
    "catppuccin-mocha",
    false,
    ["#a6e3a1", "#f9e2af", "#f38ba8", "#89b4fa", "#6c7086", "#585b70", "#cdd6f4", "#1e1e2e", "#11111b"],
    ["#b4befe", "#94e2d5", "#74c7ec", "#cba6f7", "#fab387", "#f9e2af", "#89dceb", "#f2cdcd", "#7f849c"],
  ),
  "catppuccin-latte": definePalette(
    "catppuccin-latte",
    true,
    ["#40a02b", "#df8e1d", "#d20f39", "#1e66f5", "#9ca0b0", "#9ca0b0", "#4c4f69", "#eff1f5", "#eff1f5"],
    ["#7287fd", "#179299", "#209fb5", "#8839ef", "#fe640b", "#df8e1d", "#04a5e5", "#dd7878", "#8c8fa1"],
  ),
  "tokyo-night": definePalette(
    "tokyo-night",
    false,
    ["#9ece6a", "#e0af68", "#f7768e", "#7aa2f7", "#565f89", "#565f89", "#c0caf5", "#1a1b26", "#1a1b26"],
    ["#7aa2f7", "#9ece6a", "#7dcfff", "#bb9af7", "#ff9e64", "#e0af68", "#73daca", "#2ac3de", "#565f89"],
  ),
  "rose-pine": definePalette(
    "rose-pine",
    false,
    ["#9ccfd8", "#f6c177", "#eb6f92", "#c4a7e7", "#6e6a86", "#6e6a86", "#e0def4", "#191724", "#191724"],
    ["#c4a7e7", "#9ccfd8", "#31748f", "#ebbcba", "#f6c177", "#f6c177", "#9ccfd8", "#c4a7e7", "#908caa"],
  ),
  "gruvbox-dark": definePalette(
    "gruvbox-dark",
    false,
    ["#b8bb26", "#fabd2f", "#fb4934", "#83a598", "#928374", "#504945", "#ebdbb2", "#282828", "#282828"],
    ["#83a598", "#b8bb26", "#8ec07c", "#d3869b", "#fe8019", "#fabd2f", "#8ec07c", "#83a598", "#928374"],
  ),
  "gruvbox-light": definePalette(
    "gruvbox-light",
    true,
    ["#79740e", "#b57614", "#9d0006", "#076678", "#928374", "#d5c4a1", "#3c3836", "#fbf1c7", "#fbf1c7"],
    ["#076678", "#427b58", "#427b58", "#8f3f71", "#af3a03", "#9d0006", "#427b58", "#b57614", "#928374"],
  ),
  nord: definePalette(
    "nord",
    false,
    ["#a3be8c", "#ebcb8b", "#bf616a", "#88c0d0", "#4c566a", "#4c566a", "#d8dee9", "#2e3440", "#2e3440"],
    ["#88c0d0", "#a3be8c", "#81a1c1", "#b48ead", "#d08770", "#ebcb8b", "#8fbcbb", "#b48ead", "#616e88"],
  ),
  "cometix-dark": definePalette(
    "cometix-dark",
    false,
    ["#a6e3a1", "#f9e2af", "#f38ba8", "#89b4fa", "#7f849c", "#585b70", "#cdd6f4", "#1e1e2e", "#1e1e2e"],
    ["#b4befe", "#94e2d5", "#74c7ec", "#cba6f7", "#fab387", "#f5c2e7", "#89dceb", "#f2cdcd", "#7f849c"],
  ),
  "cometix-light": definePalette(
    "cometix-light",
    true,
    ["#40a02b", "#c9800f", "#d20f39", "#1e66f5", "#8c8fa1", "#c9c6bc", "#4c4f69", "#fffefb", "#ffffff"],
    ["#5c64d6", "#158a90", "#158a90", "#8839ef", "#e0620d", "#c03d8e", "#1b8fbf", "#c4566a", "#8c8fa1"],
  ),
};

export const PALETTE_IDS: readonly PaletteId[] = Object.keys(PALETTES) as PaletteId[];

export function getPalette(id: PaletteId): Palette {
  return PALETTES[id] ?? PALETTES.terminal;
}

// ---------------------------------------------------------------------------
// RGB Blending & WCAG Contrast Helpers (for filled skins & dual-line pace bars)
// ---------------------------------------------------------------------------

function isHex(color: Color | undefined): color is `#${string}` {
  return typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color);
}

function hexToRgb(color: `#${string}`): [number, number, number] {
  return [
    Number.parseInt(color.slice(1, 3), 16),
    Number.parseInt(color.slice(3, 5), 16),
    Number.parseInt(color.slice(5, 7), 16),
  ];
}

export function mixColor(from: Color, to: Color, t: number): Color | undefined {
  if (!isHex(from) || !isHex(to)) return undefined;
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  const clamped = Math.min(1, Math.max(0, t));
  const out = a.map((v, i) => Math.round(v + (b[i]! - v) * clamped).toString(16).padStart(2, "0"));
  return `#${out.join("")}` as Color;
}

function relativeLuminance(color: `#${string}`): number {
  const [r, g, b] = hexToRgb(color).map((byte) => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrastRatio(fg: Color, bg: Color): number | null {
  if (!isHex(fg) || !isHex(bg)) return null;
  const l1 = relativeLuminance(fg) + 0.05;
  const l2 = relativeLuminance(bg) + 0.05;
  return l1 > l2 ? l1 / l2 : l2 / l1;
}

/**
 * Ensures foreground `fg` meets WCAG AA (>= 4.5:1) readability on `bg` for hex palettes.
 */
export function ensureReadable(fg: Color, bg?: Color): Color {
  if (!bg) return fg;
  if (!isHex(fg) || !isHex(bg)) {
    return fg === bg ? "primary" : fg;
  }
  const bgLum = relativeLuminance(bg) + 0.05;
  const target: Color = bgLum > 0.229 ? "#000000" : "#ffffff";
  for (let step = 0; step <= 8; step++) {
    const candidate = step === 0 ? fg : mixColor(fg, target, step / 8)!;
    const ratio = contrastRatio(candidate, bg);
    if (ratio !== null && ratio >= 4.5) return candidate;
  }
  return target;
}
