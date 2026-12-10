import type { Color, PaletteId } from "../protocol/types.js";

export type Category =
  | "identity"
  | "workspace"
  | "vcs"
  | "context"
  | "quota"
  | "cost"
  | "today"
  | "cache"
  | "timing"
  | "run"
  | "system"
  | "custom";

export interface Palette {
  id: PaletteId;
  label: string;
  light: boolean;
  good: Color;
  warn: Color;
  crit: Color;
  accent: Color;
  muted: Color;
  separator: Color;
  cellOff: Color;
  ink: Color;
  surface: Color;
  onFill: Color;
  categories: Record<Category, Color>;
}

/**
 * Helper matching agy-zh-pack PAL_VARS verbatim order:
 * [0:model, 1:context, 2:cache, 3:timing, 4:tokens, 5:quota, 6:warn, 7:crit, 8:run,
 *  9:muted, 10:agent, 11:cost, 12:argon, 13:sep, 14:cellOff, 15:text, 16:bg, 17:plInk]
 */
function fromAgyVars(
  id: PaletteId,
  label: string,
  light: boolean,
  v: readonly [
    Color, Color, Color, Color, Color, Color, Color, Color, Color,
    Color, Color, Color, Color, Color, Color, Color, Color, Color,
  ],
  overrides?: { workspace?: Color; vcs?: Color; today?: Color },
): Palette {
  return {
    id,
    label,
    light,
    good: v[8],
    warn: v[6],
    crit: v[7],
    accent: v[12],
    muted: v[9],
    separator: v[13],
    cellOff: v[14],
    ink: v[15],
    surface: v[16],
    onFill: v[17],
    categories: {
      identity: v[0],
      workspace: overrides?.workspace ?? v[4],
      vcs: overrides?.vcs ?? v[12],
      context: v[1],
      cache: v[2],
      timing: v[3],
      quota: v[5],
      cost: v[11],
      today: overrides?.today ?? v[11],
      run: v[8],
      system: v[9],
      custom: v[12],
    },
  };
}

/**
 * Exact 8 Dark + 8 Light curated palettes derived from ncdeng/agy-zh-pack (main @ 43594d2d)
 * plus Haleclipse/CCometixLine (master @ 1749ff85) ANSI-semantic `terminal` palette.
 *
 * The 8 dark hex palettes preserve each theme's original hue character while normalizing
 * low-contrast / green-shader-clashing / neon-glare slots so every foreground meets
 * APCA |Lc| >= 54 on dark emerald shader hotspots (#193d2d), <= 92 on pure dark (#0b0e14),
 * and |Lc| >= 55 for Powerline `onFill` text.
 */
export const PALETTES: Record<PaletteId, Palette> = {
  // 1. Cometix (default)
  cometix: fromAgyVars(
    "cometix",
    "Cometix",
    false,
    [
      "#b4befe", "#cba6f7", "#89dceb", "#f2cdcd", "#94e2d5", "#fab387",
      "#f9e2af", "#fd94b1", "#a6e3a1", "#7f849c", "#f9e2af", "#fd94b1",
      "#89b4fa", "#585b70", "#45475a", "#cdd6f4", "#1e1e2e", "#1e1e2e",
    ],
    { vcs: "#74c7ec", today: "#f5c2e7" },
  ),
  "cometix-light": fromAgyVars(
    "cometix-light",
    "Cometix Light",
    true,
    [
      "#5c64d6", "#8839ef", "#1b8fbf", "#c4566a", "#158a90", "#e0620d",
      "#c9800f", "#d20f39", "#40a02b", "#8c8fa1", "#df8e1d", "#d20f39",
      "#1e66f5", "#c9c6bc", "#e6e2d8", "#4c4f69", "#fffefb", "#ffffff",
    ],
    { today: "#c03d8e" },
  ),

  // 2. Catppuccin (Mocha / Latte)
  "catppuccin-mocha": fromAgyVars(
    "catppuccin-mocha",
    "Catppuccin Mocha",
    false,
    [
      "#b4befe", "#cba6f7", "#89dceb", "#eba0ac", "#94e2d5", "#fab387",
      "#f9e2af", "#fd94b1", "#a6e3a1", "#7f849c", "#f9e2af", "#f5c2e7",
      "#89b4fa", "#585b70", "#45475a", "#cdd6f4", "#1e1e2e", "#1e1e2e",
    ],
    { vcs: "#74c7ec" },
  ),
  "catppuccin-latte": fromAgyVars(
    "catppuccin-latte",
    "Catppuccin Latte",
    true,
    [
      "#7287fd", "#8839ef", "#04a5e5", "#e64553", "#179299", "#fe640b",
      "#df8e1d", "#d20f39", "#40a02b", "#8c8fa1", "#df8e1d", "#ea76cb",
      "#1e66f5", "#bcc0cc", "#ccd0da", "#4c4f69", "#eff1f5", "#ffffff",
    ],
    { vcs: "#209fb5" },
  ),

  // 3. Tokyo Night (Night / Day)
  "tokyo-night": fromAgyVars(
    "tokyo-night",
    "Tokyo Night",
    false,
    [
      "#8eb3ff", "#c4a4ff", "#7dcfff", "#73daca", "#1abc9c", "#ff9e64",
      "#e0af68", "#ff968f", "#a8d974", "#737aa2", "#e0af68", "#ff94a5",
      "#2ac3de", "#3b4261", "#292e42", "#c0caf5", "#1a1b26", "#1a1b26",
    ],
    { workspace: "#a8d974", vcs: "#7dcfff" },
  ),
  "tokyo-night-day": fromAgyVars(
    "tokyo-night-day",
    "Tokyo Night Day",
    true,
    [
      "#2e7de9", "#9854f1", "#007197", "#387068", "#118c74", "#b15c00",
      "#8c6c3e", "#c64343", "#587539", "#848cb5", "#8c6c3e", "#f52a65",
      "#188092", "#a8aecb", "#c4c8da", "#3760bf", "#e1e2e7", "#ffffff",
    ],
  ),

  // 4. Rosé Pine (Main / Dawn)
  "rose-pine": fromAgyVars(
    "rose-pine",
    "Rosé Pine",
    false,
    [
      "#c4a7e7", "#ebbcba", "#9ccfd8", "#9ccfd8", "#9ccfd8", "#f6c177",
      "#f6c177", "#ff93ae", "#9ccfd8", "#908caa", "#f6c177", "#ff93ae",
      "#c4a7e7", "#6e6a86", "#524f67", "#e0def4", "#191724", "#191724",
    ],
    { vcs: "#9ccfd8" },
  ),
  "rose-pine-dawn": fromAgyVars(
    "rose-pine-dawn",
    "Rosé Pine Dawn",
    true,
    [
      "#907aa9", "#d7827e", "#56949f", "#286983", "#56949f", "#ea9d34",
      "#ea9d34", "#b4637a", "#286983", "#797593", "#ea9d34", "#b4637a",
      "#286983", "#cecacd", "#dfdad9", "#575279", "#faf4ed", "#fffaf3",
    ],
  ),

  // 5. Gruvbox (Dark / Light)
  "gruvbox-dark": fromAgyVars(
    "gruvbox-dark",
    "Gruvbox Dark",
    false,
    [
      "#95bbb5", "#ec9db2", "#a5d892", "#fabd2f", "#a5d892", "#ff9a59",
      "#fabd2f", "#ff9786", "#b8bb26", "#a89984", "#fabd2f", "#ff9786",
      "#95bbb5", "#504945", "#3c3836", "#ebdbb2", "#282828", "#282828",
    ],
    { workspace: "#b8bb26", vcs: "#a5d892" },
  ),
  "gruvbox-light": fromAgyVars(
    "gruvbox-light",
    "Gruvbox Light",
    true,
    [
      "#076678", "#8f3f71", "#427b58", "#b57614", "#427b58", "#af3a03",
      "#b57614", "#9d0006", "#79740e", "#928374", "#b57614", "#9d0006",
      "#076678", "#d5c4a1", "#ebdbb2", "#3c3836", "#fbf1c7", "#fbf1c7",
    ],
  ),

  // 6. Nord (Dark / Light)
  nord: fromAgyVars(
    "nord",
    "Nord",
    false,
    [
      "#96b7d8", "#cfa8c7", "#88c0d0", "#8fbcbb", "#8fbcbb", "#eca189",
      "#ebcb8b", "#fb979e", "#b7d3a0", "#7b88a1", "#ebcb8b", "#fb979e",
      "#88c0d0", "#4c566a", "#434c5e", "#d8dee9", "#2e3440", "#2e3440",
    ],
    { workspace: "#b7d3a0", vcs: "#88c0d0" },
  ),
  "nord-light": fromAgyVars(
    "nord-light",
    "Nord Light",
    true,
    [
      "#5e81ac", "#997c97", "#648896", "#68868a", "#68868a", "#b87b69",
      "#9f8f6d", "#bf616a", "#7a8e71", "#7b88a1", "#9f8f6d", "#b05c66",
      "#5e81ac", "#d8dee9", "#e5e9f0", "#2e3440", "#eceff4", "#ffffff",
    ],
  ),

  // 7. Dracula (Dracula / Alucard)
  dracula: fromAgyVars(
    "dracula",
    "Dracula",
    false,
    [
      "#c7a2ff", "#ff8ecd", "#8be9fd", "#c7a2ff", "#8be9fd", "#ffb86c",
      "#e6ee81", "#ff968f", "#6de890", "#6272a4", "#e6ee81", "#e6ee81",
      "#c7a2ff", "#44475a", "#44475a", "#f8f8f2", "#282a36", "#282a36",
    ],
    { workspace: "#6de890", vcs: "#8be9fd" },
  ),
  "dracula-light": fromAgyVars(
    "dracula-light",
    "Dracula Light",
    true,
    [
      "#644ac9", "#a3144d", "#036a96", "#644ac9", "#036a96", "#a34d14",
      "#846e15", "#cb3a2a", "#14710a", "#6c664b", "#846e15", "#846e15",
      "#644ac9", "#cfcfde", "#ece7d2", "#1f1f1f", "#fffbeb", "#fffbeb",
    ],
  ),

  // 8. Mono (Dark / Light — grayscale until warn/crit)
  "mono-dark": fromAgyVars(
    "mono-dark",
    "Mono Dark",
    false,
    [
      "#d4d6da", "#bfc2c7", "#b1b4ba", "#bfc2c7", "#b1b4ba", "#c9ccd1",
      "#f9e2af", "#fd94b1", "#bfc2c7", "#7d8086", "#b1b4ba", "#d4d6da",
      "#e6e8eb", "#4a4d53", "#3a3d42", "#d4d6da", "#1f2023", "#1f2023",
    ],
  ),
  "mono-light": fromAgyVars(
    "mono-light",
    "Mono Light",
    true,
    [
      "#3f4248", "#55585e", "#6b6e74", "#55585e", "#6b6e74", "#4a4d53",
      "#b8790e", "#c4223b", "#55585e", "#8b8e94", "#6b6e74", "#3f4248",
      "#2f3237", "#cfcfd2", "#e4e4e7", "#3f4248", "#ffffff", "#ffffff",
    ],
  ),

  // 9. Terminal ANSI Semantic (CCometixLine classic fallback)
  terminal: {
    id: "terminal",
    label: "Terminal ANSI",
    light: false,
    good: "green",
    warn: "yellow",
    crit: "red",
    accent: "accent",
    muted: "status-metadata",
    separator: "status-metadata",
    cellOff: "status-metadata",
    ink: "primary",
    surface: "surface",
    onFill: "black",
    categories: {
      identity: "cyan",
      workspace: "green",
      vcs: "blue",
      context: "magenta",
      quota: "yellow",
      cost: "red",
      today: "yellow",
      cache: "cyan",
      timing: "magenta",
      run: "green",
      system: "status-metadata",
      custom: "accent",
    },
  },
};

export const DARK_PALETTE_IDS: readonly PaletteId[] = [
  "cometix",
  "catppuccin-mocha",
  "tokyo-night",
  "rose-pine",
  "gruvbox-dark",
  "nord",
  "dracula",
  "mono-dark",
  "terminal",
];

export const LIGHT_PALETTE_IDS: readonly PaletteId[] = [
  "cometix-light",
  "catppuccin-latte",
  "tokyo-night-day",
  "rose-pine-dawn",
  "gruvbox-light",
  "nord-light",
  "dracula-light",
  "mono-light",
];

export const PALETTE_IDS: readonly PaletteId[] = [
  ...DARK_PALETTE_IDS,
  ...LIGHT_PALETTE_IDS,
];

export function getPalette(id: PaletteId): Palette {
  return PALETTES[id] ?? PALETTES.cometix;
}

// ---------------------------------------------------------------------------
// RGB Blending, APCA (0.0.98G-4g), OKLab ΔE_OK & Perceptual Contrast Helpers
// ---------------------------------------------------------------------------

/** Typical dark emerald shader midtone used to calibrate transparent plain-skin hierarchy. */
export const DARK_SHADER_BACKDROP: `#${string}` = "#0e221a";

export function isHexColor(color: Color | null | undefined): color is `#${string}` {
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
  if (!isHexColor(from) || !isHexColor(to)) return undefined;
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  const clamped = Math.min(1, Math.max(0, t));
  const out = a.map((v, i) => Math.round(v + (b[i]! - v) * clamped).toString(16).padStart(2, "0"));
  return `#${out.join("")}` as Color;
}

function srgbToLinear(byte: number): number {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(color: `#${string}`): number {
  const [r, g, b] = hexToRgb(color).map(srgbToLinear);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/**
 * APCA-W3 0.0.98G-4g perceptual lightness contrast (signed Lc in ~[-108, +106]).
 * Positive = dark text on light bg; Negative = light text on dark bg.
 */
export function apcaContrast(fg: Color, bg: Color): number | null {
  if (!isHexColor(fg) || !isHexColor(bg)) return null;
  const apcaY = (c: `#${string}`): number => {
    const [r, g, b] = hexToRgb(c);
    const y = 0.2126729 * (r / 255) ** 2.4 + 0.7151522 * (g / 255) ** 2.4 + 0.072175 * (b / 255) ** 2.4;
    return y < 0.022 ? y + (0.022 - y) ** 1.414 : y;
  };
  const yt = apcaY(fg);
  const yb = apcaY(bg);
  if (Math.abs(yb - yt) < 0.0005) return 0;
  if (yb > yt) {
    const sapc = (yb ** 0.56 - yt ** 0.57) * 1.14;
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  }
  const sapc = (yb ** 0.65 - yt ** 0.62) * 1.14;
  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
}

function hexToOklab(color: `#${string}`): [number, number, number] {
  const [r, g, b] = hexToRgb(color).map(srgbToLinear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** W3C CSS Color 4 OKLab Euclidean distance (ΔE_OK). */
export function oklabDistance(a: Color, b: Color): number | null {
  if (!isHexColor(a) || !isHexColor(b)) return null;
  const [l1, a1, b1] = hexToOklab(a);
  const [l2, a2, b2] = hexToOklab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/**
 * Calibrates a subtle hex color (muted label, dot, hairline rail, divider) against `backdrop`
 * by blending from `seed` toward `high` (to lift) or `low` (to tame) until |APCA Lc| lands
 * inside `[minLc, maxLc]`. Keeps perceptual hierarchy consistent across dark shaders and fills.
 */
export function calibrateContrast(
  seed: Color,
  backdrop: Color,
  high: Color,
  low: Color,
  minLc: number,
  maxLc: number,
): Color {
  if (!isHexColor(seed) || !isHexColor(backdrop)) return seed;
  const cur = Math.abs(apcaContrast(seed, backdrop) ?? 0);
  if (cur >= minLc && cur <= maxLc) return seed;

  const target = (minLc + maxLc) / 2;
  const toward = cur < minLc ? high : low;
  if (!isHexColor(toward)) return seed;

  let lo = 0;
  let hi = 1;
  let best: Color = seed;
  let bestErr = Math.abs(cur - target);
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const cand = mixColor(seed, toward, mid);
    if (!cand) break;
    const lc = Math.abs(apcaContrast(cand, backdrop) ?? 0);
    const err = Math.abs(lc - target);
    if (err < bestErr) {
      bestErr = err;
      best = cand;
    }
    if ((cur < minLc && lc < target) || (cur > maxLc && lc > target)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return best;
}

/**
 * Lifts ultra-dark hex dividers / empty bar rails on dark palettes so they remain
 * cleanly legible on transparent or shader-backed terminals.
 */
export function ensureSubtleVisible(color: Color, palette: Palette, minDarkLum = 0.16): Color {
  if (palette.light || !isHexColor(color) || !isHexColor(palette.ink)) return color;
  if (relativeLuminance(color) >= minDarkLum) return color;
  for (let step = 1; step <= 8; step++) {
    const candidate = mixColor(color, palette.ink, step / 10)!;
    if (isHexColor(candidate) && relativeLuminance(candidate) >= minDarkLum) {
      return candidate;
    }
  }
  return palette.muted;
}

export function contrastRatio(fg: Color, bg: Color): number | null {
  if (!isHexColor(fg) || !isHexColor(bg)) return null;
  const l1 = relativeLuminance(fg) + 0.05;
  const l2 = relativeLuminance(bg) + 0.05;
  return l1 > l2 ? l1 / l2 : l2 / l1;
}

/**
 * Ensures foreground `fg` meets both APCA |Lc| >= `minLc` (default 55) and WCAG AA (>= 4.5:1)
 * readability on `bg` for hex palettes, choosing the polarity that actually achieves clarity.
 */
export function ensureReadable(fg: Color, bg?: Color, minLc = 55): Color {
  if (!bg) return fg;
  if (!isHexColor(fg) || !isHexColor(bg)) {
    if (fg === bg) return bg === "black" || bg === "surface" ? "white" : "black";
    return fg;
  }
  const ok = (cand: Color): boolean => {
    const lc = Math.abs(apcaContrast(cand, bg) ?? 0);
    const ratio = contrastRatio(cand, bg) ?? 0;
    return lc >= minLc && ratio >= 4.5;
  };
  if (ok(fg)) return fg;

  const darkLc = Math.abs(apcaContrast("#000000", bg) ?? 0);
  const lightLc = Math.abs(apcaContrast("#ffffff", bg) ?? 0);
  const darkWcag = contrastRatio("#000000", bg) ?? 0;
  const lightWcag = contrastRatio("#ffffff", bg) ?? 0;
  // Prefer polarity matching fg if it can satisfy both thresholds; otherwise pick stronger polarity.
  const fgIsDark = relativeLuminance(fg) < relativeLuminance(bg);
  let target: Color;
  if (fgIsDark && darkLc >= minLc && darkWcag >= 4.5) {
    target = "#000000";
  } else if (!fgIsDark && lightLc >= minLc && lightWcag >= 4.5) {
    target = "#ffffff";
  } else {
    target = darkLc >= lightLc ? "#000000" : "#ffffff";
  }

  for (let step = 1; step <= 12; step++) {
    const candidate = mixColor(fg, target, step / 12)!;
    if (ok(candidate)) return candidate;
  }
  return target;
}
