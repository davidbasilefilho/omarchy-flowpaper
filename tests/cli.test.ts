import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { $ } from "bun"

import { wallpaperFolder } from "../src/omarchy"
import { filesOf, sceneNames } from "../src/paint/catalog"

let home = ""
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "flowpaper-"))
})
afterEach(() => rm(home, { recursive: true }))

/** Runs the program for another home, with no release to download from. */
const run = (...args: string[]) =>
  $`${process.execPath} ${join(import.meta.dir, "../src/cli.ts")} ${args}`
    .env({ ...process.env, HOME: home, WALLPAPERS_TAG: "" })
    .nothrow()
    .quiet()

test("remove --all reaches themes that Omarchy no longer has", async () => {
  const stills = ["nord", "tea-house"].map((theme) =>
    join(wallpaperFolder(theme, home), filesOf(sceneNames[0])[0]),
  )
  await Promise.all(stills.map((still) => Bun.write(still, "x")))
  expect((await run("remove", "--all")).exitCode).toBe(0)
  expect(stills.filter((still) => existsSync(still))).toEqual([])
})

test("remove deletes nothing when the command asks for less than it would delete", async () => {
  const still = join(wallpaperFolder("nord", home), filesOf(sceneNames[0])[0])
  await Bun.write(still, "x")
  for (const args of [
    ["nord", "--style", sceneNames[1]],
    ["gruvbox", "--all"],
  ]) {
    expect((await run("remove", ...args)).exitCode, args.join(" ")).toBe(1)
    expect(existsSync(still), args.join(" ")).toBe(true)
  }
})

test("install --all fails when it installs nothing", async () => {
  // Fails on an Omarchy desktop too, where there are themes but no release.
  expect((await run("install", "--all", "--codec", "vp9")).exitCode).toBe(1)
})
