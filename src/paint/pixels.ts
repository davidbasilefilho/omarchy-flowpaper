/** Pictures are painted in square cells of this many pixels. */
export const CELL = 8

/** A picture that is being written, one cell at a time. */
export interface Output {
  picture: Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>
  /**
   * Fills a cell whose colors change evenly. `above` and `below` are where its left corners are in
   * `corners`; the right ones follow them. Colors are red, green and blue, 0 to 255.
   */
  blend(x0: number, y0: number, corners: Float32Array, above: number, below: number): void
  /** Fills a cell with its own pixels. */
  copy(x0: number, y0: number, cell: Float32Array): void
}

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
export function rgb(width: number, height: number): Output {
  const picture = new Uint8Array(width * height * 3)
  const out = new Uint8ClampedArray(picture.buffer)
  return {
    picture,
    blend(x0, y0, corners, above, below) {
      const bottom = Math.min(height, y0 + CELL) - y0
      const right = Math.min(width, x0 + CELL) - x0
      for (let channel = 0; channel < 3; channel++) {
        const a = corners[above + channel]!
        const b = corners[above + channel + 3]!
        const c = corners[below + channel]!
        const d = corners[below + channel + 3]!
        for (let y = 0; y < bottom; y++) {
          const t = (y + 0.5) / CELL
          const left = a + (c - a) * t
          const step = (b + (d - b) * t - left) / CELL
          const grain = ((y0 + y) % NOISE) * NOISE
          let to = ((y0 + y) * width + x0) * 3 + channel
          for (let x = 0; x < right; x++, to += 3)
            out[to] = left + step * (x + 0.5) + GRAIN * noise[grain + ((x0 + x) % NOISE)]!
        }
      }
    },
    copy(x0, y0, cell) {
      const bottom = Math.min(height, y0 + CELL) - y0
      const right = Math.min(width, x0 + CELL) - x0
      for (let y = 0; y < bottom; y++) {
        let from = y * CELL * 3
        let to = ((y0 + y) * width + x0) * 3
        for (let x = 0; x < right; x++, from += 3, to += 3) {
          const n = GRAIN * noise[((y0 + y) % NOISE) * NOISE + ((x0 + x) % NOISE)]!
          out[to] = cell[from]! + n
          out[to + 1] = cell[from + 1]! + n
          out[to + 2] = cell[from + 2]! + n
        }
      }
    },
  }
}

// Video is planar 4:2:0 in BT.709 limited range.
const luma = (r: number, g: number, b: number) => 16 + 0.182586 * r + 0.614231 * g + 0.062007 * b
const blueness = (r: number, g: number, b: number) =>
  128 - 0.100644 * r - 0.338572 * g + 0.439216 * b
const redness = (r: number, g: number, b: number) =>
  128 + 0.439216 * r - 0.398942 * g - 0.040274 * b

/** 8-bit video, with the noise of the still in its brightness. */
export function yuv8(width: number, height: number): Output {
  const size = width * height
  const out = new Uint8Array(size * 1.5)
  const line = new Float64Array(12)
  return {
    picture: out,
    blend(x0, y0, corners, above, below) {
      const bottom = Math.min(height, y0 + CELL) - y0
      const right = Math.min(width, x0 + CELL) - x0
      // The conversion is linear, so it is enough to convert the corners.
      for (let i = 0; i < 4; i++) {
        const from = (i < 2 ? above : below) + (i % 2) * 3
        const [r, g, b] = [corners[from]!, corners[from + 1]!, corners[from + 2]!]
        line[i] = luma(r, g, b) + 0.5
        line[i + 4] = blueness(r, g, b) + 0.5
        line[i + 8] = redness(r, g, b) + 0.5
      }
      const [a, b, c, d] = [line[0]!, line[1]!, line[2]!, line[3]!]
      for (let y = 0; y < bottom; y++) {
        const t = (y + 0.5) / CELL
        const left = a + (c - a) * t
        const step = (b + (d - b) * t - left) / CELL
        const to = (y0 + y) * width + x0
        const grain = ((y0 + y) % NOISE) * NOISE + (x0 % NOISE)
        for (let x = 0; x < right; x++)
          out[to + x] = left + step * (x + 0.5) + GRAIN * noise[grain + x]!
      }
      for (let plane = 0; plane < 2; plane++) {
        const from = 4 + plane * 4
        const [e, f, g, h] = [line[from]!, line[from + 1]!, line[from + 2]!, line[from + 3]!]
        const start = size + plane * (size / 4) + x0 / 2
        for (let y = 0; y < bottom; y += 2) {
          const t = (y + 1) / CELL
          const left = e + (g - e) * t
          const step = (f + (h - f) * t - left) / CELL
          const to = start + ((y0 + y) / 2) * (width / 2)
          for (let x = 0; x < right; x += 2) out[to + x / 2] = left + step * (x + 1)
        }
      }
    },
    copy(x0, y0, cell) {
      const bottom = Math.min(height, y0 + CELL) - y0
      const right = Math.min(width, x0 + CELL) - x0
      for (let y = 0; y < bottom; y++) {
        const to = (y0 + y) * width + x0
        const grain = ((y0 + y) % NOISE) * NOISE + (x0 % NOISE)
        for (let x = 0, from = y * CELL * 3; x < right; x++, from += 3)
          out[to + x] =
            luma(cell[from]!, cell[from + 1]!, cell[from + 2]!) + GRAIN * noise[grain + x]! + 0.5
      }
      for (let y = 0; y < bottom; y += 2) {
        const to = size + ((y0 + y) / 2) * (width / 2) + x0 / 2
        for (let x = 0; x < right; x += 2) {
          const i = (y * CELL + x) * 3
          const j = i + CELL * 3
          const r = (cell[i]! + cell[i + 3]! + cell[j]! + cell[j + 3]!) / 4
          const g = (cell[i + 1]! + cell[i + 4]! + cell[j + 1]! + cell[j + 4]!) / 4
          const b = (cell[i + 2]! + cell[i + 5]! + cell[j + 2]! + cell[j + 5]!) / 4
          out[to + x / 2] = blueness(r, g, b) + 0.5
          out[to + x / 2 + size / 4] = redness(r, g, b) + 0.5
        }
      }
    },
  }
}

/** 10-bit video. Its steps are fine enough to need no noise. */
export function yuv10(width: number, height: number): Output {
  const size = width * height
  const out = new Uint16Array(size * 1.5)
  const line = new Float64Array(12)
  return {
    picture: out,
    blend(x0, y0, corners, above, below) {
      const bottom = Math.min(height, y0 + CELL) - y0
      const right = Math.min(width, x0 + CELL) - x0
      // The conversion is linear, so it is enough to convert the corners.
      for (let i = 0; i < 4; i++) {
        const from = (i < 2 ? above : below) + (i % 2) * 3
        const [r, g, b] = [corners[from]!, corners[from + 1]!, corners[from + 2]!]
        line[i] = 4 * luma(r, g, b) + 0.5
        line[i + 4] = 4 * blueness(r, g, b) + 0.5
        line[i + 8] = 4 * redness(r, g, b) + 0.5
      }
      const [a, b, c, d] = [line[0]!, line[1]!, line[2]!, line[3]!]
      for (let y = 0; y < bottom; y++) {
        const t = (y + 0.5) / CELL
        const left = a + (c - a) * t
        const step = (b + (d - b) * t - left) / CELL
        const to = (y0 + y) * width + x0
        for (let x = 0; x < right; x++) out[to + x] = left + step * (x + 0.5)
      }
      for (let plane = 0; plane < 2; plane++) {
        const from = 4 + plane * 4
        const [e, f, g, h] = [line[from]!, line[from + 1]!, line[from + 2]!, line[from + 3]!]
        const start = size + plane * (size / 4) + x0 / 2
        for (let y = 0; y < bottom; y += 2) {
          const t = (y + 1) / CELL
          const left = e + (g - e) * t
          const step = (f + (h - f) * t - left) / CELL
          const to = start + ((y0 + y) / 2) * (width / 2)
          for (let x = 0; x < right; x += 2) out[to + x / 2] = left + step * (x + 1)
        }
      }
    },
    copy(x0, y0, cell) {
      const bottom = Math.min(height, y0 + CELL) - y0
      const right = Math.min(width, x0 + CELL) - x0
      for (let y = 0; y < bottom; y++) {
        const to = (y0 + y) * width + x0
        for (let x = 0, from = y * CELL * 3; x < right; x++, from += 3)
          out[to + x] = 4 * luma(cell[from]!, cell[from + 1]!, cell[from + 2]!) + 0.5
      }
      for (let y = 0; y < bottom; y += 2) {
        const to = size + ((y0 + y) / 2) * (width / 2) + x0 / 2
        for (let x = 0; x < right; x += 2) {
          const i = (y * CELL + x) * 3
          const j = i + CELL * 3
          const r = (cell[i]! + cell[i + 3]! + cell[j]! + cell[j + 3]!) / 4
          const g = (cell[i + 1]! + cell[i + 4]! + cell[j + 1]! + cell[j + 4]!) / 4
          const b = (cell[i + 2]! + cell[i + 5]! + cell[j + 2]! + cell[j + 5]!) / 4
          out[to + x / 2] = 4 * blueness(r, g, b) + 0.5
          out[to + x / 2 + size / 4] = 4 * redness(r, g, b) + 0.5
        }
      }
    },
  }
}
