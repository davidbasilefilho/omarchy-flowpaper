/** Side of the noise tile. */
const NOISE = 256
/** How far the noise moves a pixel, in steps of an 8-bit color. */
const GRAIN = 1.5

/**
 * High-passed noise: hides the bands of an 8-bit gradient without a visible pattern. It does not
 * change over time, so it adds little to a video.
 */
const noise = (() => {
  let s = 0x9e3779b9
  const white = new Float32Array(NOISE * NOISE).map(() => {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d)
    s = Math.imul(s ^ (s >>> 12), 0x297a2d39) ^ 0x5bd1e995
    return ((s ^ (s >>> 15)) >>> 0) / 2 ** 32 - 0.5
  })
  const at = (x: number, y: number) => white[((y + NOISE) % NOISE) * NOISE + ((x + NOISE) % NOISE)]!
  return white.map((v, i) => {
    const x = i % NOISE,
      y = (i / NOISE) | 0
    return v - 0.25 * (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1))
  })
})()

/** 8-bit RGB with noise, for still pictures. */
export function toRgb(
  pixels: Float32Array,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8ClampedArray(pixels.length)
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 3) {
      const n = noise[(y % NOISE) * NOISE + (x % NOISE)]! * GRAIN
      out[i] = pixels[i]! + n
      out[i + 1] = pixels[i + 1]! + n
      out[i + 2] = pixels[i + 2]! + n
    }
  }
  return new Uint8Array(out.buffer)
}

/**
 * Planar 4:2:0 in BT.709 limited range, for video. Ten bits need no noise; eight bits get the same
 * noise as the still, in the brightness only.
 */
export function toYuv(
  pixels: Float32Array,
  width: number,
  height: number,
  depth: 8 | 10,
): Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer> {
  const luma = width * height,
    chroma = luma / 4,
    scale = depth === 10 ? 4 : 1
  const out = depth === 10 ? new Uint16Array(luma * 1.5) : new Uint8Array(luma * 1.5)
  const grain = depth === 10 ? 0 : GRAIN
  for (let y = 0, i = 0, o = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++, o += 3) {
      const n = grain * noise[(y % NOISE) * NOISE + (x % NOISE)]!
      out[i] =
        scale *
          (16 + 0.182586 * pixels[o]! + 0.614231 * pixels[o + 1]! + 0.062007 * pixels[o + 2]! + n) +
        0.5
    }
  }
  for (let y = 0, i = luma; y < height; y += 2) {
    for (let x = 0; x < width; x += 2, i++) {
      const a = (y * width + x) * 3,
        b = a + width * 3
      const red = pixels[a]! + pixels[a + 3]! + pixels[b]! + pixels[b + 3]!
      const green = pixels[a + 1]! + pixels[a + 4]! + pixels[b + 1]! + pixels[b + 4]!
      const blue = pixels[a + 2]! + pixels[a + 5]! + pixels[b + 2]! + pixels[b + 5]!
      out[i] = scale * (128 + (-0.100644 * red - 0.338572 * green + 0.439216 * blue) / 4) + 0.5
      out[i + chroma] =
        scale * (128 + (0.439216 * red - 0.398942 * green - 0.040274 * blue) / 4) + 0.5
    }
  }
  return out
}
