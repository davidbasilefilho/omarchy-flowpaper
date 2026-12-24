import { expect, test } from "bun:test"

import { gradient, lightness } from "../src/color"
import { render } from "../src/raster"
import { compose } from "../src/scenes"
import { sceneNames, style, themeNames } from "../src/themes"
import { introMoments, LOOP_SECONDS, loopMoments, SETTLED } from "../src/timeline"
import { paletteToml } from "./palette"

const paint = (scene: (typeof sceneNames)[number], moment = SETTLED) => {
  const { look, background } = style("nord", scene, paletteToml())
  const canvas = new Float32Array(160 * 90 * 3)
  return render(canvas, 160, 90, gradient(background), compose(scene, look, moment))
}

const difference = (a: Float32Array, b: Float32Array) =>
  a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) / a.length

test("every theme has colors for every scene", () => {
  expect(themeNames).toHaveLength(24)
  expect(sceneNames).toEqual(["bloom", "curves", "dunes", "orbits", "ribbons", "shell", "silk"])
  for (const theme of themeNames) {
    for (const scene of sceneNames) {
      const { look } = style(theme, scene, paletteToml())
      const where = `${theme} ${scene}`
      if (scene === "curves") expect(look.sheets.length, where).toBe(10)
      else expect(look.sheets.length, where).toBeWithin(5, 8)
      for (const color of look.sheets.flat()) expect(color, where).toBeWithin(0, 1.0001)
    }
  }
})

test("a ramp that ends in the dark keeps its bright center in the scenes that have one", () => {
  const dunes = style("gruvbox", "dunes", paletteToml()).look.sheets
  const bloom = style("gruvbox", "bloom", paletteToml()).look.sheets
  expect(lightness(bloom.at(-1)!)).toBeGreaterThan(lightness(dunes.at(-1)!) + 0.1)
})

test("an unknown theme is refused", () => {
  expect(() => style("missing", "bloom", paletteToml())).toThrow("No design")
})

test("every scene paints the whole canvas with colors in range", () => {
  for (const scene of sceneNames) {
    const pixels = paint(scene)
    expect(Math.min(...pixels), scene).toBeGreaterThan(0)
    expect(Math.max(...pixels), scene).toBeLessThanOrEqual(255)
  }
})

test("the opening ends on the still, and the loop starts and ends beside it", () => {
  for (const scene of sceneNames) {
    const still = paint(scene)
    const loop = loopMoments()
    expect(difference(paint(scene, introMoments().at(-1)), still), scene).toBe(0)
    expect(difference(paint(scene, loop[0]), still), scene).toBe(0)
    expect(difference(paint(scene, loop.at(-1)), still), scene).toBeLessThan(0.2)
    expect(difference(paint(scene, introMoments()[0]), still), scene).toBeGreaterThan(5)
  }
})

test("the opening arrives at the speed of the loop", () => {
  const intro = introMoments()
  const [before, last] = [intro.at(-2)!, intro.at(-1)!]
  expect(last.phase - before.phase).toBeCloseTo(1 / 60 / LOOP_SECONDS)
})
