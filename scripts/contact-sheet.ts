// Usage: bun scripts/contact-sheet.ts <file.webp> [theme...]
// Paints every wallpaper small, one row per theme and one column per scene, on one picture.
import { webp } from "../src/encode/image"
import { createPool } from "../src/pool"
import { sceneNames, themeNames } from "../src/themes"
import { SETTLED } from "../src/timeline"

const TILE = { width: 320, height: 180 }
const GAP = 6

const [file, ...named] = process.argv.slice(2)
if (!file) throw new Error("Name the file to write")
const themes = named.length > 0 ? named : themeNames
const width = sceneNames.length * (TILE.width + GAP) + GAP
const height = themes.length * (TILE.height + GAP) + GAP
const sheet = new Uint8Array(width * height * 3).fill(24)

const pool = createPool()
await Promise.all(
  themes.flatMap((theme, row) =>
    sceneNames.map(async (scene, column) => {
      const tile = await pool.paint({ theme, scene, ...TILE, moment: SETTLED, format: "rgb" })
      const left = GAP + column * (TILE.width + GAP)
      const top = GAP + row * (TILE.height + GAP)
      for (let y = 0; y < TILE.height; y++) {
        const line = tile.subarray(y * TILE.width * 3, (y + 1) * TILE.width * 3)
        sheet.set(line, ((top + y) * width + left) * 3)
      }
    }),
  ),
)
pool.close()
await Bun.write(file, await webp(sheet, width, height, 88))
