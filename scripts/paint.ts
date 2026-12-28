// Usage: bun scripts/paint.ts <theme> <folder> [style...]
// Paints the wallpapers of a theme on the processor, in a folder for each video format.
import { join } from "node:path"

import { codecs, isTheme, sceneNames } from "../src/paint/catalog"
import { createPool } from "../src/paint/pool"
import { downloadPalette } from "../src/paint/themes"
import { makeWallpaper } from "../src/paint/wallpaper"

const [theme = "", folder, ...styles] = process.argv.slice(2)
if (!isTheme(theme) || !folder) throw new Error("Name a theme and a folder")

const pool = createPool()
const palette = await downloadPalette(theme)
for (const scene of sceneNames.filter((name) => styles.length === 0 || styles.includes(name))) {
  const start = performance.now()
  const files = await makeWallpaper(pool, { theme, scene, palette })
  for (const [i, codec] of codecs.entries())
    for (const [name, data] of Object.entries(files[i]!))
      await Bun.write(join(folder, codec, name), data)
  console.log(`${theme} ${scene} (${((performance.now() - start) / 1000).toFixed(0)} s)`)
}
pool.close()
