import { type Codec, codecs, filesOf } from "./catalog"
import { av1Encoder, hasAv1Encoder } from "./encode/av1"
import { webp } from "./encode/image"
import { mp4 } from "./encode/mp4"
import { hasVp9Encoder, vp9Encoder } from "./encode/vp9"
import type { Pool } from "./pool"
import type { Moment } from "./scenes"
import { INTRO_FPS, introMoments, LOOP_FPS, loopMoments, SETTLED } from "./timeline"
import type { Subject } from "./worker"

const STILL = { width: 3840, height: 2160 }

/** How the videos of a wallpaper are made. */
export interface VideoFormat {
  width: number
  height: number
  /** Pictures per second of the opening. */
  introFps: number
  /** Whether they are for screens in HDR mode. Only AV1 can be. */
  hdr: boolean
}

/** What the wallpapers that people download have. */
export const ANY_SCREEN: VideoFormat = {
  width: 2560,
  height: 1440,
  introFps: INTRO_FPS,
  hdr: false,
}

const ENCODERS = { av1: av1Encoder, vp9: vp9Encoder }

/** Whether this computer has the library that makes videos in a format. */
export const canEncode = (codec: Codec): boolean =>
  codec === "av1" ? hasAv1Encoder() : hasVp9Encoder()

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

/** Paints a sequence of moments once and encodes it as an MP4 video in every wanted format. */
async function videos(
  pool: Pool,
  subject: Subject,
  wanted: readonly Codec[],
  fps: number,
  moments: Moment[],
  { width, height, hdr }: VideoFormat,
): Promise<Uint8Array[]> {
  if (hdr && wanted.some((codec) => codec !== "av1")) throw new Error("HDR videos are AV1")
  const encoders = wanted.map((codec) => ENCODERS[codec]({ width, height, fps, hdr }))
  const formats = wanted.map((codec) => (codec === "av1" ? "yuv10" : "yuv8"))
  // SVT-AV1 makes the last picture little more than a copy of the one before, which would stop the
  // motion for a moment. So it gets that picture twice, and the second one is left out.
  const jobs = [...moments, ...moments.slice(-1)].map((moment) => ({
    ...subject,
    hdr,
    width,
    height,
    moment,
    formats,
  }))
  for await (const pictures of pool.sequence(jobs))
    encoders.forEach((encoder, i) => encoder.add(pictures[i]!))
  return encoders.map((encoder) => {
    const video = encoder.finish()
    return mp4({ ...video, samples: video.samples.slice(0, moments.length) })
  })
}

/** Makes the opening of a wallpaper in every wanted video format. */
export const makeOpenings = (
  pool: Pool,
  subject: Subject,
  wanted: readonly Codec[],
  format: VideoFormat,
): Promise<Uint8Array[]> =>
  videos(pool, subject, wanted, format.introFps, introMoments(format.introFps), format)

/** Makes the files of one wallpaper, once for each wanted video format. The keys are their paths. */
export async function makeWallpaper(
  pool: Pool,
  subject: Subject,
  wanted: readonly Codec[] = codecs,
  format: VideoFormat = ANY_SCREEN,
): Promise<Record<string, Uint8Array>[]> {
  const picture = await webp(
    await paintStill(pool, { ...subject, hdr: format.hdr }),
    STILL.width,
    STILL.height,
  )
  const intros = await makeOpenings(pool, subject, wanted, format)
  const loops = await videos(pool, subject, wanted, LOOP_FPS, loopMoments(), format)
  const [still, intro, loop] = filesOf(subject.scene)
  return wanted.map((_, i) => ({ [still]: picture, [intro]: intros[i]!, [loop]: loops[i]! }))
}
