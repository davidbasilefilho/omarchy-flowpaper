import { readFileSync } from "node:fs"

import { hex, lift, lightness, mix, resample, type RGB } from "./color"
import { type Look, type SceneName, scenes } from "./scenes"

type Palette = Record<string, RGB>
interface Design {
  /** The scene the colors were first chosen for. Its seed and mirroring apply to that scene alone. */
  favorite: SceneName
  /** Sheets, back to front, from the theme's own colors. */
  sheets: (p: Palette) => RGB[]
  mirror?: boolean
  seed?: number
  relief?: number
}

const m = mix
/** A color sunk into the background by `t`. */
const sink = (p: Palette, name: string, t: number) => mix(p[name]!, p.background!, t)

const designs: Record<string, Design> = {
  afterglow: {
    favorite: "orbits",
    seed: 2,
    sheets: (p) => [
      sink(p, "green", 0.62),
      sink(p, "green", 0.25),
      m(p.cyan!, p.accent!, 0.35),
      p.accent!,
      p.yellow!,
      p.red!,
      sink(p, "red", 0.5),
    ],
  },
  "anduril-bluechip": {
    favorite: "silk",
    seed: 3,
    sheets: (p) => [
      sink(p, "blue", 0.86),
      sink(p, "blue", 0.68),
      sink(p, "blue", 0.42),
      sink(p, "blue", 0.12),
      sink(p, "cyan", 0.22),
      sink(p, "yellow", 0.3),
      sink(p, "brown", 0.55),
    ],
  },
  catppuccin: {
    favorite: "bloom",
    seed: 1,
    sheets: (p) => [
      sink(p, "blue", 0.72),
      sink(p, "blue", 0.45),
      m(p.blue!, p.magenta!, 0.45),
      p.magenta!,
      p.red!,
      p.orange!,
      p.yellow!,
    ],
  },
  "catppuccin-latte": {
    favorite: "dunes",
    seed: 5,
    sheets: (p) => [
      sink(p, "cyan", 0.8),
      sink(p, "blue", 0.72),
      sink(p, "blue", 0.52),
      sink(p, "magenta", 0.6),
      sink(p, "magenta", 0.35),
      sink(p, "orange", 0.42),
      sink(p, "yellow", 0.35),
    ],
  },
  ethereal: {
    favorite: "ribbons",
    seed: 13,
    sheets: (p) => [
      sink(p, "blue", 0.72),
      sink(p, "blue", 0.38),
      sink(p, "magenta", 0.25),
      sink(p, "red", 0.2),
      p.orange!,
      p.yellow!,
    ],
  },
  everforest: {
    favorite: "dunes",
    seed: 2,
    sheets: (p) => [
      sink(p, "blue", 0.72),
      sink(p, "blue", 0.45),
      sink(p, "cyan", 0.28),
      p.green!,
      sink(p, "yellow", 0.12),
      sink(p, "orange", 0.3),
      sink(p, "brown", 0.4),
    ],
  },
  "flexoki-light": {
    favorite: "curves",
    mirror: true,
    sheets: (p) => [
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
  },
  gruvbox: {
    favorite: "curves",
    mirror: true,
    sheets: (p) => [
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
  },
  hackerman: {
    favorite: "shell",
    seed: 1,
    sheets: (p) => [
      sink(p, "blue", 0.82),
      sink(p, "blue", 0.62),
      sink(p, "cyan", 0.55),
      sink(p, "cyan", 0.32),
      sink(p, "accent", 0.28),
      sink(p, "red", 0.4),
      sink(p, "brown", 0.45),
    ],
  },
  "jade-horse": {
    favorite: "shell",
    seed: 3,
    mirror: true,
    sheets: (p) => [
      sink(p, "green", 0.78),
      sink(p, "green", 0.52),
      sink(p, "cyan", 0.22),
      p.green!,
      p.yellow!,
      sink(p, "orange", 0.15),
      sink(p, "red", 0.38),
    ],
  },
  kanagawa: {
    favorite: "orbits",
    seed: 4,
    mirror: true,
    sheets: (p) => [
      sink(p, "blue", 0.7),
      sink(p, "blue", 0.4),
      sink(p, "cyan", 0.15),
      p.accent!,
      p.yellow!,
      p.orange!,
      p.red!,
    ],
  },
  "last-horizon": {
    favorite: "dunes",
    seed: 7,
    mirror: true,
    sheets: (p) => [
      sink(p, "blue", 0.82),
      sink(p, "blue", 0.58),
      sink(p, "green", 0.4),
      sink(p, "cyan", 0.25),
      p.accent!,
      sink(p, "red", 0.25),
      sink(p, "red", 0.6),
    ],
  },
  lumon: {
    favorite: "silk",
    seed: 1,
    mirror: true,
    sheets: (p) => [
      sink(p, "red", 0.75),
      sink(p, "red", 0.5),
      sink(p, "red", 0.18),
      p.yellow!,
      p.accent!,
      p.cyan!,
      sink(p, "blue", 0.35),
    ],
  },
  lupine: {
    favorite: "ribbons",
    seed: 5,
    sheets: (p) => [
      sink(p, "cyan", 0.78),
      sink(p, "blue", 0.62),
      sink(p, "blue", 0.35),
      sink(p, "magenta", 0.4),
      sink(p, "red", 0.42),
      sink(p, "red", 0.65),
    ],
  },
  "matte-black": {
    favorite: "curves",
    sheets: (p) => [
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
  },
  miasma: {
    favorite: "silk",
    seed: 6,
    sheets: (p) => [
      sink(p, "green", 0.72),
      sink(p, "green", 0.42),
      sink(p, "accent", 0.12),
      p.cyan!,
      p.magenta!,
      sink(p, "red", 0.12),
      sink(p, "brown", 0.35),
    ],
  },
  nord: {
    favorite: "bloom",
    seed: 3,
    sheets: (p) => [
      sink(p, "blue", 0.68),
      sink(p, "blue", 0.35),
      p.blue!,
      p.cyan!,
      m(p.cyan!, p.foreground!, 0.45),
      m(p.foreground!, p.magenta!, 0.18),
    ],
  },
  ristretto: {
    favorite: "curves",
    sheets: (p) => [
      sink(p, "brown", 0.5),
      m(p.yellow!, p.brown!, 0.42),
      m(p.green!, p.dark_background!, 0.42),
      m(p.yellow!, p.orange!, 0.25),
      p.orange!,
      m(p.accent!, p.brown!, 0.12),
      m(m(p.accent!, p.red!, 0.5), p.brown!, 0.3),
      sink(p, "red", 0.46),
      sink(p, "red", 0.7),
      sink(p, "brown", 0.76),
    ],
  },
  "rose-pine": {
    favorite: "bloom",
    seed: 5,
    sheets: (p) => [
      sink(p, "blue", 0.72),
      sink(p, "blue", 0.5),
      sink(p, "magenta", 0.5),
      sink(p, "magenta", 0.25),
      sink(p, "red", 0.32),
      sink(p, "cyan", 0.15),
      sink(p, "yellow", 0.35),
    ],
  },
  solitude: {
    favorite: "shell",
    seed: 6,
    relief: 1.15,
    sheets: (p) => [
      sink(p, "accent", 0.84),
      sink(p, "accent", 0.66),
      sink(p, "accent", 0.45),
      sink(p, "accent", 0.2),
      sink(p, "green", 0.1),
      p.yellow!,
      sink(p, "accent", 0.4),
    ],
  },
  starship: {
    favorite: "orbits",
    seed: 7,
    sheets: (p) => [
      sink(p, "blue", 0.78),
      sink(p, "blue", 0.5),
      sink(p, "magenta", 0.35),
      p.orange!,
      p.accent!,
      p.yellow!,
      m(p.yellow!, p.foreground!, 0.6),
    ],
  },
  "tokyo-night": {
    favorite: "dunes",
    seed: 4,
    mirror: true,
    sheets: (p) => [
      sink(p, "blue", 0.76),
      sink(p, "blue", 0.5),
      sink(p, "blue", 0.18),
      sink(p, "magenta", 0.12),
      m(p.magenta!, p.red!, 0.55),
      p.red!,
      p.orange!,
    ],
  },
  vantablack: {
    favorite: "ribbons",
    seed: 7,
    relief: 1.2,
    sheets: (p) => [
      sink(p, "accent", 0.8),
      sink(p, "accent", 0.6),
      sink(p, "accent", 0.35),
      sink(p, "accent", 0.1),
      sink(p, "yellow", 0.1),
      sink(p, "accent", 0.5),
    ],
  },
  white: {
    favorite: "silk",
    seed: 4,
    sheets: (p) => [
      lift(p.background!, -0.03),
      lift(p.background!, -0.06),
      lift(p.background!, -0.1),
      lift(p.background!, -0.15),
      lift(p.background!, -0.22),
      lift(p.background!, -0.32),
      lift(p.background!, -0.46),
    ],
  },
}

/** Seeds whose proportions look right, so themes that share a scene still differ. */
const SEEDS: Record<SceneName, number[]> = {
  bloom: [1, 3, 5],
  curves: [1],
  dunes: [5, 2, 7, 4],
  orbits: [2, 4, 7],
  ribbons: [13, 5, 7],
  shell: [1, 3, 6],
  silk: [3, 1, 6, 4],
}
/** Sheets in the scenes that need a fixed number of them. The others take six or seven. */
const CURVES_SHEETS = 10
const MOST_SHEETS = 7

/** Scenes whose last sheet is the center of the picture. */
const CENTERED: SceneName[] = ["bloom", "orbits"]

/**
 * Drops the dark sheets at the end of a ramp. They ground the other scenes, but in the center of a
 * picture they look like a hole.
 */
function withoutDarkEnd(ramp: RGB[]): RGB[] {
  const brightest = Math.max(...ramp.map(lightness))
  const last = ramp.findLastIndex((color) => lightness(color) > brightest - 0.2)
  return ramp.slice(0, last + 1)
}

/** Where Omarchy keeps the themes it ships. */
export const THEMES = "/usr/share/omarchy/themes"

/** The themes with a design, in alphabetical order. */
export const themeNames: string[] = Object.keys(designs).toSorted()

/** The scenes, in alphabetical order. */
export const sceneNames: SceneName[] = [...scenes.keys()]

/** A theme's colors, arranged for one scene. */
export interface Styled {
  look: Look
  /** The gradient behind the sheets, top to bottom. */
  background: RGB[]
}

/** Reads the colors of a theme's `colors.toml`. */
export function parsePalette(toml: string): { light: boolean; colors: Record<string, RGB> } {
  const raw = Object.entries(Bun.TOML.parse(toml))
  const colors: Palette = {}
  for (const [key, value] of raw)
    if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) colors[key] = hex(value)
  return { light: raw.some(([key, value]) => key === "mode" && value === "light"), colors }
}

/** Arranges a theme's colors for a scene. */
export function style(theme: string, scene: SceneName, toml: string): Styled {
  const design = designs[theme]
  if (!design)
    throw new Error(`No design for the theme "${theme}". Known: ${themeNames.join(", ")}`)
  const { light, colors: p } = parsePalette(toml)
  const own = design.favorite === scene
  const whole = design.sheets(p)
  const count = scene === "curves" ? CURVES_SHEETS : Math.min(MOST_SHEETS, whole.length)
  const ramp = !own && !light && CENTERED.includes(scene) ? withoutDarkEnd(whole) : whole
  const index = themeNames.indexOf(theme),
    seeds = SEEDS[scene]
  return {
    look: {
      sheets: ramp.length === count ? ramp : resample(ramp, count),
      shade: light ? mix(p.foreground!, p.background!, 0.45) : p.darker_background!,
      light,
      mirror: own ? design.mirror : (index + sceneNames.indexOf(scene)) % 2 === 1,
      seed: own ? design.seed : seeds[index % seeds.length],
      relief: design.relief,
    },
    background: light
      ? [p.background!, p.background!, p.dark_background!]
      : [p.background!, mix(p.background!, p.dark_background!, 0.5), p.darker_background!],
  }
}

/** Arranges the colors of an installed theme for a scene. */
export const loadTheme = (theme: string, scene: SceneName): Styled =>
  style(theme, scene, readFileSync(`${THEMES}/${theme}/colors.toml`, "utf8"))
