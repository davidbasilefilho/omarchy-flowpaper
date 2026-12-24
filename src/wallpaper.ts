import { mkdir } from "node:fs/promises"
import { join } from "node:path"

import { type Codec, encoderFor } from "./encode/codec"
import { webp } from "./encode/image"
import { mp4 } from "./encode/mp4"
import type { Pool } from "./pool"
import type { Moment, SceneName } from "./scenes"
import { INTRO_FPS, introMoments, LOOP_FPS, loopMoments, SETTLED } from "./timeline"

const STILL = { width: 3840, height: 2160 }
const VIDEO = { width: 2560, height: 1440 }

/** What the files of a wallpaper are called, without the extension. */
export const fileName = (scene: SceneName): string => `flowpaper-${scene}`

/** The files of one wallpaper: the still, the opening and the loop, relative to a theme's folder. */
export const filesOf = (scene: SceneName): [still: string, intro: string, loop: string] => [
  `${fileName(scene)}.webp`,
  join("intros", `${fileName(scene)}.mp4`),
  join("loops", `${fileName(scene)}.mp4`),
]

/** Paints a still picture as WebP. */
export async function still(
  pool: Pool,
  theme: string,
  scene: SceneName,
  { width, height } = STILL,
  moment: Moment = SETTLED,
): Promise<Uint8Array> {
  const pixels = await pool.paint({ theme, scene, width, height, moment, format: "rgb" })
  if (pixels instanceof Uint16Array) throw new TypeError("A still has 8-bit samples")
  return webp(pixels, width, height)
}

/** Paints a sequence of moments as an MP4 video. */
export async function video(
  pool: Pool,
  theme: string,
  scene: SceneName,
  codec: Codec,
  fps: number,
  moments: Moment[],
  { width, height } = VIDEO,
): Promise<Uint8Array> {
  const encoder = encoderFor(codec, { width, height, fps })
  const format = codec === "av1" ? "yuv10" : "yuv8"
  const jobs = moments.map((moment) => ({ theme, scene, width, height, moment, format }) as const)
  for await (const picture of pool.sequence(jobs)) encoder.add(picture)
  return mp4(encoder.finish())
}

/**
 * Makes one wallpaper in a theme's folder. The files are written once all three are finished, so an
 * interrupted run never leaves a half-made wallpaper behind.
 */
export async function makeWallpaper(
  pool: Pool,
  theme: string,
  scene: SceneName,
  codec: Codec,
  folder: string,
): Promise<void> {
  const files = [
    await still(pool, theme, scene),
    await video(pool, theme, scene, codec, INTRO_FPS, introMoments()),
    await video(pool, theme, scene, codec, LOOP_FPS, loopMoments()),
  ]
  await Promise.all(
    ["intros", "loops"].map((name) => mkdir(join(folder, name), { recursive: true })),
  )
  const names = filesOf(scene)
  await Promise.all(files.map((bytes, i) => Bun.write(join(folder, names[i]!), bytes)))
}
