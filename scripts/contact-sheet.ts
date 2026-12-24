// Usage: bun scripts/contact-sheet.ts <file.webp> [theme...]
// Paints every wallpaper small, one row per theme and one column per scene, on one picture.
import { isTheme, sceneNames, themeNames } from "../src/paint/catalog"
import { webp } from "../src/paint/encode/image"
import { createPool } from "../src/paint/pool"
import { downloadPalette } from "../src/paint/themes"
import { paintStill } from "../src/paint/wallpaper"

const TILE = { width: 320, height: 180 }
const GAP = 6

const [file, ...named] = process.argv.slice(2)
if (!file) throw new Error("Name the file to write")
const themes = named.length > 0 ? named.filter(isTheme) : themeNames
const width = sceneNames.length * (TILE.width + GAP) + GAP
const height = themes.length * (TILE.height + GAP) + GAP
const sheet = new Uint8Array(width * height * 3).fill(24)

const pool = createPool()
await Promise.all(
  themes.map(async (theme, row) => {
    const palette = await downloadPalette(theme)
    const tiles = sceneNames.map((scene) => paintStill(pool, { theme, scene, palette }, TILE))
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
