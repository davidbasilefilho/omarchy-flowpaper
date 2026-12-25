import { join } from "node:path"

/** The Omarchy themes that have wallpapers, in alphabetical order. */
export const themeNames = [
  "afterglow",
  "anduril-bluechip",
  "catppuccin",
  "catppuccin-latte",
  "ethereal",
  "everforest",
  "flexoki-light",
  "gruvbox",
  "hackerman",
  "jade-horse",
  "kanagawa",
  "last-horizon",
  "lumon",
  "lupine",
  "matte-black",
  "miasma",
  "nord",
  "ristretto",
  "rose-pine",
  "solitude",
  "starship",
  "tokyo-night",
  "vantablack",
  "white",
] as const

/** A theme that has wallpapers. */
export type ThemeName = (typeof themeNames)[number]

/** Whether a theme has wallpapers. */
export const isTheme = (name: string): name is ThemeName =>
  themeNames.some((theme) => theme === name)

/** The styles, in alphabetical order. Every theme has the same ones, and only the colors change. */
export const sceneNames = [
  "bloom",
  "canopy",
  "canyon",
  "curves",
  "folds",
  "petals",
  "ribbon",
  "river",
  "slopes",
  "wave",
  "weave",
] as const

/** The name of a style. */
export type SceneName = (typeof sceneNames)[number]

/** Styles that earlier versions had. Installing and removing delete their files. */
export const retiredNames = ["sails"] as const

/** The video formats every wallpaper comes in, the better one first. */
export const codecs = ["av1", "vp9"] as const

/** A video format the wallpapers come in. */
export type Codec = (typeof codecs)[number]

/** The files of one wallpaper: the still, the opening and the loop, relative to a theme's folder. */
export const filesOf = (
  name: SceneName | (typeof retiredNames)[number],
): [still: string, intro: string, loop: string] => [
  `flowpaper-${name}.webp`,
  join("intros", `flowpaper-${name}.mp4`),
  join("loops", `flowpaper-${name}.mp4`),
]

/** The archive that holds every wallpaper of a theme in one video format. */
export const archiveOf = (theme: ThemeName, codec: Codec): string => `${theme}-${codec}.tar`
