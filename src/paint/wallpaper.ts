import { type Codec, codecs, filesOf } from "./catalog"
import { av1Encoder, hasAv1Encoder } from "./encode/av1"
import { webp } from "./encode/image"
import { mp4 } from "./encode/mp4"
import type { VideoEncoder, VideoFormat as EncoderFormat } from "./encode/native"
import { hasVp9Encoder, vp9Encoder } from "./encode/vp9"
import type { Pool } from "./pool"
import type { Moment } from "./scenes"
import { INTRO_FPS, introMoments, LOOP_FPS, loopMoments, SETTLED } from "./timeline"
import type { Subject } from "./worker"

/** How the videos of a wallpaper are made. */
export interface VideoFormat {
  width: number
  height: number
  /** The size of the still, which has no moving picture to keep up with. */
  still: { width: number; height: number }
  /** Pictures per second of the opening. */
  introFps: number
  /** Whether they are for screens in HDR mode. Only AV1 can be. */
  hdr: boolean
}

/** For a computer whose screens are unknown. */
export const ANY_SCREEN: VideoFormat = {
  width: 2560,
  height: 1440,
  still: { width: 3840, height: 2160 },
  introFps: INTRO_FPS,
  hdr: false,
}

/** What starts an encoder for each video format. */
export type Encoders = Record<Codec, (format: EncoderFormat) => VideoEncoder>

/** The encoders that run on the processor. */
export const PROCESSOR: Encoders = { av1: av1Encoder, vp9: vp9Encoder }

/** Whether this computer has the library that makes videos in a format on the processor. */
export const canEncode = (codec: Codec): boolean =>
  codec === "av1" ? hasAv1Encoder() : hasVp9Encoder()

/** Paints the settled picture, as 8-bit RGB. */
export async function paintStill(
  pool: Pool,
  subject: Subject,
  { width, height }: VideoFormat["still"],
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
  start: Encoders,
): Promise<Uint8Array[]> {
  if (hdr && wanted.some((codec) => codec !== "av1")) throw new Error("HDR videos are AV1")
  const encoders = wanted.map((codec) => start[codec]({ width, height, fps, hdr }))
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

/** Makes the file of the settled picture, as large as the screen. */
export async function makeStill(
  pool: Pool,
  subject: Subject,
  { still, hdr }: VideoFormat,
): Promise<Uint8Array> {
  const { width, height } = still
  return webp(await paintStill(pool, { ...subject, hdr }, still), width, height)
}

/** Makes the files of one wallpaper, once for each wanted video format. The keys are their paths. */
export async function makeWallpaper(
  pool: Pool,
  subject: Subject,
  wanted: readonly Codec[] = codecs,
  format: VideoFormat = ANY_SCREEN,
  start: Encoders = PROCESSOR,
): Promise<Record<string, Uint8Array>[]> {
  const picture = await makeStill(pool, subject, format)
  const { introFps } = format
  const intros = await videos(
    pool,
    subject,
    wanted,
    introFps,
    introMoments(introFps),
    format,
    start,
  )
  const loops = await videos(pool, subject, wanted, LOOP_FPS, loopMoments(), format, start)
  const [still, intro, loop] = filesOf(subject.scene)
  return wanted.map((_, i) => ({ [still]: picture, [intro]: intros[i]!, [loop]: loops[i]! }))
}
