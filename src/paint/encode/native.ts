import { type Pointer, ptr, toArrayBuffer } from "bun:ffi"

/** The pictures of a video, all the same size, at a constant frame rate. */
export interface VideoFormat {
  width: number
  height: number
  fps: number
  /** Whether the pictures are BT.2020 with the PQ curve instead of BT.709. */
  hdr?: boolean
}

/**
 * The most light that a point and a whole picture of an HDR video have, in cd/m². White is 203, and
 * the painted edges go up to 1.6 times that. A strong color counts by its light, not by its
 * strongest channel, which can be higher: players fit the video into the screen by these numbers,
 * and higher ones would make them darken white.
 */
export const HDR_LIGHT = { brightest: 325, average: 203, darkest: 0.0001 }
/** The colors that BT.2020 can hold: x and y of its green, blue, red and white. */
export const BT2020_COLORS = [
  [0.17, 0.797],
  [0.131, 0.046],
  [0.708, 0.292],
  [0.3127, 0.329],
] as const

/** A finished stream: one sample per picture, in display order, ready for an MP4 file. */
export interface EncodedVideo {
  codec: "av1" | "vp9"
  format: VideoFormat
  samples: Uint8Array[]
}

/** Takes pictures one by one and returns the whole stream at the end. */
export interface VideoEncoder {
  /** Planar 4:2:0 samples in limited range: Y, then U, then V. */
  add(picture: Uint8Array | Uint16Array): void
  finish(): EncodedVideo
}

/** A NUL-terminated string for a C function. Keep the result alive for as long as C reads it. */
export const cString = (text: string): Uint8Array => new TextEncoder().encode(`${text}\0`)

/** The address of a buffer as the 64-bit integer a C struct field holds. */
export const address = (buffer: Uint8Array | Uint16Array | DataView): bigint => BigInt(ptr(buffer))

/** Turns an address that C wrote into a pointer. Every such cast in the project goes through here. */
export function pointer(from: bigint | number | undefined): Pointer {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a Pointer is a number with a brand
  return Number(from) as Pointer
}

/** Copies bytes that a C library owns, before it frees them. */
export const copyFrom = (from: Pointer, length: number): Uint8Array =>
  new Uint8Array(toArrayBuffer(from, 0, length)).slice()

/** Throws when a C function reports anything but success. */
export function check(call: string, status: number): void {
  if (status !== 0) throw new Error(`${call} failed (0x${(status >>> 0).toString(16)})`)
}
