import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

import { cacheFolder, paintOnce } from "./cache"
import { wallpapersTag } from "./download"
import { giveWay, paintingThreads } from "./hardware"
import { wallpaperFolder } from "./omarchy"
import { type Codec, filesOf, isTheme, type SceneName } from "./paint/catalog"
import { createPool, type Pool } from "./paint/pool"
import { downloadPalette } from "./paint/themes"
import { INTRO_FPS } from "./paint/timeline"
import { canEncode, makeOpenings, makeWallpaper, type VideoFormat } from "./paint/wallpaper"

/** The videos to paint on this computer. */
export interface Order {
  styles: SceneName[]
  codec: Codec
  format: VideoFormat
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

/** Paints whole wallpapers in the colors of a theme that only this computer has. */
export async function paintTheme(
  theme: string,
  palette: string,
  { styles, codec, format }: Order,
): Promise<void> {
  if (!canEncode(codec))
    throw new Error(
      `Painting needs ${codec === "av1" ? "SVT-AV1 4 (the package svt-av1)" : "libvpx 1.17 (the package libvpx)"}`,
    )
  await withPool(async (pool) => {
    for (const [i, scene] of styles.entries()) {
      await paintOnce(
        { palette, scene, codec, format },
        wallpaperFolder(theme),
        filesOf(scene),
        async () => (await makeWallpaper(pool, { scene, palette }, [codec], format))[0]!,
      )
      console.log(`${theme}: ${scene} (${i + 1} of ${styles.length})`)
    }
  })
}

/**
 * Paints the openings of downloaded themes at the rate of this computer's screen. The rest of a
 * wallpaper moves slowly enough to look the same on every screen.
 */
export async function paintOpenings(
  themes: string[],
  { styles, codec, format }: Order,
): Promise<void> {
  await withPool(async (pool) => {
    for (const theme of themes.filter(isTheme)) {
      let palette: string | undefined
      for (const scene of styles) {
        const [, opening, loop] = filesOf(scene)
        const folder = wallpaperFolder(theme)
        // The person may have removed it in the meantime.
        if (!existsSync(join(folder, loop))) continue
        await paintOnce({ theme, scene, codec, format }, folder, [opening], async () => {
          palette ??= await downloadPalette(theme)
          const [video] = await makeOpenings(pool, { theme, scene, palette }, [codec], format)
          return { [opening]: video! }
        })
        console.log(`${theme}: ${scene}`)
      }
    }
  })
}

/** Whether the openings that people download move less smoothly than this computer could show. */
export const needsOpenings = ({ codec, format }: Order): boolean =>
  format.introFps > INTRO_FPS && canEncode(codec)

/** The command that {@link startOpenings} gives this program. */
export const OPENINGS = "openings"

/**
 * Starts {@link paintOpenings} in a process of its own that goes on after this one. A second one
 * waits for the first. Returns whether it started.
 */
export async function startOpenings(themes: string[], order: Order): Promise<boolean> {
  // The compiled program is its own first argument. From the source, Bun runs the file.
  const program = Bun.main.startsWith("/$bunfs/")
    ? [process.execPath]
    : [process.execPath, Bun.main]
  const environment = {
    HOME: homedir(),
    WALLPAPERS_TAG: wallpapersTag(),
    // Tells hyprctl which desktop to ask about its screens.
    HYPRLAND_INSTANCE_SIGNATURE: process.env.HYPRLAND_INSTANCE_SIGNATURE ?? "",
  }
  const settings = Object.entries(environment).map(([name, value]) => `--setenv=${name}=${value}`)
  const { styles, codec } = order
  const work = [OPENINGS, ...themes, "--style", styles.join(","), "--codec", codec]
  const lock = join(cacheFolder(), "lock")
  await Bun.write(lock, "")
  const { exitCode } =
    await Bun.$`systemd-run --user --quiet --collect --property=CPUWeight=idle --description=${"Paint flowpaper openings"} ${settings} flock ${lock} ${program} ${work}`
      .quiet()
      .nothrow()
  return exitCode === 0
}
