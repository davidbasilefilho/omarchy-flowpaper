import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { inflateSync } from "node:zlib"

import { hasAv1Encoder } from "../src/encode/av1"
import { chooseCodec, type Codec, encoderFor } from "../src/encode/codec"
import { webp } from "../src/encode/image"
import { mp4 } from "../src/encode/mp4"
import { hasVp9Encoder } from "../src/encode/vp9"
import { toYuv } from "../src/pixels"

const WIDTH = 256
const HEIGHT = 144
const FRAMES = 24

/** A gradient that slides to the right. */
const picture = (frame: number) => {
  const pixels = new Float32Array(WIDTH * HEIGHT * 3)
  for (let i = 0; i < WIDTH * HEIGHT; i++)
    pixels.set([((i % WIDTH) + frame) * 0.8, 90, 160 - (i % WIDTH) * 0.5], i * 3)
  return pixels
}

const encode = (codec: Codec) => {
  const encoder = encoderFor(codec, { width: WIDTH, height: HEIGHT, fps: 30 })
  for (let i = 0; i < FRAMES; i++)
    encoder.add(toYuv(picture(i), WIDTH, HEIGHT, codec === "av1" ? 10 : 8))
  return encoder.finish()
}

// CI sets this where the libraries must be there, so that a missing one fails instead of skipping.
const required = Boolean(process.env.REQUIRE_ENCODERS)
const available: Record<Codec, boolean> = {
  av1: required || hasAv1Encoder(),
  vp9: required || hasVp9Encoder(),
}
const canDecode = required || (Bun.which("ffmpeg") !== null && Bun.which("ffprobe") !== null)

for (const codec of ["av1", "vp9"] as const) {
  test.skipIf(!available[codec])(`${codec} gives one sample per picture`, () => {
    const { samples } = encode(codec)
    expect(samples).toHaveLength(FRAMES)
    for (const sample of samples) expect(sample.length).toBeGreaterThan(0)
  })

  test.skipIf(!available[codec] || !canDecode)(
    `${codec} plays back what went in`,
    async () => {
      const folder = await mkdtemp(join(tmpdir(), "flowpaper-"))
      const file = join(folder, "video.mp4")
      try {
        await Bun.write(file, mp4(encode(codec)))
        const probe = Bun.spawnSync([
          "ffprobe",
          "-v",
          "error",
          "-count_frames",
          "-of",
          "json",
          "-show_streams",
          file,
        ])
        expect(JSON.parse(probe.stdout.toString())).toMatchObject({
          streams: [
            {
              codec_name: codec,
              width: WIDTH,
              height: HEIGHT,
              pix_fmt: codec === "av1" ? "yuv420p10le" : "yuv420p",
              color_range: "tv",
              color_space: "bt709",
              r_frame_rate: "30/1",
              nb_read_frames: String(FRAMES),
            },
          ],
        })
        const decoded = Bun.spawnSync([
          "ffmpeg",
          "-v",
          "error",
          "-i",
          file,
          "-f",
          "rawvideo",
          "-pix_fmt",
          "yuv420p10le",
          "-",
        ])
        expect(decoded.stderr.toString()).toBe("")
        const got = new Uint16Array(new Uint8Array(decoded.stdout).buffer)
        const size = WIDTH * HEIGHT * 1.5
        for (const frame of [0, FRAMES - 1]) {
          const want = toYuv(picture(frame), WIDTH, HEIGHT, 10)
          let off = 0
          for (let i = 0; i < size; i++) off += Math.abs(got[frame * size + i]! - want[i]!)
          expect(off / size, `picture ${frame}`).toBeLessThan(8)
        }
      } finally {
        await rm(folder, { recursive: true })
      }
    },
    30_000,
  )
}

test("the wrong sample size is refused", () => {
  if (available.av1)
    expect(() =>
      encoderFor("av1", { width: 64, height: 64, fps: 30 }).add(new Uint8Array(1)),
    ).toThrow("10-bit")
  if (available.vp9)
    expect(() =>
      encoderFor("vp9", { width: 64, height: 64, fps: 30 }).add(new Uint16Array(1)),
    ).toThrow("8-bit")
})

const pick = (encodes: Codec[], decodes: Codec[]) =>
  chooseCodec({
    encode: (codec) => encodes.includes(codec),
    decode: (codec) => decodes.includes(codec),
  })

test("AV1 comes first, and VP9 takes over when the computer needs it", () => {
  expect(pick(["av1", "vp9"], ["av1", "vp9"])).toBe("av1")
  expect(pick(["av1", "vp9"], ["vp9"])).toBe("vp9")
  expect(pick(["av1", "vp9"], [])).toBe("av1")
  expect(pick(["vp9"], ["av1", "vp9"])).toBe("vp9")
  expect(() => pick([], ["av1"])).toThrow("No video encoder")
})

test("a video needs a picture", () => {
  const format = { width: 64, height: 64, fps: 30 }
  expect(() => mp4({ codec: "vp9", format, samples: [] })).toThrow("at least one picture")
})

test("a still keeps its size, orientation and colors", async () => {
  // An odd width, because the rows of the file in between are padded.
  const [width, height] = [33, 20]
  const pixels = new Uint8Array(width * height * 3)
  for (let i = 0; i < width * height; i++)
    pixels.set(i < (width * height) / 2 ? [250, 20, 20] : [20, 20, 250], i * 3)
  const image = new Bun.Image(await webp(pixels, width, height))
  expect(await image.metadata()).toMatchObject({ width, height, format: "webp" })
  // The first row of a PNG that is one pixel wide holds its color as it is, after one filter byte.
  const png = await image.resize(1, 2, { filter: "nearest" }).png({ compressionLevel: 0 }).bytes()
  const data = Buffer.from(png)
  const start = data.indexOf("IDAT")
  const row = inflateSync(data.subarray(start + 4, start + 4 + data.readUInt32BE(start - 4)))
  expect(row[1]).toBeGreaterThan(200)
  expect(row[3]).toBeLessThan(60)
})
