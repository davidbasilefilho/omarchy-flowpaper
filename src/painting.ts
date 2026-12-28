import { dlopen } from "bun:ffi"
import { existsSync, mkdirSync, openSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

import { cacheFolder, painterVersion, paintOnce } from "./cache"
import { giveWay, paintingThreads } from "./hardware"
import { currentTheme, ownColors, wallpaperFolder } from "./omarchy"
import { type Codec, filesOf, isTheme, type SceneName } from "./paint/catalog"
import { hasNvencEncoder, nvencEncoder } from "./paint/encode/nvenc"
import { hasVaapiEncoder, vaapiEncoder } from "./paint/encode/vaapi"
import { createPool, type Pool } from "./paint/pool"
import { downloadPalette } from "./paint/themes"
import {
  canEncode,
  type Encoders,
  makeStill,
  makeWallpaper,
  PROCESSOR,
  type VideoFormat,
} from "./paint/wallpaper"
import type { Subject } from "./paint/worker"
import { save } from "./save"

/** The wallpapers to paint on this computer. */
export interface Order {
  styles: SceneName[]
  codec: Codec
  format: VideoFormat
  /** Whether to try the encoder of an NVIDIA card, which is experimental. */
  nvenc: boolean
}

/** What makes the videos: the graphics card, or the processor. */
interface Engine {
  name: string
  start: Encoders
}

const onProcessor: Engine = { name: "the processor", start: PROCESSOR }

/** The encoder of the graphics card, when there is one for the videos that are wanted. */
function onCard({ codec, nvenc }: Order): Engine | undefined {
  if (codec !== "av1") return undefined
  if (hasVaapiEncoder())
    return { name: "the graphics card", start: { ...PROCESSOR, av1: vaapiEncoder } }
  if (nvenc && hasNvencEncoder())
    return { name: "the NVIDIA card (experimental)", start: { ...PROCESSOR, av1: nvencEncoder } }
  return undefined
}

/** What this computer lacks to paint an order, for the person to read. Nothing when it can. */
export function whatIsMissing(order: Order): string | undefined {
  if (canEncode(order.codec) || onCard(order)) return undefined
  const [encoder, name] =
    order.codec === "av1" ? ["SVT-AV1 4", "svt-av1"] : ["libvpx 1.17", "libvpx"]
  return `The wallpapers are painted on this computer, and that needs ${encoder}. Install it with "sudo pacman -S ${name}" and run this again. Your wallpapers are as they were.`
}

/** Paints with a few threads that give way to everything else. */
async function withPool(work: (pool: Pool) => Promise<void>): Promise<void> {
  const threads = paintingThreads()
  giveWay(threads)
  const pool = createPool(threads)
  try {
    await work(pool)
  } finally {
    pool.close()
  }
}

/** What to paint for a theme: with its design, or in the colors of a theme of the person's own. */
async function subjectOf(theme: string): Promise<Omit<Subject, "scene">> {
  const colors = ownColors(theme)
  if (colors) return { palette: await Bun.file(colors).text() }
  if (!isTheme(theme)) throw new Error(`No colors for the theme "${theme}"`)
  return { theme, palette: await downloadPalette(theme) }
}

/** The theme in use comes first. */
const inOrder = (themes: string[]) => {
  const current = currentTheme()
  return themes.toSorted((a, b) => Number(b === current) - Number(a === current))
}

const stillOf = (theme: string, scene: SceneName) => join(wallpaperFolder(theme), filesOf(scene)[0])

/**
 * Paints the still of every wallpaper that is not there yet, which is quick. So there is something
 * to pick while {@link paintThemes} makes the videos.
 */
export async function paintStills(themes: string[], { styles, format }: Order): Promise<void> {
  await withPool(async (pool) => {
    for (const theme of inOrder(themes)) {
      const missing = styles.filter((scene) => !existsSync(stillOf(theme, scene)))
      if (missing.length === 0) continue
      const subject = await subjectOf(theme)
      for (const scene of missing)
        await save(
          wallpaperFolder(theme),
          filesOf(scene)[0],
          await makeStill(pool, { ...subject, scene }, format),
        )
      console.log(`${theme}: ${missing.join(", ")}`)
    }
  })
}

const LOCK = { exclusive: 2, now: 4 }

/** Waits until no other run of this program paints. The lock ends with this process. */
function takeTurn(): void {
  const { flock } = dlopen("libc.so.6", { flock: { args: ["i32", "i32"], returns: "i32" } }).symbols
  mkdirSync(cacheFolder(), { recursive: true })
  const file = openSync(join(cacheFolder(), "lock"), "w")
  if (flock(file, LOCK.exclusive | LOCK.now) === 0) return
  console.log("Another install is still painting. This one goes on after it.")
  flock(file, LOCK.exclusive)
}

/**
 * Paints whole wallpapers for this computer's screens, one after the other. Each one replaces the
 * old one only when it is ready.
 */
export async function paintThemes(themes: string[], order: Order): Promise<void> {
  const { styles, codec, format, nvenc } = order
  takeTurn()
  let engine = onCard(order) ?? onProcessor
  console.log(`Encoding on ${engine.name}.`)

  async function make(pool: Pool, subject: Subject): Promise<Record<string, Uint8Array>> {
    try {
      return (await makeWallpaper(pool, subject, [codec], format, engine.start))[0]!
    } catch (error) {
      if (engine === onProcessor || !canEncode(codec)) throw error
      const reason = error instanceof Error ? error.message : String(error)
      console.warn(`Encoding on ${engine.name} failed: ${reason}. The processor does it now.`)
      engine = onProcessor
      return make(pool, subject)
    }
  }

  await withPool(async (pool) => {
    for (const theme of inOrder(themes)) {
      const subject = await subjectOf(theme)
      for (const [i, scene] of styles.entries()) {
        // The person may have removed it in the meantime.
        const wanted = () => existsSync(stillOf(theme, scene))
        if (!wanted()) continue
        const start = performance.now()
        await paintOnce(
          // An experiment is kept apart, so that leaving it out brings the other files back.
          { ...subject, scene, codec, format, ...(nvenc && { nvenc }) },
          wallpaperFolder(theme),
          filesOf(scene),
          () => make(pool, { ...subject, scene }),
          wanted,
        )
        const seconds = ((performance.now() - start) / 1000).toFixed(0)
        console.log(`${theme}: ${scene} (${i + 1} of ${styles.length}, ${seconds} s)`)
      }
    }
  })
}

/**
 * Starts {@link paintThemes} in a process of its own that goes on after this one. Returns whether it
 * started.
 */
export async function startPainting(themes: string[], order: Order): Promise<boolean> {
  // The compiled program is its own first argument. From the source, Bun runs the file.
  const program = Bun.main.startsWith("/$bunfs/")
    ? [process.execPath]
    : [process.execPath, Bun.main]
  const environment = {
    HOME: homedir(),
    PAINTER_VERSION: painterVersion(),
    // Tells hyprctl which desktop to ask about its screens.
    HYPRLAND_INSTANCE_SIGNATURE: process.env.HYPRLAND_INSTANCE_SIGNATURE ?? "",
  }
  const settings = Object.entries(environment).map(([name, value]) => `--setenv=${name}=${value}`)
  const { styles, codec, nvenc } = order
  const work = ["install", ...themes, "--wait", "--style", styles.join(","), "--codec", codec]
  if (nvenc) work.push("--nvenc")
  const { exitCode } =
    await Bun.$`systemd-run --user --quiet --collect --property=CPUWeight=idle --description=${"Paint flowpaper wallpapers"} ${settings} ${program} ${work}`
      .quiet()
      .nothrow()
  return exitCode === 0
}
