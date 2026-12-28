import { type Pointer, toArrayBuffer } from "bun:ffi"

/** Where the rows of a picture are in the memory of a graphics card, in bytes. */
export interface Rows {
  /** From one row to the next. The brightness and the colors can differ. */
  pitch: number
  colorPitch: number
  /** The first row of the brightness and of the colors. */
  start: number
  colorStart: number
}

/**
 * Copies a planar 10-bit picture into the memory of a graphics card, in the format cards take:
 * brightness first, then both colors in turns, each sample at the top of 16 bits.
 */
export function writeP010(
  picture: Uint16Array,
  width: number,
  height: number,
  to: Pointer,
  { pitch, colorPitch, start, colorStart }: Rows,
): void {
  const from = new Uint32Array(picture.buffer, picture.byteOffset, picture.length / 2)
  const out = new Uint32Array(toArrayBuffer(to, 0, colorStart + (colorPitch * height) / 2))
  const half = width / 2
  for (let y = 0; y < height; y++) {
    const [read, write] = [y * half, (start + y * pitch) / 4]
    for (let x = 0; x < half; x++) out[write + x] = (from[read + x]! << 6) & 0xffc0ffc0
  }
  const size = width * height
  const blue = picture.subarray(size, (size * 5) / 4)
  const red = picture.subarray((size * 5) / 4)
  for (let y = 0; y < height / 2; y++) {
    const [read, write] = [y * half, (colorStart + y * colorPitch) / 4]
    for (let x = 0; x < half; x++) out[write + x] = (blue[read + x]! << 6) | (red[read + x]! << 22)
  }
}
