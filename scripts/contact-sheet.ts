// Usage: bun scripts/contact-sheet.ts <file.webp> [theme...]
// Paints every wallpaper small, one row per theme and one column per scene, on one picture.
import { isTheme, sceneNames, themeNames } from "../src/paint/catalog"
import { webp } from "../src/paint/encode/image"
import { createPool } from "../src/paint/pool"
import { downloadPalette } from "../src/paint/themes"
import { paintStill } from "../src/paint/wallpaper"

const TILE = { width: 320, height: 180 }
const GAP = 6
/**
 * Tiles are painted this much larger and then made smaller, because thin strips break up when they
 * are painted small.
 */
const SCALE = 4

const [file, ...named] = process.argv.slice(2)
if (!file) throw new Error("Name the file to write")
const themes = named.length > 0 ? named.filter(isTheme) : themeNames
const width = sceneNames.length * (TILE.width + GAP) + GAP
const height = themes.length * (TILE.height + GAP) + GAP
const sheet = new Uint8Array(width * height * 3).fill(24)

/** Makes a picture `SCALE` times smaller, each pixel the average of those it covers. */
function shrink(large: Uint8Array): Uint8Array {
  const small = new Uint8Array(TILE.width * TILE.height * 3)
  const stride = TILE.width * SCALE * 3
  for (let i = 0; i < small.length; i++) {
    const y = Math.floor(i / (TILE.width * 3)) * SCALE
    const x = Math.floor((i % (TILE.width * 3)) / 3) * SCALE
    let sum = 0
    for (let row = 0; row < SCALE; row++)
      for (let column = 0; column < SCALE; column++)
        sum += large[(y + row) * stride + (x + column) * 3 + (i % 3)]!
    small[i] = Math.round(sum / SCALE ** 2)
  }
  return small
}

const large = { width: TILE.width * SCALE, height: TILE.height * SCALE }
const pool = createPool()
await Promise.all(
  themes.map(async (theme, row) => {
    const palette = await downloadPalette(theme)
    const tiles = sceneNames.map(async (scene) =>
      shrink(await paintStill(pool, { theme, scene, palette }, large)),
    )
    for (const [column, tile] of (await Promise.all(tiles)).entries()) {
      const left = GAP + column * (TILE.width + GAP)
      const top = GAP + row * (TILE.height + GAP)
      for (let y = 0; y < TILE.height; y++) {
        const line = tile.subarray(y * TILE.width * 3, (y + 1) * TILE.width * 3)
        sheet.set(line, ((top + y) * width + left) * 3)
      }
    }
  }),
)
pool.close()
await Bun.write(file, await webp(sheet, width, height, 88))
