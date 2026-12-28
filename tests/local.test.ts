import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { $ } from "bun"

import { cacheFolder, forgetOldPaintings, paintOnce } from "../src/cache"
import { chooseCodec, paintingThreads, type Screen, showsHdr, videoFormat } from "../src/hardware"
import { writeKeeper } from "../src/layout"
import { wallpaperFolder } from "../src/omarchy"
import { save } from "../src/save"

let home = ""
let version: string | undefined
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "flowpaper-"))
  version = process.env.PAINTER_VERSION
  process.env.PAINTER_VERSION = "wallpapers-new"
})
afterEach(async () => {
  if (version === undefined) delete process.env.PAINTER_VERSION
  else process.env.PAINTER_VERSION = version
  await rm(home, { recursive: true })
})

const screen = (width: number, height: number, refreshRate: number): Screen => ({
  width,
  height,
  refreshRate,
})

test("the videos suit the screens", () => {
  const cases: [Screen[], width: number, height: number, introFps: number, still?: number][] = [
    [[screen(1920, 1080, 179.999)], 1920, 1080, 180],
    [[screen(1920, 1080, 59.94), screen(2560, 1440, 144)], 2560, 1440, 144],
    // Too fast for many graphics cards, so every second refresh.
    [[screen(1920, 1080, 360)], 1920, 1080, 180],
    [[screen(3840, 2160, 60)], 2560, 1440, 60, 2160],
    [[screen(3440, 1440, 100)], 2560, 1440, 100, 1944],
    [[screen(1366, 768, 60)], 1408, 792, 60],
    [[], 2560, 1440, 60, 2160],
  ]
  for (const [screens, width, height, introFps, tall = height] of cases) {
    const still = { width: (tall / 9) * 16, height: tall }
    expect(videoFormat(screens)).toEqual({ width, height, still, introFps, hdr: false })
  }
})

test("HDR needs a player that reports it, on a screen in HDR mode", async () => {
  const path = process.env.PATH
  process.env.PATH = home
  try {
    expect(await showsHdr(), "no player").toBe(false)
    for (const [status, shown] of [
      ['{"status":"ok"}', false],
      ['{"status":"ok","hdr_white":0}', false],
      ['{"status":"ok","hdr_white":500}', true],
      ["owed is not running", false],
    ] as const) {
      await writeFile(join(home, "owe"), `#!/bin/sh\necho '${status}'\n`, { mode: 0o755 })
      expect(await showsHdr(), status).toBe(shown)
    }
  } finally {
    process.env.PATH = path
  }
  expect(videoFormat([{ width: 1920, height: 1080, refreshRate: 60 }], true).hdr).toBe(true)
})

test("AV1 comes first, and VP9 takes over when only that decodes in hardware", () => {
  expect(chooseCodec(() => true)).toBe("av1")
  expect(chooseCodec((codec) => codec === "vp9")).toBe("vp9")
  expect(chooseCodec(() => false)).toBe("av1")
})

test("painting leaves half of the processor free", () => {
  expect([1, 2, 6, 16, 32].map((cores) => paintingThreads(cores))).toEqual([1, 1, 3, 8, 8])
})

test("a picture is painted once, and again when anything about it changes", async () => {
  let times = 0
  let wanted = true
  const paint = () => Promise.resolve({ "intros/a.mp4": new Uint8Array([++times]) })
  const folder = wallpaperFolder("nord", home)
  const at = join(folder, "intros/a.mp4")
  const make = (subject: unknown) =>
    paintOnce(subject, folder, ["intros/a.mp4"], paint, () => wanted, home)
  await make({ rate: 180 })
  await make({ rate: 180 })
  expect(times).toBe(1)
  // The person took it away while it was being painted.
  await rm(at)
  wanted = false
  await make({ rate: 180 })
  expect(existsSync(at)).toBe(false)
  wanted = true
  await make({ rate: 180 })
  // Another file has its name, and the cache replaces it without painting.
  await rm(at)
  await Bun.write(at, "other")
  await make({ rate: 180 })
  expect(times).toBe(1)
  expect(await Bun.file(at).bytes()).toEqual(new Uint8Array([1]))
  expect((await stat(at)).nlink).toBe(2)
  await make({ rate: 144 })
  expect(times).toBe(2)
  expect(existsSync(`${at}.part`)).toBe(false)

  await Bun.write(join(cacheFolder(home), "wallpapers-old/key/a.mp4"), "x")
  await forgetOldPaintings(home)
  expect(existsSync(join(cacheFolder(home), "wallpapers-old"))).toBe(false)
  expect(existsSync(join(cacheFolder(home), "wallpapers-new"))).toBe(true)
})

test("a file that is already right is not written again", async () => {
  const written = async () => (await stat(join(home, "a"))).ino
  await save(home, "a", new Uint8Array([1, 2]))
  const first = await written()
  await save(home, "a", new Uint8Array([1, 2]))
  expect(await written()).toBe(first)
  await save(home, "a", new Uint8Array([1, 3]))
  expect(await Bun.file(join(home, "a")).bytes()).toEqual(new Uint8Array([1, 3]))
})

test("every theme remembers the style that is in use", async () => {
  const pick = async (path: string) => {
    const link = join(home, ".local/state/omarchy/current/background")
    await mkdir(join(link, ".."), { recursive: true })
    await rm(link, { force: true })
    await symlink(path, link)
    await $`bash ${join(home, ".local/share/omarchy-flowpaper/keep-layout")}`.env({
      ...process.env,
      HOME: home,
    })
  }
  const remembered = async (theme: string) => {
    const file = Bun.file(join(home, ".local/state/omarchy/theme-backgrounds", theme))
    return (await file.exists()) ? (await file.text()).trim() : undefined
  }
  const still = (theme: string, name: string) => join(wallpaperFolder(theme, home), name)
  for (const [theme, name] of [
    ["nord", "flowpaper-wave.webp"],
    ["nord", "photo.webp"],
    ["my theme", "flowpaper-wave.webp"],
    ["gruvbox", "flowpaper-folds.webp"],
    ["gruvbox", "photo.webp"],
  ] as const)
    await Bun.write(still(theme, name), "x")
  await writeKeeper(home)

  await pick(still("nord", "photo.webp"))
  expect(await remembered("gruvbox")).toBeUndefined()

  await pick(still("nord", "flowpaper-wave.webp"))
  expect(await remembered("my theme")).toBe(still("my theme", "flowpaper-wave.webp"))
  // This theme does not have the style, so its own choice stays.
  expect(await remembered("gruvbox")).toBeUndefined()
})
