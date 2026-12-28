import { ptr, read } from "bun:ffi"

import { frameHeader, levelOf, ORDER_BITS, sequenceHeader, slotOf } from "./headers"
import { check, copyFrom, pointer, type VideoEncoder, type VideoFormat } from "./native"
import { writeP010 } from "./p010"
import { type Card, graphicsCards, openCard } from "./va"

/** `VAProfileAV1Profile0`, and the two ways a card can encode: `VAEntrypointEncSlice` and `…LP`. */
const PROFILE = 32
const ENTRY_POINTS = [6, 8]
/**
 * What it has to offer: 10 bits (`VAConfigAttribRTFormat`), a fixed quality
 * (`VAConfigAttribRateControl`) and headers from this program (`VAConfigAttribEncPackedHeaders`).
 */
const ATTRIBUTES = [
  [0, 0x100],
  [5, 0x10],
  [10, 0x3],
] as const
const UNSUPPORTED = 0x80000000
/** `VA_RT_FORMAT_YUV420_10`, `VA_FOURCC_P010`, `VA_INVALID_SURFACE` and `VA_PROGRESSIVE`. */
const TEN_BITS = 0x100
const P010 = 0x30313050
const NO_SURFACE = 0xffffffff
const PROGRESSIVE = 1

/** The types of the buffers that describe a picture, from va.h. */
const BUFFER = { coded: 21, sequence: 22, picture: 23, tiles: 24, header: 25, headerData: 26 }
/** `VAImage` in va.h. */
const IMAGE = { size: 120, buffer: 52, pitches: 68, offsets: 80 }
/** `VAEncSequenceParameterBufferAV1` in va_enc_av1.h. */
const SEQUENCE = { size: 88, level: 1, keyDistance: 4, distance: 8, tools: 16, orderBits: 20 }
/** `VAEncPictureParameterBufferAV1` in va_enc_av1.h. */
const PICTURE = {
  size: 1032,
  width: 0,
  height: 2,
  result: 4,
  coded: 8,
  references: 12,
  referenceIndex: 44,
  primary: 52,
  order: 53,
  refresh: 54,
  search: 56,
  flags: 64,
  quality: 88,
  modes: 100,
  tileColumns: 260,
  tileWidths: 264,
  tileHeights: 390,
  tileHeader: 960,
}

/**
 * The step of the samples, from 1 to 255. A flat color shows every flaw, so this asks for more than
 * a film needs. The files stay small, because little changes from one picture to the next.
 */
const QUALITY = 5

/** How a card encodes 10-bit AV1 with a fixed quality, or nothing when it cannot. */
function entryPoint({ va, display }: Card): number | undefined {
  const found = new Int32Array(va.vaMaxNumEntrypoints(display))
  const count = new Int32Array(1)
  if (va.vaQueryConfigEntrypoints(display, PROFILE, ptr(found), ptr(count)) !== 0) return undefined
  return ENTRY_POINTS.filter((entry) => found.subarray(0, count[0]).includes(entry)).find(
    (entry) => {
      const attributes = Uint32Array.from(ATTRIBUTES.flatMap(([type]) => [type, 0]))
      const status = va.vaGetConfigAttributes(
        display,
        PROFILE,
        entry,
        ptr(attributes),
        ATTRIBUTES.length,
      )
      return (
        status === 0 &&
        ATTRIBUTES.every(([, wanted], i) => {
          const value = attributes[i * 2 + 1]!
          return value !== UNSUPPORTED && (value & wanted) === wanted
        })
      )
    },
  )
}

/** The first card that encodes AV1, and how. The caller closes it. */
function findCard(): { card: Card; entry: number } | undefined {
  for (const device of graphicsCards()) {
    try {
      const card = openCard(device)
      const entry = entryPoint(card)
      if (entry !== undefined) return { card, entry }
      card.close()
    } catch {
      // Not a card that this can use, or no VA-API on this computer.
    }
  }
  return undefined
}

/** Whether a graphics card of this computer encodes the AV1 that {@link vaapiEncoder} asks for. */
export function hasVaapiEncoder(): boolean {
  const found = findCard()
  found?.card.close()
  return found !== undefined
}

/**
 * Encodes 10-bit AV1 on the graphics card through VA-API, called in this process. It throws when
 * the card or its driver refuses.
 */
export function vaapiEncoder(format: VideoFormat): VideoEncoder {
  const found = findCard()
  if (!found) throw new Error("No graphics card here encodes AV1")
  const { card, entry } = found
  const { va, display } = card
  const { width, height, fps } = format
  const luma = width * height
  /** Calls the driver, and lets go of the card when it refuses. */
  const must = (call: string, status: number) => {
    if (status !== 0) card.close()
    check(call, status)
  }
  const id = new Uint32Array(1)

  const settings = Uint32Array.from(ATTRIBUTES.flat())
  must(
    "vaCreateConfig",
    va.vaCreateConfig(display, PROFILE, entry, ptr(settings), ATTRIBUTES.length, ptr(id)),
  )
  const configuration = id[0]!
  // The picture to encode, and the last two results, which take turns.
  const surfaces = new Uint32Array(3)
  must(
    "vaCreateSurfaces",
    va.vaCreateSurfaces(display, TEN_BITS, width, height, ptr(surfaces), 3, null, 0),
  )
  const [source, ...results] = surfaces
  must(
    "vaCreateContext",
    va.vaCreateContext(
      display,
      configuration,
      width,
      height,
      PROGRESSIVE,
      ptr(surfaces),
      3,
      ptr(id),
    ),
  )
  const context = id[0]!

  const image = new DataView(new ArrayBuffer(IMAGE.size))
  const kind = Uint32Array.from([P010, 1, 24, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  must("vaCreateImage", va.vaCreateImage(display, ptr(kind), width, height, ptr(image)))
  const imageBuffer = image.getUint32(IMAGE.buffer, true)
  const rows = {
    pitch: image.getUint32(IMAGE.pitches, true),
    colorPitch: image.getUint32(IMAGE.pitches + 4, true),
    start: image.getUint32(IMAGE.offsets, true),
    colorStart: image.getUint32(IMAGE.offsets + 4, true),
  }

  function buffer(type: number, size: number, data: DataView | Uint8Array | null): number {
    const from = data ? ptr(data) : null
    must("vaCreateBuffer", va.vaCreateBuffer(display, context, type, size, 1, from, ptr(id)))
    return id[0]!
  }
  /** Maps a buffer of the driver, and gives its address to `use`. */
  function mapped<T>(which: number, use: (at: ReturnType<typeof pointer>) => T): T {
    const at = new BigUint64Array(1)
    must("vaMapBuffer", va.vaMapBuffer(display, which, ptr(at)))
    try {
      return use(pointer(at[0]))
    } finally {
      va.vaUnmapBuffer(display, which)
    }
  }
  const coded = buffer(BUFFER.coded, luma * 3, null)

  /** Copies a picture to the card. */
  function upload(picture: Uint16Array): void {
    mapped(imageBuffer, (at) => writeP010(picture, width, height, at, rows))
    const status = va.vaPutImage(
      display,
      source!,
      image.getUint32(0, true),
      0,
      0,
      width,
      height,
      0,
      0,
      width,
      height,
    )
    must("vaPutImage", status)
  }

  function sequence(): DataView {
    const out = new DataView(new ArrayBuffer(SEQUENCE.size))
    out.setUint8(SEQUENCE.level, levelOf(format))
    out.setUint32(SEQUENCE.keyDistance, 0x7fffffff, true)
    out.setUint32(SEQUENCE.distance, 1, true)
    // The order of the pictures, 10 bits, and colors at half the size.
    out.setUint32(SEQUENCE.tools, (1 << 8) | (2 << 14) | (1 << 17) | (1 << 18), true)
    out.setUint8(SEQUENCE.orderBits, ORDER_BITS - 1)
    return out
  }

  function description(index: number): DataView {
    const out = new DataView(new ArrayBuffer(PICTURE.size))
    const first = index === 0
    out.setUint16(PICTURE.width, width - 1, true)
    out.setUint16(PICTURE.height, height - 1, true)
    out.setUint32(PICTURE.result, results[slotOf(index)]!, true)
    out.setUint32(PICTURE.coded, coded, true)
    for (let i = 0; i < 8; i++) out.setUint32(PICTURE.references + i * 4, NO_SURFACE, true)
    if (first) {
      out.setUint8(PICTURE.primary, 7)
      out.setUint8(PICTURE.refresh, 0xff)
      // A picture of its own, which nothing before it can harm.
      out.setUint32(PICTURE.flags, 1 << 2, true)
    } else {
      const last = slotOf(index - 1)
      out.setUint32(PICTURE.references + last * 4, results[last]!, true)
      for (let i = 0; i < 7; i++) out.setUint8(PICTURE.referenceIndex + i, last)
      out.setUint8(PICTURE.refresh, 1 << slotOf(index))
      out.setUint32(PICTURE.search, 1, true)
      out.setUint32(PICTURE.flags, 1, true)
    }
    out.setUint8(PICTURE.order, index % 2 ** ORDER_BITS)
    out.setUint8(PICTURE.quality, QUALITY)
    // Transforms of every size.
    out.setUint32(PICTURE.modes, 2 << 7, true)
    out.setUint8(PICTURE.tileColumns, 1)
    out.setUint8(PICTURE.tileColumns + 1, 1)
    out.setUint16(PICTURE.tileWidths, Math.ceil(width / 64) - 1, true)
    out.setUint16(PICTURE.tileHeights, Math.ceil(height / 64) - 1, true)
    out.setUint8(PICTURE.tileHeader, 1 << 1)
    return out
  }

  /** The bytes of a finished picture, which the driver may leave in several pieces. */
  function take(): Uint8Array {
    return mapped(coded, (start) => {
      const parts: Uint8Array[] = []
      for (let at = Number(start); at !== 0; at = Number(read.u64(pointer(at), 24)))
        parts.push(copyFrom(pointer(read.ptr(pointer(at), 16)), read.u32(pointer(at), 0)))
      return Buffer.concat(parts)
    })
  }

  const samples: Uint8Array[] = []
  return {
    add(picture) {
      if (!(picture instanceof Uint16Array)) throw new Error("AV1 pictures have 10-bit samples")
      const index = samples.length
      upload(picture)
      /** A header that the driver puts in the stream, with a few words about it. */
      const packed = (type: number, header: Uint8Array) => {
        const about = Uint32Array.from([type, header.length * 8, 0, 0, 0, 0, 0])
        return [
          buffer(BUFFER.header, about.byteLength, new DataView(about.buffer)),
          buffer(BUFFER.headerData, header.length, header),
        ]
      }
      const parts = Uint32Array.from([
        ...(index === 0 ? [buffer(BUFFER.sequence, SEQUENCE.size, sequence())] : []),
        buffer(BUFFER.picture, PICTURE.size, description(index)),
        ...(index === 0 ? packed(1, sequenceHeader(format)) : []),
        ...packed(2, frameHeader(index, QUALITY)),
        buffer(BUFFER.tiles, 20, new Uint8Array(20)),
      ])
      must("vaBeginPicture", va.vaBeginPicture(display, context, source!))
      must("vaRenderPicture", va.vaRenderPicture(display, context, ptr(parts), parts.length))
      must("vaEndPicture", va.vaEndPicture(display, context))
      must("vaSyncSurface", va.vaSyncSurface(display, source!))
      for (const part of parts) va.vaDestroyBuffer(display, part)
      samples.push(take())
    },
    finish() {
      card.close()
      return { codec: "av1", format: { ...format, fps }, samples }
    },
  }
}
