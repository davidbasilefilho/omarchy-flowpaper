import { type Codec, codecs, filesOf } from "./catalog"
import { av1Encoder } from "./encode/av1"
import { webp } from "./encode/image"
import { mp4 } from "./encode/mp4"
import { vp9Encoder } from "./encode/vp9"
import type { Pool } from "./pool"
import type { Moment } from "./scenes"
import { INTRO_FPS, introMoments, LOOP_FPS, loopMoments, SETTLED } from "./timeline"
import type { Subject } from "./worker"

const STILL = { width: 3840, height: 2160 }
const VIDEO = { width: 2560, height: 1440 }

const ENCODERS = { av1: av1Encoder, vp9: vp9Encoder }

/** Paints the settled picture, as 8-bit RGB. */
export async function paintStill(
  pool: Pool,
  subject: Subject,
  { width, height } = STILL,
): Promise<Uint8Array> {
  const [pixels] = await pool.paint({
    ...subject,
    width,
    height,
    moment: SETTLED,
    formats: ["rgb"],
  })
  if (!(pixels instanceof Uint8Array)) throw new TypeError("A still has 8-bit samples")
  return pixels
}

/** Paints a sequence of moments once and encodes it as an MP4 video in every format. */
async function video(
  pool: Pool,
  subject: Subject,
  fps: number,
  moments: Moment[],
): Promise<Record<Codec, Uint8Array>> {
  const { width, height } = VIDEO
  const encoders = codecs.map((codec) => ENCODERS[codec]({ width, height, fps }))
  const formats = codecs.map((codec) => (codec === "av1" ? "yuv10" : "yuv8"))
  const jobs = moments.map((moment) => ({ ...subject, width, height, moment, formats }))
  for await (const pictures of pool.sequence(jobs))
    encoders.forEach((encoder, i) => encoder.add(pictures[i]!))
  const [av1, vp9] = encoders.map((encoder) => mp4(encoder.finish()))
  return { av1: av1!, vp9: vp9! }
}

/** Makes the files of one wallpaper, for each video format. The keys are their paths. */
export async function makeWallpaper(
  pool: Pool,
  subject: Subject,
): Promise<Record<Codec, Record<string, Uint8Array>>> {
  const picture = await webp(await paintStill(pool, subject), STILL.width, STILL.height)
  const intro = await video(pool, subject, INTRO_FPS, introMoments())
  const loop = await video(pool, subject, LOOP_FPS, loopMoments())
  const names = filesOf(subject.scene)
  const files = (codec: Codec) => ({
    [names[0]]: picture,
    [names[1]]: intro[codec],
    [names[2]]: loop[codec],
  })
  return { av1: files("av1"), vp9: files("vp9") }
}
