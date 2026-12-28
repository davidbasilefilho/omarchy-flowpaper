const FILE_HEADER = 14
const INFO_HEADER = 40

/** Wraps 8-bit RGB pixels in the simplest image file there is, since `Bun.Image` only reads files. */
function bitmap(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const offset = FILE_HEADER + INFO_HEADER
  const stride = Math.ceil((width * 3) / 4) * 4
  const out = new Uint8Array(offset + stride * height)
  const header = new DataView(out.buffer)
  header.setUint16(0, 0x424d)
  header.setUint32(2, out.length, true)
  header.setUint32(10, offset, true)
  header.setUint32(14, INFO_HEADER, true)
  header.setInt32(18, width, true)
  header.setInt32(22, height, true)
  header.setUint16(26, 1, true)
  header.setUint16(28, 24, true)
  for (let y = 0; y < height; y++) {
    // Rows run from the bottom up and pixels are stored as blue, green, red.
    let to = offset + (height - 1 - y) * stride
    let from = y * width * 3
    for (let x = 0; x < width; x++, from += 3, to += 3) {
      out[to] = pixels[from + 2]!
      out[to + 1] = pixels[from + 1]!
      out[to + 2] = pixels[from]!
    }
  }
  return out
}

/**
 * Encodes 8-bit RGB pixels as WebP. Without a quality it keeps every pixel: anything less removes
 * the noise that hides the steps of a gradient.
 */
export const webp = (
  pixels: Uint8Array,
  width: number,
  height: number,
  quality?: number,
): Promise<Uint8Array> =>
  new Bun.Image(bitmap(pixels, width, height))
    .webp(quality === undefined ? { lossless: true } : { quality })
    .bytes()
