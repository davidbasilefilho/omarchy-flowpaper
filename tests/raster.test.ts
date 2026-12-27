import { expect, test } from "bun:test"

import { gradient } from "../src/paint/color"
import { rgb, toEightBits, yuv10 } from "../src/paint/pixels"
import type { Layer } from "../src/paint/raster"
import { paintFloats, write } from "./canvas"

const WIDTH = 160
const HEIGHT = 80
const BLACK = gradient([
  [0, 0, 0],
  [0, 0, 0],
])

const sheet = (curve: number[], over: Partial<Layer> = {}): Layer => ({
  curve: Float64Array.from(curve),
  closed: true,
  lut: gradient([
    [1, 0, 0],
    [1, 0, 0],
  ]),
  g0: 0,
  gd: 0,
  gx: 0,
  gy: 0,
  alpha: 1,
  light: [255, 255, 255],
  shadow: 0,
  shadowReach: 0.1,
  glow: 0,
  glowDepth: 0,
  rim: 0,
  ...over,
})
const paint = (layers: Layer[]) => paintFloats(WIDTH, HEIGHT, BLACK, layers)
const red = (pixels: Float32Array, x: number, y: number) => pixels[(y * WIDTH + x) * 3]!

const SQUARE = [0.5, 0.25, 1.5, 0.25, 1.5, 0.75, 0.5, 0.75]

test("a closed sheet covers its inside, in either direction", () => {
  const backwards = [0.5, 0.75, 1.5, 0.75, 1.5, 0.25, 0.5, 0.25]
  for (const curve of [SQUARE, backwards]) {
    const pixels = paint([sheet(curve)])
    expect(red(pixels, 80, 40)).toBeCloseTo(255)
    expect(red(pixels, 10, 40)).toBe(0)
    expect(red(pixels, 80, 5)).toBe(0)
  }
})

test("an open sheet lies on the right of its curve", () => {
  const pixels = paint([sheet([-1, 0.5, 3, 0.5], { closed: false })])
  expect(red(pixels, 80, 70)).toBeCloseTo(255)
  expect(red(pixels, 80, 10)).toBe(0)
})

test("a shadow darkens only what is below and near", () => {
  const white = gradient([
    [1, 1, 1],
    [1, 1, 1],
  ])
  const below = sheet([-1, -1, 4, -1, 4, 4, -1, 4], { lut: white })
  const pixels = paint([below, sheet(SQUARE, { shadow: 0.5 })])
  expect(red(pixels, 38, 40)).toBeLessThan(230)
  expect(red(pixels, 5, 40)).toBeCloseTo(255)
})

test("a transparent sheet lets the one below through", () => {
  const pixels = paint([sheet(SQUARE, { alpha: 0.5 })])
  expect(red(pixels, 80, 40)).toBeCloseTo(127.5)
})

test("video samples stay in the limited range", () => {
  for (const [value, luma] of [
    [0, 16],
    [255, 235],
  ] as const) {
    const pixels = new Float32Array(8 * 8 * 3).fill(value)
    const ten = write(yuv10(8, 8), pixels, 8, 8)
    expect(ten).toHaveLength(96)
    expect(ten[0]).toBeWithin(luma * 4 - 1, luma * 4 + 2)
    expect(ten[64]).toBe(512)
    const eight = toEightBits(ten, 8)
    expect(eight[0]).toBeWithin(luma - 2, luma + 3)
    expect(eight[64]).toBe(128)
  }
})

test("noise never wraps around at the ends of the range", () => {
  for (const value of [0, 255]) {
    const pixels = write(rgb(16, 16), new Float32Array(16 * 16 * 3).fill(value), 16, 16)
    for (const channel of pixels) expect(Math.abs(channel - value)).toBeLessThan(4)
  }
})
