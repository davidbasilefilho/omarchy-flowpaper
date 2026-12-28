/** Pictures are painted in square cells of this many pixels. */
export const CELL = 8

/** The samples of a picture. */
export type Picture = Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>

/** A picture that is being written, one cell at a time. */
export interface Output {
  picture: Picture
  /**
   * Fills a cell whose colors change evenly. `above` and `below` are where its left corners are in
   * `corners`; the right ones follow them. Colors are red, green and blue, 0 to 255.
   */
  blend(x0: number, y0: number, corners: Float32Array, above: number, below: number): void
  /** Fills a cell with its own pixels, which it may change. */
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

// Video is planar 4:2:0 in limited range. BT.709 for SDR:
const luma = (r: number, g: number, b: number) => 16 + 0.182586 * r + 0.614231 * g + 0.062007 * b
const blueness = (r: number, g: number, b: number) =>
  128 - 0.100644 * r - 0.338572 * g + 0.439216 * b
const redness = (r: number, g: number, b: number) =>
  128 + 0.439216 * r - 0.398942 * g - 0.040274 * b

const BT709 = { luma, blueness, redness }

/** BT.2020, for HDR. */
const BT2020 = {
  luma: (r: number, g: number, b: number) => 16 + 0.225613 * r + 0.582282 * g + 0.050928 * b,
  blueness: (r: number, g: number, b: number) => 128 - 0.122655 * r - 0.31656 * g + 0.439216 * b,
  redness: (r: number, g: number, b: number) => 128 + 0.439216 * r - 0.40389 * g - 0.035326 * b,
}

/** The light of white in HDR video, and of the brightest color its curve can hold, in cd/m². */
const [WHITE, PQ_PEAK] = [203, 10_000]
/** The PQ curve: light, as a part of its peak, to a signal of 0 to 1. */
export const pq = (part: number): number => {
  const y = part ** 0.1593017578125
  return ((0.8359375 + 18.8515625 * y) / (1 + 18.6875 * y)) ** 78.84375
}

const STEPS = 4096
/** A function as a table of evenly spaced values, for 0 up to `end`. */
const tabulate = (end: number, value: (x: number) => number) =>
  Float64Array.from({ length: STEPS + 2 }, (_, i) => value((i / STEPS) * end))
/** The brightest painted color, as a multiple of white with gamma, and its light. */
const BRIGHTEST = 3
const lightOf = tabulate(BRIGHTEST, (c) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
)
const MOST_LIGHT = lightOf[STEPS]!
/** The signal, 0 to 255, for the fourth root of the light, where the curve is almost straight. */
const signalOf = tabulate(MOST_LIGHT ** 0.25, (root) => 255 * pq((root ** 4 * WHITE) / PQ_PEAK))

function light(color: number): number {
  const at = Math.min(STEPS, (Math.abs(color) / 255) * (STEPS / BRIGHTEST))
  const i = at | 0
  const value = lightOf[i]! + (lightOf[i + 1]! - lightOf[i]!) * (at - i)
  return color < 0 ? -value : value
}

function signal(amount: number): number {
  if (amount <= 0) return 0
  const at = Math.min(STEPS, Math.sqrt(Math.sqrt(amount / MOST_LIGHT)) * STEPS)
  const i = at | 0
  return signalOf[i]! + (signalOf[i + 1]! - signalOf[i]!) * (at - i)
}

/** Turns painted colors into BT.2020 colors with the PQ curve, 0 to 255, in place. */
export function toPq(colors: Float32Array): void {
  for (let i = 0; i < colors.length; i += 3) {
    const r = light(colors[i]!)
    const g = light(colors[i + 1]!)
    const b = light(colors[i + 2]!)
    colors[i] = signal(0.627404 * r + 0.329283 * g + 0.043313 * b)
    colors[i + 1] = signal(0.069097 * r + 0.91954 * g + 0.011362 * b)
    colors[i + 2] = signal(0.016391 * r + 0.088013 * g + 0.895595 * b)
  }
}

/**
 * Writes `count` samples of 10 bits that change evenly, two at a time. `pairs` is a view of the
 * picture as 32-bit numbers. Samples are whole numbers with 16 bits of fraction, so the first of a
 * pair only has to move down, and the second one is already where it belongs.
 */
function fill(pairs: Uint32Array, start: number, count: number, first: number, step: number): void {
  let value = (first * 65536) | 0
  const change = (step * 65536) | 0
  const end = (start + count) >> 1
  for (let i = start >> 1; i < end; i++) {
    pairs[i] = (value >>> 16) | ((value + change) & 0xffff0000)
    value = (value + 2 * change) | 0
  }
}

/**
 * 10-bit video. Its steps are fine enough to need no noise. Every sample is written, so `buffer`
 * can hold an older picture of the same size. For HDR, it is BT.2020 with the PQ curve.
 */
export function yuv10(
  width: number,
  height: number,
  buffer: ArrayBuffer = new ArrayBuffer(width * height * 3),
  hdr = false,
): Output {
  const { luma: toLuma, blueness: toBlueness, redness: toRedness } = hdr ? BT2020 : BT709
  const four = new Float32Array(12)
  const size = width * height
  const out = new Uint16Array(buffer)
  const pairs = new Uint32Array(out.buffer)
  const line = new Float64Array(12)
  return {
    picture: out,
    blend(x0, y0, corners, above, below) {
      const bottom = Math.min(height, y0 + CELL) - y0
      const right = Math.min(width, x0 + CELL) - x0
      // The conversion is linear, so it is enough to convert the corners. The PQ curve is not, but
      // over one cell it is as good as straight.
      for (let i = 0; i < 6; i++) {
        four[i] = corners[above + i]!
        four[i + 6] = corners[below + i]!
      }
      if (hdr) toPq(four)
      for (let i = 0; i < 4; i++) {
        const [r, g, b] = [four[i * 3]!, four[i * 3 + 1]!, four[i * 3 + 2]!]
        line[i] = 4 * toLuma(r, g, b) + 0.5
        line[i + 4] = 4 * toBlueness(r, g, b) + 0.5
        line[i + 8] = 4 * toRedness(r, g, b) + 0.5
      }
      for (let y = 0; y < bottom; y++) {
        const t = (y + 0.5) / CELL
        const left = line[0]! + (line[2]! - line[0]!) * t
        const step = (line[1]! + (line[3]! - line[1]!) * t - left) / CELL
        fill(pairs, (y0 + y) * width + x0, right, left + step / 2, step)
      }
      for (let plane = 0; plane < 2; plane++) {
        const from = 4 + plane * 4
        const [e, f, g, h] = [line[from]!, line[from + 1]!, line[from + 2]!, line[from + 3]!]
        const start = size + plane * (size / 4) + x0 / 2
        for (let y = 0; y < bottom; y += 2) {
          const t = (y + 1) / CELL
          const left = e + (g - e) * t
          const step = (f + (h - f) * t - left) / CELL
          fill(pairs, start + ((y0 + y) / 2) * (width / 2), right / 2, left + step, step * 2)
        }
      }
    },
    copy(x0, y0, cell) {
      if (hdr) toPq(cell)
      const bottom = Math.min(height, y0 + CELL) - y0
      const right = Math.min(width, x0 + CELL) - x0
      for (let y = 0; y < bottom; y++) {
        const to = (y0 + y) * width + x0
        for (let x = 0, from = y * CELL * 3; x < right; x++, from += 3)
          out[to + x] = 4 * toLuma(cell[from]!, cell[from + 1]!, cell[from + 2]!) + 0.5
      }
      for (let y = 0; y < bottom; y += 2) {
        const to = size + ((y0 + y) / 2) * (width / 2) + x0 / 2
        for (let x = 0; x < right; x += 2) {
          const i = (y * CELL + x) * 3
          const j = i + CELL * 3
          const r = (cell[i]! + cell[i + 3]! + cell[j]! + cell[j + 3]!) / 4
          const g = (cell[i + 1]! + cell[i + 4]! + cell[j + 1]! + cell[j + 4]!) / 4
          const b = (cell[i + 2]! + cell[i + 5]! + cell[j + 2]! + cell[j + 5]!) / 4
          out[to + x / 2] = 4 * toBlueness(r, g, b) + 0.5
          out[to + x / 2 + size / 4] = 4 * toRedness(r, g, b) + 0.5
        }
      }
    },
  }
}

/**
 * The noise in quarters of an 8-bit step, which are the steps of 10 bits, with half a step to
 * round. Each number holds the noise of two pixels.
 */
const grain = (() => {
  const quarters = Array.from(noise, (value) => Math.round(4 * GRAIN * value + 2))
  return Int32Array.from({ length: quarters.length / 2 }, (_, i) =>
    Math.trunc(quarters[i * 2]! + quarters[i * 2 + 1]! * 65536),
  )
})()

/** Turns two 10-bit samples into two bytes. */
const twoBytes = (pair: number) => {
  const wide = (pair >>> 2) & 0x00ff00ff
  return (wide | (wide >>> 8)) & 0xffff
}

/**
 * Turns 10-bit video into 8-bit video, with the noise of the still in its brightness. The width has
 * to be a multiple of 8. It works on four pixels at a time.
 */
export function toEightBits(
  picture: Picture,
  width: number,
  buffer: ArrayBuffer = new ArrayBuffer(picture.length),
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(buffer)
  const from = new Uint32Array(picture.buffer)
  const to = new Uint32Array(out.buffer)
  const brightness = from.length / 3
  const mask = NOISE / 2 - 1
  for (let start = 0, row = 0; start < brightness; start += width / 4, row = (row + 1) % NOISE) {
    const line = (row * NOISE) / 2
    for (let i = 0; i < width / 4; i++) {
      const at = (start + i) * 2
      const x = (i * 2) & mask
      to[start + i] =
        twoBytes(from[at]! + grain[line + x]!) |
        (twoBytes(from[at + 1]! + grain[line + x + 1]!) << 16)
    }
  }
  for (let i = brightness; i < to.length; i++)
    to[i] = twoBytes(from[i * 2]! + 0x00020002) | (twoBytes(from[i * 2 + 1]! + 0x00020002) << 16)
  return out
}
