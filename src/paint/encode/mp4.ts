import { BT2020_COLORS, type EncodedVideo, HDR_LIGHT, type VideoFormat } from "./native"

type Part = Uint8Array | number[]

const u16 = (value: number) => [(value >>> 8) & 255, value & 255]
const u32 = (value: number) => [...u16(value >>> 16), ...u16(value & 0xffff)]
const zeros = (count: number) => new Uint8Array(count)
const ascii = (text: string) => new TextEncoder().encode(text)

function join(parts: Part[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

function box(type: string, ...parts: Part[]): Uint8Array {
  const body = join(parts)
  return join([u32(body.length + 8), ascii(type), body])
}

/** A box that starts with a version and flags. */
const fullBox = (type: string, flags: number, ...parts: Part[]) => box(type, u32(flags), ...parts)

/** The identity matrix every movie and track header carries. */
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32)

const OBU_SEQUENCE_HEADER = 1
const OBU_TEMPORAL_DELIMITER = 2

/** Splits an AV1 sample into its units ("OBUs"), each with its header. */
function obus(sample: Uint8Array): { type: number; payload: Uint8Array; whole: Uint8Array }[] {
  const units = []
  let at = 0
  while (at < sample.length) {
    const start = at
    const header = sample[at++]!
    if (header & 4) at++
    if (!(header & 2)) throw new Error("AV1: a unit without a size")
    let size = 0
    for (let shift = 0; ; shift += 7) {
      const byte = sample[at++]!
      size += (byte & 127) * 2 ** shift
      if (!(byte & 128)) break
    }
    const payload = sample.subarray(at, at + size)
    at += size
    units.push({ type: (header >> 3) & 15, payload, whole: sample.subarray(start, at) })
  }
  return units
}

/** An MP4 file already says where each picture starts, so the stream's own markers have to go. */
const withoutDelimiters = (sample: Uint8Array) =>
  join(
    obus(sample)
      .filter((unit) => unit.type !== OBU_TEMPORAL_DELIMITER)
      .map((unit) => unit.whole),
  )

/** `av1C`: what a decoder has to know before the first picture. */
function av1Configuration(first: Uint8Array, { width, height }: VideoFormat): Uint8Array {
  const sequence = obus(first).find((unit) => unit.type === OBU_SEQUENCE_HEADER)
  if (!sequence) throw new Error("AV1: the first picture has no sequence header")
  let bit = 0
  const take = (count: number) => {
    let value = 0
    for (let i = 0; i < count; i++, bit++)
      value = value * 2 + ((sequence.payload[bit >> 3]! >> (7 - (bit & 7))) & 1)
    return value
  }
  const profile = take(3)
  const [, reduced, timing] = [take(1), take(1), take(1)]
  if (profile !== 0 || reduced || timing) throw new Error("AV1: an unexpected sequence header")
  const delay = take(1)
  take(5 + 12)
  const level = take(5)
  const tier = level > 7 ? take(1) : 0
  if (delay && take(1)) take(4)
  const [across, down] = [take(4) + 1, take(4) + 1]
  const size = `${take(across) + 1}x${take(down) + 1}`
  // Some graphics cards round the size up and leave lines without a picture.
  if (size !== `${width}x${height}`) throw new Error(`AV1: ${size}, and not ${width}x${height}`)
  const [tenBit, chroma420] = [0x40, 0x0c]
  return box("av1C", [0x81, level, (tier << 7) | tenBit | chroma420, 0], sequence.whole)
}

/** `vpcC`: profile 0, level 5.1, 8 bits, 4:2:0, BT.709 in limited range. */
const vp9Configuration = () => fullBox("vpcC", 1 << 24, [0, 51, (8 << 4) | (1 << 1), 1, 1, 1, 0, 0])

/** Which colors the samples stand for, and for HDR also how much light the video holds at most. */
function colors(hdr: boolean): Uint8Array {
  const [primaries, curve, matrix] = hdr ? [9, 16, 9] : [1, 1, 1]
  const kind = box("colr", ascii("nclx"), u16(primaries), u16(curve), u16(matrix), [0])
  if (!hdr) return kind
  const { brightest, average, darkest } = HDR_LIGHT
  return join([
    kind,
    box(
      "mdcv",
      BT2020_COLORS.flat().flatMap((value) => u16(Math.round(value * 50_000))),
      u32(brightest * 10_000),
      u32(darkest * 10_000),
    ),
    box("clli", u16(brightest), u16(average)),
  ])
}

/** Puts a stream in an MP4 file that a player can start before it has read the whole file. */
export function mp4({ codec, format, samples }: EncodedVideo): Uint8Array {
  const first = samples[0]
  if (!first) throw new Error("A video needs at least one picture")
  const { width, height, fps, hdr = false } = format
  const data = codec === "av1" ? samples.map(withoutDelimiters) : samples
  const count = data.length
  const milliseconds = Math.round((count * 1000) / fps)
  const configuration = codec === "av1" ? av1Configuration(first, format) : vp9Configuration()

  const entry = box(
    codec === "av1" ? "av01" : "vp09",
    zeros(6),
    u16(1),
    zeros(16),
    u16(width),
    u16(height),
    u32(0x480000),
    u32(0x480000),
    u32(0),
    u16(1),
    zeros(32),
    u16(24),
    u16(0xffff),
    configuration,
    colors(hdr),
  )

  /** The headers, with every picture in one run of bytes that starts at `offset`. */
  const headers = (offset: number) =>
    box(
      "moov",
      fullBox(
        "mvhd",
        0,
        zeros(8),
        u32(1000),
        u32(milliseconds),
        u32(0x10000),
        u16(0x100),
        zeros(10),
        MATRIX,
        zeros(24),
        u32(2),
      ),
      box(
        "trak",
        fullBox(
          "tkhd",
          3,
          zeros(8),
          u32(1),
          zeros(4),
          u32(milliseconds),
          zeros(16),
          MATRIX,
          u32(width * 0x10000),
          u32(height * 0x10000),
        ),
        box(
          "mdia",
          fullBox("mdhd", 0, zeros(8), u32(fps), u32(count), u16(0x55c4), zeros(2)),
          fullBox("hdlr", 0, zeros(4), ascii("vide"), zeros(12), ascii("video\0")),
          box(
            "minf",
            fullBox("vmhd", 1, zeros(8)),
            box("dinf", fullBox("dref", 0, u32(1), fullBox("url ", 1))),
            box(
              "stbl",
              fullBox("stsd", 0, u32(1), entry),
              fullBox("stts", 0, u32(1), u32(count), u32(1)),
              fullBox("stss", 0, u32(1), u32(1)),
              fullBox("stsc", 0, u32(1), u32(1), u32(count), u32(1)),
              fullBox("stsz", 0, u32(0), u32(count), ...data.map((sample) => u32(sample.length))),
              fullBox("stco", 0, u32(1), u32(offset)),
            ),
          ),
        ),
      ),
    )

  const type = box(
    "ftyp",
    ascii("isom"),
    u32(512),
    ascii(codec === "av1" ? "isomav01" : "isomiso2"),
  )
  const offset = type.length + headers(0).length + 8
  return join([type, headers(offset), box("mdat", ...data)])
}
