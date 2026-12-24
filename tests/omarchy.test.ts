import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { currentTheme, isInstalled, removeWallpapers, wallpaperFolder } from "../src/omarchy"
import { filesOf } from "../src/wallpaper"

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

test("removing deletes this program's files and nothing else", async () => {
  const folder = wallpaperFolder("nord", home)
  await Promise.all(filesOf("bloom").map((file) => Bun.write(join(folder, file), "x")))
  await Bun.write(join(folder, "photo.webp"), "mine")
  await Bun.write(join(folder, "flowpaper-mine.webp"), "mine too")
  expect(isInstalled(folder, "bloom")).toBe(true)
  expect(isInstalled(folder, "silk")).toBe(false)
  expect(await removeWallpapers(folder)).toBe(3)
  expect(isInstalled(folder, "bloom")).toBe(false)
  const left = await readdir(folder)
  expect(left.toSorted()).toEqual(["flowpaper-mine.webp", "intros", "loops", "photo.webp"])
})
