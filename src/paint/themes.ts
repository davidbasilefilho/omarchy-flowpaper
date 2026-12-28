import type { SceneName, ThemeName } from "./catalog"
import { difference, dim, hex, lift, mix, resample, type RGB } from "./color"
import { get } from "./get"
import { colorsOf, type Look } from "./scenes"

type Palette = Record<string, RGB>

const m = mix
/** A color sunk into the background by `t`. */
const sink = (p: Palette, name: string, t: number) => mix(p[name]!, p.background!, t)

/** The sheets of each theme, back to front, from its own colors. */
const designs: Record<ThemeName, (p: Palette) => RGB[]> = {
  afterglow: (p) => [
    sink(p, "green", 0.62),
    sink(p, "green", 0.25),
    m(p.cyan!, p.accent!, 0.35),
    p.accent!,
    p.yellow!,
    p.red!,
    sink(p, "red", 0.5),
  ],
  "anduril-bluechip": (p) => [
    sink(p, "blue", 0.86),
    sink(p, "blue", 0.68),
    sink(p, "blue", 0.42),
    sink(p, "blue", 0.12),
    sink(p, "cyan", 0.22),
    sink(p, "yellow", 0.3),
    sink(p, "brown", 0.55),
  ],
  catppuccin: (p) => [
    sink(p, "blue", 0.72),
    sink(p, "blue", 0.45),
    m(p.blue!, p.magenta!, 0.45),
    p.magenta!,
    p.red!,
    p.orange!,
    p.yellow!,
  ],
  "catppuccin-latte": (p) => [
    sink(p, "cyan", 0.76),
    sink(p, "blue", 0.66),
    sink(p, "blue", 0.4),
    sink(p, "magenta", 0.62),
    sink(p, "magenta", 0.24),
    sink(p, "orange", 0.36),
    sink(p, "yellow", 0.3),
  ],
  ethereal: (p) => [
    sink(p, "blue", 0.72),
    sink(p, "blue", 0.38),
    sink(p, "magenta", 0.25),
    sink(p, "red", 0.2),
    p.orange!,
    p.yellow!,
  ],
  everforest: (p) => [
    sink(p, "blue", 0.72),
    sink(p, "blue", 0.45),
    sink(p, "cyan", 0.28),
    p.green!,
    sink(p, "yellow", 0.12),
    sink(p, "orange", 0.3),
    sink(p, "brown", 0.4),
  ],
  "flexoki-light": (p) => [
    sink(p, "yellow", 0.8),
    sink(p, "yellow", 0.52),
    sink(p, "cyan", 0.35),
    sink(p, "yellow", 0.3),
    sink(p, "orange", 0.42),
    sink(p, "orange", 0.22),
    sink(p, "red", 0.18),
    sink(p, "magenta", 0.28),
    sink(p, "blue", 0.28),
    sink(p, "blue", 0.62),
  ],
  gruvbox: (p) => [
    sink(p, "brown", 0.5),
    m(p.green!, p.background!, 0.42),
    m(p.blue!, p.background!, 0.25),
    m(p.yellow!, p.green!, 0.35),
    p.yellow!,
    p.orange!,
    m(p.red!, p.brown!, 0.2),
    sink(p, "red", 0.48),
    sink(p, "brown", 0.35),
    sink(p, "brown", 0.72),
  ],
  hackerman: (p) => [
    sink(p, "blue", 0.82),
    sink(p, "blue", 0.62),
    sink(p, "cyan", 0.55),
    sink(p, "cyan", 0.32),
    sink(p, "accent", 0.28),
    sink(p, "red", 0.4),
    sink(p, "brown", 0.45),
  ],
  "jade-horse": (p) => [
    sink(p, "green", 0.78),
    sink(p, "green", 0.52),
    sink(p, "cyan", 0.22),
    p.green!,
    p.yellow!,
    sink(p, "orange", 0.15),
    sink(p, "red", 0.38),
  ],
  kanagawa: (p) => [
    sink(p, "blue", 0.7),
    sink(p, "blue", 0.4),
    sink(p, "cyan", 0.15),
    p.accent!,
    p.yellow!,
    p.orange!,
    p.red!,
  ],
  "last-horizon": (p) => [
    sink(p, "blue", 0.82),
    sink(p, "blue", 0.58),
    sink(p, "green", 0.4),
    sink(p, "cyan", 0.25),
    p.accent!,
    sink(p, "red", 0.25),
    sink(p, "red", 0.6),
  ],
  lumon: (p) => [
    sink(p, "red", 0.75),
    sink(p, "red", 0.5),
    sink(p, "red", 0.18),
    p.yellow!,
    p.accent!,
    p.cyan!,
    sink(p, "blue", 0.35),
  ],
  lupine: (p) => [
    sink(p, "cyan", 0.78),
    sink(p, "blue", 0.62),
    sink(p, "blue", 0.35),
    sink(p, "magenta", 0.4),
    sink(p, "red", 0.42),
    sink(p, "red", 0.65),
  ],
  "matte-black": (p) => [
    sink(p, "foreground", 0.88),
    sink(p, "foreground", 0.74),
    sink(p, "yellow", 0.55),
    sink(p, "accent", 0.3),
    m(p.accent!, p.green!, 0.4),
    p.accent!,
    m(p.accent!, p.orange!, 0.7),
    sink(p, "yellow", 0.3),
    sink(p, "brown", 0.4),
    sink(p, "foreground", 0.93),
  ],
  miasma: (p) => [
    sink(p, "green", 0.72),
    sink(p, "green", 0.42),
    sink(p, "accent", 0.12),
    p.cyan!,
    p.magenta!,
    sink(p, "red", 0.12),
    sink(p, "brown", 0.35),
  ],
  nord: (p) => [
    sink(p, "blue", 0.68),
    sink(p, "blue", 0.35),
    p.blue!,
    p.cyan!,
    m(p.cyan!, p.foreground!, 0.45),
    m(p.foreground!, p.magenta!, 0.18),
  ],
  // The colors of Color Curves, the wallpaper this theme came with.
  ristretto: () => [
    hex("#4a3828"),
    hex("#2b5a4b"),
    hex("#e2a855"),
    hex("#f39244"),
    hex("#df772b"),
    hex("#bf4a22"),
    hex("#863323"),
    hex("#2f2921"),
  ],
  "rose-pine": (p) => [
    sink(p, "blue", 0.72),
    sink(p, "blue", 0.5),
    sink(p, "magenta", 0.5),
    sink(p, "magenta", 0.25),
    sink(p, "red", 0.32),
    sink(p, "cyan", 0.15),
    sink(p, "yellow", 0.35),
  ],
  solitude: (p) => [
    sink(p, "accent", 0.84),
    sink(p, "accent", 0.66),
    sink(p, "accent", 0.45),
    sink(p, "accent", 0.2),
    sink(p, "green", 0.1),
    p.yellow!,
    sink(p, "accent", 0.4),
  ],
  starship: (p) => [
    sink(p, "blue", 0.78),
    sink(p, "blue", 0.5),
    sink(p, "magenta", 0.35),
    p.orange!,
    p.accent!,
    p.yellow!,
    m(p.yellow!, p.foreground!, 0.6),
  ],
  "tokyo-night": (p) => [
    sink(p, "blue", 0.76),
    sink(p, "blue", 0.5),
    sink(p, "blue", 0.18),
    sink(p, "magenta", 0.12),
    m(p.magenta!, p.red!, 0.55),
    p.red!,
    p.orange!,
  ],
  vantablack: (p) => [
    sink(p, "accent", 0.8),
    sink(p, "accent", 0.6),
    sink(p, "accent", 0.35),
    sink(p, "accent", 0.1),
    sink(p, "yellow", 0.1),
    sink(p, "accent", 0.5),
  ],
  white: (p) => [
    lift(p.background!, -0.03),
    lift(p.background!, -0.06),
    lift(p.background!, -0.1),
    lift(p.background!, -0.15),
    lift(p.background!, -0.22),
    lift(p.background!, -0.32),
    lift(p.background!, -0.46),
  ],
}

/** The names of the colors to choose from in a theme that has no design. */
const HUES = ["blue", "cyan", "green", "yellow", "orange", "red", "magenta", "brown"].flatMap(
  (name) => [name, `bright_${name}`],
)
/** Two colors closer than this would look like one sheet. */
const DISTINCT = 0.07

/**
 * Arranges the colors of a theme that has no design: the accent comes out of the background, and
 * each color after it is the one that looks most like the one before, so the sheets run smoothly.
 */
function arrange(p: Palette, light: boolean): RGB[] {
  const accent = p.accent ?? p.blue ?? p.foreground!
  // Light themes have dark colors, which are softened more to sit well on a bright picture.
  const soften = (color: RGB) => mix(color, p.background!, light ? 0.35 : 0.08)
  const left = HUES.flatMap((name) => (p[name] ? [soften(p[name])] : []))
  const chain = [soften(accent)]
  while (chain.length < 5) {
    const near = (color: RGB) => difference(color, chain.at(-1)!)
    const [next] = left
      .filter((color) => chain.every((taken) => difference(color, taken) > DISTINCT))
      .toSorted((a, b) => near(a) - near(b))
    if (!next) break
    chain.push(next)
  }
  // A theme of few colors goes on in even shades of the last one.
  const [last, missing] = [chain.at(-1)!, 5 - chain.length]
  for (let i = 1; i <= missing; i++)
    chain.push(mix(last, light ? p.background! : p.foreground!, (0.8 * i) / missing))
  return [
    mix(accent, p.background!, 0.76),
    mix(accent, p.background!, light ? 0.6 : 0.48),
    ...chain,
  ]
}

/** The commit of Omarchy whose theme colors the wallpapers use. */
const OMARCHY = "6d6c25dff3ee0cb4a2056ecf52fbc9955eaf4b57"

/** A theme's colors, arranged for one scene. */
export interface Styled {
  look: Look
  /** The gradient behind the sheets, top to bottom. */
  background: RGB[]
}

/** The numbered terminal colors, which stand in for the names that a theme lacks. */
const NUMBERED = ["red", "green", "yellow", "blue", "magenta", "cyan"]

/** Reads the colors of a theme's `colors.toml`. */
export function parsePalette(toml: string): { light: boolean; colors: Palette } {
  const raw = Object.entries(Bun.TOML.parse(toml))
  const colors: Palette = {}
  for (const [key, value] of raw)
    if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) colors[key] = hex(value)
  const { background, foreground } = colors
  if (!background || !foreground) throw new Error("The theme has no background or foreground color")
  for (const [i, name] of NUMBERED.entries())
    for (const [key, number] of [
      [name, i + 1],
      [`bright_${name}`, i + 9],
    ] as const) {
      const color = colors[key] ?? colors[`color${number}`]
      if (color) colors[key] = color
    }
  colors.dark_background ??= lift(background, -0.03)
  colors.darker_background ??= lift(background, -0.06)
  const white: RGB = [1, 1, 1]
  // Themes for older versions of Omarchy do not say which they are.
  const light = raw.some(([key]) => key === "mode")
    ? raw.some(([key, value]) => key === "mode" && value === "light")
    : difference(background, white) < difference(foreground, white)
  return { light, colors }
}

/**
 * How much of their light over the background the sheets of a dark theme keep, so they do not
 * glare. In HDR they keep all of it, because the person sets how bright white is.
 */
const DIMMED = 0.78

/** Arranges a theme's colors for a scene, on an ordinary screen or in HDR. */
export function style(
  theme: ThemeName | undefined,
  scene: SceneName,
  toml: string,
  hdr = false,
): Styled {
  const { light, colors: p } = parsePalette(toml)
  const arranged = theme ? designs[theme](p) : arrange(p, light)
  const colors =
    light || hdr ? arranged : arranged.map((color) => dim(color, p.background!, DIMMED))
  return {
    look: {
      sheets: resample(colors, colorsOf(scene)),
      shade: light ? mix(p.foreground!, p.background!, 0.45) : p.darker_background!,
      background: p.background!,
      light,
      hdr,
    },
    background: light
      ? [p.background!, p.background!, p.dark_background!]
      : [p.background!, mix(p.background!, p.dark_background!, 0.5), p.darker_background!],
  }
}

/** Downloads the `colors.toml` of a theme from Omarchy's repository. */
export async function downloadPalette(theme: ThemeName): Promise<string> {
  const url = `https://raw.githubusercontent.com/omacom/omarchy/${OMARCHY}/themes/${theme}/colors.toml`
  return (await get(url)).text()
}
