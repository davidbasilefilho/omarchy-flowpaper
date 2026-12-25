import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  currentTheme,
  installedThemes,
  ownColors,
  removeWallpapers,
  wallpaperFolder,
} from "../src/omarchy"
import { filesOf } from "../src/paint/catalog"

let home = ""
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "flowpaper-"))
})
afterEach(() => rm(home, { recursive: true }))

test("the current theme comes from Omarchy's state", async () => {
  expect(currentTheme(home)).toBeUndefined()
  await Bun.write(join(home, ".local/state/omarchy/current/theme.name"), "nord\n")
  expect(currentTheme(home)).toBe("nord")
})

test("a theme of the person's own brings its colors", async () => {
  const own = join(home, ".config/omarchy/themes")
  await Bun.write(join(own, "tea-house/colors.toml"), "")
  await Bun.write(join(own, "nord/colors.toml"), "")
  await Bun.write(join(own, "older/alacritty.toml"), "")
  await Bun.write(join(own, "gruvbox/backgrounds/photo.webp"), "")
  expect(ownColors("tea-house", home)).toBe(join(own, "tea-house/colors.toml"))
  // A changed copy of a theme that Omarchy ships has other colors than the download.
  expect(ownColors("nord", home)).toBe(join(own, "nord/colors.toml"))
  expect(ownColors("gruvbox", home)).toBeUndefined()
  expect(ownColors("kanagawa", home)).toBeUndefined()
  expect(installedThemes(home)).toContain("tea-house")
  expect(installedThemes(home)).not.toContain("older")

  // Omarchy writes the colors of an older theme when it is in use.
  const current = join(home, ".local/state/omarchy/current")
  expect(ownColors("older", home)).toBeUndefined()
  await Bun.write(join(current, "theme.name"), "older\n")
  await Bun.write(join(current, "theme/colors.toml"), "")
  expect(ownColors("older", home)).toBe(join(current, "theme/colors.toml"))
})

test("removing deletes this program's files and nothing else", async () => {
  const folder = wallpaperFolder("nord", home)
  const ours = [...filesOf("folds"), ...filesOf("wave")]
  await Promise.all(ours.map((file) => Bun.write(join(folder, file), "x")))
  await Bun.write(join(folder, "photo.webp"), "mine")
  await Bun.write(join(folder, "flowpaper-mine.webp"), "mine too")
  expect(await removeWallpapers(folder)).toBe(6)
  const left = await readdir(folder)
  expect(left.toSorted()).toEqual(["flowpaper-mine.webp", "intros", "loops", "photo.webp"])
})
