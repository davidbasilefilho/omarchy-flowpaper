/** Red, green and blue, 0 to 1, gamma-encoded as in a CSS color. */
export type RGB = [number, number, number]

/** Reads a `#rrggbb` color. */
export function hex(color: string): RGB {
  const channel = (at: number) => Number.parseInt(color.slice(at, at + 2), 16) / 255
  return [channel(1), channel(3), channel(5)]
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
/** The gamma of sRGB carried on past black and white, for colors that only an HDR screen shows. */
const toFarGamma = (c: number) =>
  Math.sign(c) *
  (Math.abs(c) <= 0.0031308 ? Math.abs(c) * 12.92 : 1.055 * Math.abs(c) ** (1 / 2.4) - 0.055)
const toGamma = (c: number) => (c <= 0 ? 0 : c >= 1 ? 1 : toFarGamma(c))

function toOklab([r, g, b]: RGB): RGB {
  const [R, G, B] = [toLinear(r), toLinear(g), toLinear(b)]
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function oklabToLinear([L, a, b]: RGB): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

function fromOklab(c: RGB): RGB {
  const [r, g, b] = oklabToLinear(c)
  return [toGamma(r), toGamma(g), toGamma(b)]
}

/** Mix in OKLab, so blends between two theme colors stay clean instead of turning grey. */
export function mix(a: RGB, b: RGB, t: number): RGB {
  const [from, to] = [toOklab(a), toOklab(b)]
  const blend = (i: 0 | 1 | 2) => from[i] + (to[i] - from[i]) * t
  return fromOklab([blend(0), blend(1), blend(2)])
}

/** How different two colors look: about 0.02 is just noticeable, and black and white are 1 apart. */
export function difference(a: RGB, b: RGB): number {
  const [from, to] = [toOklab(a), toOklab(b)]
  return Math.hypot(from[0] - to[0], from[1] - to[1], from[2] - to[2])
}

/** Shift OKLab lightness, keeping the hue. */
export function lift(c: RGB, amount: number): RGB {
  const [L, a, b] = toOklab(c)
  return fromOklab([Math.min(1, Math.max(0, L + amount)), a, b])
}

/** How much light a color gives off, from 0 for black to 1 for white. */
export const brightness = ([r, g, b]: RGB): number =>
  0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)

/**
 * A color for an HDR screen: `vivid` times as strong and `bright` times as much light. It can lie
 * outside 0 to 1.
 */
export function intensify(c: RGB, vivid: number, bright = 1): RGB {
  const [L, a, b] = toOklab(c)
  const [red, green, blue] = oklabToLinear([L, a * vivid, b * vivid])
  return [toFarGamma(red * bright), toFarGamma(green * bright), toFarGamma(blue * bright)]
}

/**
 * Brings the lightness of a color closer to that of another, keeping `keep` of the way between
 * them. A vivid color loses strength only as far as a screen cannot show it that dark, so its hue
 * stays.
 */
export function dim(c: RGB, toward: RGB, keep: number): RGB {
  const [L, a, b] = toOklab(c)
  const [floor] = toOklab(toward)
  const light = floor + (L - floor) * keep
  let strength = 1
  while (strength > 0 && oklabToLinear([light, a * strength, b * strength]).some((v) => v < -1e-4))
    strength -= 0.02
  return fromOklab([light, a * strength, b * strength])
}

/**
 * Spreads a list of colors over `count` places, keeping its first and last. It mixes neighbors to
 * fill more places, and leaves colors out to fill fewer.
 */
export function resample(colors: RGB[], count: number): RGB[] {
  return Array.from({ length: count }, (_, i) => {
    const p = (i * (colors.length - 1)) / (count - 1)
    if (count <= colors.length) return colors[Math.round(p)]!
    const k = Math.min(colors.length - 2, Math.floor(p))
    return mix(colors[k]!, colors[k + 1]!, p - k)
  })
}

/** Number of colors in a {@link gradient} table: enough to read it without blending two entries. */
export const LUT_SIZE = 4096

/**
 * A gradient as a flat table of 0..255 floats, sampled in OKLab. With `vivid`, its colors are that
 * much stronger than sRGB has them, for HDR.
 */
export function gradient(stops: RGB[], vivid = 1): Float32Array {
  const lut = new Float32Array(LUT_SIZE * 3)
  for (let i = 0; i < LUT_SIZE; i++) {
    const p = (i / (LUT_SIZE - 1)) * (stops.length - 1)
    const k = Math.min(stops.length - 2, Math.floor(p))
    const f = p - k
    const mixed = mix(stops[k]!, stops[k + 1]!, f * f * (3 - 2 * f))
    const c = vivid === 1 ? mixed : intensify(mixed, vivid)
    for (let j = 0; j < 3; j++) lut[i * 3 + j] = c[j]! * 255
  }
  return lut
}
