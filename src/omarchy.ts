import { existsSync, readFileSync } from "node:fs"
import { rm } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

import type { SceneName } from "./scenes"
import { sceneNames, themeNames, THEMES } from "./themes"
import { filesOf } from "./wallpaper"

/** Where Omarchy looks for a person's own wallpapers, in one folder per theme. */
export const wallpaperFolder = (theme: string, home: string = homedir()): string =>
  join(home, ".config/omarchy/backgrounds", theme)

/** The theme in use, or nothing when this is not an Omarchy desktop. */
export function currentTheme(home: string = homedir()): string | undefined {
  const file = join(home, ".local/state/omarchy/current/theme.name")
  return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined
}

/** The themes that have a design and are installed. */
export const installedThemes = (): string[] =>
  themeNames.filter((theme) => existsSync(join(THEMES, theme, "colors.toml")))

/** Whether all the files of a wallpaper are in a theme's folder. */
export const isInstalled = (folder: string, scene: SceneName): boolean =>
  filesOf(scene).every((file) => existsSync(join(folder, file)))

/** Deletes the wallpapers this program made from a theme's folder, and nothing else. */
export async function removeWallpapers(folder: string): Promise<number> {
  const files = sceneNames
    .flatMap(filesOf)
    .map((file) => join(folder, file))
    .filter((file) => existsSync(file))
  await Promise.all(files.map((file) => rm(file)))
  return files.length
}
