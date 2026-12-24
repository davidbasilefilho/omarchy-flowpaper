import { existsSync, readFileSync } from "node:fs"
import { rm } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

import { filesOf, sceneNames, type ThemeName, themeNames } from "./paint/catalog"

/** Where Omarchy keeps the themes it ships. */
const THEMES = "/usr/share/omarchy/themes"

/** Where Omarchy looks for a person's own wallpapers, in one folder per theme. */
export const wallpaperFolder = (theme: ThemeName, home: string = homedir()): string =>
  join(home, ".config/omarchy/backgrounds", theme)

/** The theme in use, or nothing when this is not an Omarchy desktop. */
export function currentTheme(home: string = homedir()): string | undefined {
  const file = join(home, ".local/state/omarchy/current/theme.name")
  return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined
}

/** The installed themes that have wallpapers. */
export const installedThemes = (): ThemeName[] =>
  themeNames.filter((theme) => existsSync(join(THEMES, theme)))

/** Deletes the wallpapers this program put in a theme's folder, and nothing else. */
export async function removeWallpapers(folder: string): Promise<number> {
  const files = sceneNames
    .flatMap(filesOf)
    .map((file) => join(folder, file))
    .filter((file) => existsSync(file))
  await Promise.all(files.map((file) => rm(file)))
  return files.length
}
