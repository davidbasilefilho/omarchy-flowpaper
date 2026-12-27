import { expect, test } from "bun:test"

import { sceneNames, themeNames } from "../src/paint/catalog"
import { difference, gradient } from "../src/paint/color"
import { colorsOf, compose } from "../src/paint/scenes"
import { style } from "../src/paint/themes"
import { introMoments, LOOP_SECONDS, loopMoments, SETTLED } from "../src/paint/timeline"
import { paintFloats } from "./canvas"
import { paletteToml } from "./palette"

const paint = (scene: (typeof sceneNames)[number], moment = SETTLED) => {
  const { look, background } = style("nord", scene, paletteToml())
  return paintFloats(160, 90, gradient(background), compose(scene, look, moment))
}

/** How far each edge gets from where it rests, at most, on its way through the loop. */
const reach = (scene: (typeof sceneNames)[number]) => {
  const { look } = style("nord", scene, paletteToml())
  const rest = compose(scene, look, SETTLED)
  return rest.map(({ curve }, i) => {
    let most = 0
    for (const moment of loopMoments(1)) {
      const moved = compose(scene, look, moment)[i]!.curve
      // Only the edge drifts. It comes first, before the corners that close the sheet.
      for (let k = 0; k < 520; k += 2)
        most = Math.max(most, Math.hypot(moved[k]! - curve[k]!, moved[k + 1]! - curve[k + 1]!))
    }
    return most
  })
}

const change = (a: Float32Array, b: Float32Array) =>
  a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) / a.length

test("every theme has colors for every scene", () => {
  expect(themeNames).toHaveLength(24)
  expect([...themeNames]).toEqual(themeNames.toSorted())
  expect(sceneNames).toHaveLength(11)
  for (const theme of themeNames) {
    for (const scene of sceneNames) {
      const { look } = style(theme, scene, paletteToml())
      const where = `${theme} ${scene}`
      expect(look.sheets, where).toHaveLength(colorsOf(scene))
      for (const color of look.sheets.flat()) expect(color, where).toBeWithin(0, 1.0001)
    }
  }
})

test("a theme without a design gets distinct colors from its own palette", () => {
  const numbered = ["#1d2021", "#cc241d", "#98971a", "#d79921", "#458588", "#b16286", "#689d6a"]
  const older = [
    'background = "#fbf1c7"',
    'foreground = "#3c3836"',
    ...numbered.map((color, i) => `color${i} = "${color}"`),
  ].join("\n")
  const grey = 'background = "#000000"\nforeground = "#ffffff"\naccent = "#808080"'
  for (const palette of [paletteToml(), paletteToml("light"), older, grey]) {
    const { look } = style(undefined, "folds", palette)
    expect(look.sheets).toHaveLength(6)
    for (const [i, color] of look.sheets.slice(1).entries())
      expect(difference(color, look.sheets[i]!)).toBeGreaterThan(0.04)
  }
  expect(style(undefined, "folds", older).look.light).toBe(true)
  expect(style(undefined, "folds", grey).look.light).toBe(false)
  expect(() => style(undefined, "folds", 'red = "#ff0000"')).toThrow("no background")
})

test("the sheets of a dark theme never glare", () => {
  for (const scene of sceneNames)
    for (const color of style("nord", scene, paletteToml()).look.sheets)
      expect(difference(color, [1, 1, 1]), scene).toBeGreaterThan(0.2)
})

test("every scene paints the whole canvas with colors in range", () => {
  for (const scene of sceneNames) {
    const pixels = paint(scene)
    expect(Math.min(...pixels), scene).toBeGreaterThan(0)
    expect(Math.max(...pixels), scene).toBeLessThanOrEqual(255)
  }
})

test("the loop starts on the still, and the opening and the loop end beside it", () => {
  for (const scene of sceneNames) {
    const still = paint(scene)
    const loop = loopMoments()
    expect(change(paint(scene, introMoments().at(-1)), still), scene).toBeWithin(0.001, 0.2)
    expect(change(paint(scene, loop[0]), still), scene).toBe(0)
    expect(change(paint(scene, loop.at(-1)), still), scene).toBeLessThan(0.3)
    expect(change(paint(scene, introMoments()[0]), still), scene).toBeGreaterThan(5)
  }
})

test("the opening goes on into the loop without a stop or a jump", () => {
  const intro = introMoments()
  // The loop shows its first picture one step of the opening after the last one.
  const [before, last, next] = [intro.at(-2)!, intro.at(-1)!, loopMoments()[0]!]
  expect(last.phase - before.phase).toBeCloseTo(1 / 60 / LOOP_SECONDS)
  expect(next.phase - last.phase).toBeCloseTo(1 / 60 / LOOP_SECONDS)
  for (const scene of sceneNames) {
    const { look } = style("nord", scene, paletteToml())
    const settled = compose(scene, look, { t: Infinity, phase: last.phase })
    expect(compose(scene, look, last), scene).toEqual(settled)
  }
})

test("every sheet of every scene drifts equally far", () => {
  const all = sceneNames.flatMap(reach)
  expect(Math.min(...all)).toBeGreaterThan(0.055)
  expect(Math.max(...all)).toBeLessThan(0.12)
})

test("no sheet shows before the opening", () => {
  for (const scene of sceneNames) {
    const empty = compose(scene, style("nord", scene, paletteToml()).look, { t: 0, phase: 0 })
    for (const [i, { curve }] of empty.entries()) {
      // A point in the middle of the picture lies outside a sheet that has yet to come in.
      for (const [x, y] of [
        [0.05, 0.05],
        [1.7, 0.05],
        [0.05, 0.95],
        [1.7, 0.95],
        [0.9, 0.5],
      ] as const) {
        let inside = false
        for (let a = 0, b = curve.length - 2; a < curve.length; b = a, a += 2)
          if (
            curve[a + 1]! > y !== curve[b + 1]! > y &&
            x <
              ((curve[b]! - curve[a]!) * (y - curve[a + 1]!)) / (curve[b + 1]! - curve[a + 1]!) +
                curve[a]!
          )
            inside = !inside
        expect(inside, `${scene} sheet ${i} at ${x}, ${y}`).toBe(false)
      }
    }
  }
})
