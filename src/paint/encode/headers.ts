import type { VideoFormat } from "./native"

/** Writes numbers bit by bit, the highest bit first. */
function bits() {
  const all: number[] = []
  const put = (count: number, value: number) => {
    for (let i = count - 1; i >= 0; i--) all.push((value >> i) & 1)
  }
  /** The bytes, closed with a one and zeros as AV1 wants it. */
  const bytes = () => {
    put(1, 1)
    while (all.length % 8 !== 0) all.push(0)
    return Uint8Array.from({ length: all.length / 8 }, (_, i) =>
      all.slice(i * 8, i * 8 + 8).reduce((byte, bit) => byte * 2 + bit, 0),
    )
  }
  return { put, bytes }
}

const [SEQUENCE_HEADER, FRAME_HEADER] = [1, 3]

/** Puts the type and the length in front of a unit. All of them are shorter than 128 bytes. */
const unit = (type: number, payload: Uint8Array) =>
  Uint8Array.from([(type << 3) | 2, payload.length, ...payload])

/** Bits of the counter that orders the pictures. */
export const ORDER_BITS = 8

/** The levels of AV1: the most pixels in a picture and in a second, and the number of the level. */
const LEVELS = [
  [2_359_296, 70_778_880, 8],
  [2_359_296, 141_557_760, 9],
  [8_912_896, 267_386_880, 12],
  [8_912_896, 534_773_760, 13],
  [8_912_896, 1_069_547_520, 14],
] as const

/** The lowest level of AV1 that has room for a video. */
export function levelOf({ width, height, fps }: VideoFormat): number {
  const size = width * height
  const level = LEVELS.find(([picture, second]) => size <= picture && size * fps <= second)
  if (!level) throw new Error(`${width}x${height} at ${fps} is too much for AV1 on this card`)
  return level[2]
}

const lengthOf = (value: number) => 32 - Math.clz32(value)

/** What stays the same in the whole stream: 10 bits, and none of the tools that a card may lack. */
export function sequenceHeader(format: VideoFormat): Uint8Array {
  const { width, height, hdr = false } = format
  const { put, bytes } = bits()
  // Profile 0, and neither a single picture, times, delays nor layers.
  put(3, 0)
  put(1 + 1 + 1 + 1 + 5 + 12, 0)
  const level = levelOf(format)
  put(5, level)
  if (level > 7) put(1, 0)
  const [across, down] = [lengthOf(width - 1), lengthOf(height - 1)]
  put(4, across - 1)
  put(4, down - 1)
  put(across, width - 1)
  put(down, height - 1)
  // No picture numbers, large blocks, intra filters, compound modes, warping or dual filter.
  put(1 + 1 + 1 + 1 + 1 + 1 + 1 + 1, 0)
  put(1, 1)
  // No weighted distances, motion from older pictures or screen content.
  put(1 + 1 + 1 + 1, 0)
  put(3, ORDER_BITS - 1)
  // No scaling, CDEF or restoration.
  put(1 + 1 + 1, 0)
  // 10 bits in color, and which colors they are.
  put(1, 1)
  put(1, 0)
  put(1, 1)
  for (const value of hdr ? [9, 16, 9] : [1, 1, 1]) put(8, value)
  // Limited range, no word on where the color samples lie, one set of color steps, no film grain.
  put(1 + 2 + 1 + 1, 0)
  return unit(SEQUENCE_HEADER, bytes())
}

/** The place where a picture is kept for the next one. Two take turns. */
export const slotOf = (index: number): number => index % 2

/**
 * The header of one picture. The first one stands alone, and each other one builds on the last.
 * `quality` is the step of its samples, 1 to 255.
 */
export function frameHeader(index: number, quality: number): Uint8Array {
  const { put, bytes } = bits()
  const first = index === 0
  // A new picture that is shown at once.
  put(1, 0)
  put(2, first ? 0 : 1)
  put(1, 1)
  if (!first) put(1, 0)
  // Learns as it goes, and has the size of the stream.
  put(1 + 1, 0)
  put(ORDER_BITS, index % 2 ** ORDER_BITS)
  if (first) put(1, 0)
  else {
    put(3, 0)
    put(8, 1 << slotOf(index))
    put(1, 0)
    for (let i = 0; i < 7; i++) put(3, slotOf(index - 1))
    // The same size, quarter pixels, the regular filter and plain motion.
    put(1 + 1 + 1 + 2 + 1, 0)
  }
  put(1, 0)
  // One tile.
  put(1, 1)
  put(1 + 1, 0)
  put(8, quality)
  // The same step for the colors, and no matrices, segments or changes inside a picture.
  put(1 + 1 + 1 + 1 + 1 + 1, 0)
  // The filter against blocks is off: at this quality there are none, and it would blur the edges.
  put(6 + 6 + 3 + 1, 0)
  put(1, 1)
  if (!first) put(1, 0)
  put(1, 0)
  if (!first) put(7, 0)
  return unit(FRAME_HEADER, bytes())
}
