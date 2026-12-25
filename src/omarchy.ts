import { existsSync, readdirSync, readFileSync } from "node:fs"
import { rm } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

import { filesOf, isTheme, retiredNames, sceneNames, themeNames } from "./paint/catalog"

/** Where Omarchy keeps the themes it ships. */
const THEMES = "/usr/share/omarchy/themes"
/** The theme in use, and the files that Omarchy made for it. */
const CURRENT = ".local/state/omarchy/current"
/** The themes a person made or installed. */
const OWN_THEMES = ".config/omarchy/themes"

/** Where Omarchy looks for a person's own wallpapers, in one folder per theme. */
export const wallpaperFolder = (theme: string, home: string = homedir()): string =>
  join(home, ".config/omarchy/backgrounds", theme)

/** The theme in use, or nothing when this is not an Omarchy desktop. */
export function currentTheme(home: string = homedir()): string | undefined {
  const file = join(home, CURRENT, "theme.name")
  return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined
}

/**
 * The file with the colors of a theme that a person made, installed or changed. Nothing for a theme
 * that is as Omarchy ships it, or that has no such file.
 */
export function ownColors(theme: string, home: string = homedir()): string | undefined {
  const own = join(home, OWN_THEMES, theme)
  if (!existsSync(own)) return undefined
  // Omarchy works out the colors of an older theme only when it is in use.
  const files = [join(own, "colors.toml")]
  if (theme === currentTheme(home) && !isTheme(theme))
    files.push(join(home, CURRENT, "theme/colors.toml"))
  return files.find((file) => existsSync(file))
}

/** The themes on this computer: the ones Omarchy ships, and the person's own that have colors. */
export function installedThemes(home: string = homedir()): string[] {
  const own = join(home, OWN_THEMES)
  const names = existsSync(own) ? readdirSync(own).filter((theme) => ownColors(theme, home)) : []
  const shipped = themeNames.filter((theme) => existsSync(join(THEMES, theme)))
  return [...new Set([...shipped, ...names])].toSorted()
}

/** Every theme that can have wallpapers, also the ones that are no longer on this computer. */
export function wallpaperThemes(home: string = homedir()): string[] {
  const folder = wallpaperFolder("", home)
  const used = existsSync(folder) ? readdirSync(folder) : []
  return [...new Set([...themeNames, ...used])].toSorted()
}

/** The files that this program put in a theme's folder, of every style or of the named ones. */
export const wallpaperFiles = (
  folder: string,
  styles: readonly Parameters<typeof filesOf>[0][] = [...sceneNames, ...retiredNames],
): string[] =>
  styles
    .flatMap(filesOf)
    .map((file) => join(folder, file))
    .filter((file) => existsSync(file))

/** Deletes the wallpapers this program put in a theme's folder, and nothing else. */
export async function removeWallpapers(
  folder: string,
  styles?: Parameters<typeof wallpaperFiles>[1],
): Promise<number> {
  const files = wallpaperFiles(folder, styles)
  await Promise.all(files.map((file) => rm(file)))
  return files.length
}
