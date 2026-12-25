// Usage: bun scripts/paint.ts <theme> <folder> [style...]
// Paints the wallpapers of a theme and packs them for the release, one archive per video format.
import { mkdir } from "node:fs/promises"
import { join } from "node:path"

import { archiveOf, codecs, isTheme, sceneNames } from "../src/paint/catalog"
import { createPool } from "../src/paint/pool"
import { downloadPalette } from "../src/paint/themes"
import { makeWallpaper } from "../src/paint/wallpaper"

const [theme = "", folder, ...styles] = process.argv.slice(2)
if (!isTheme(theme) || !folder) throw new Error("Name a theme and a folder")

const pool = createPool()
const palette = await downloadPalette(theme)
const archives: Record<string, Record<string, Uint8Array>> = {}
for (const scene of sceneNames.filter((name) => styles.length === 0 || styles.includes(name))) {
  const start = performance.now()
  const files = await makeWallpaper(pool, { theme, scene, palette })
  for (const [i, codec] of codecs.entries()) archives[codec] = { ...archives[codec], ...files[i] }
  console.log(`${theme} ${scene} (${((performance.now() - start) / 1000).toFixed(0)} s)`)
}
pool.close()

await mkdir(folder, { recursive: true })
for (const codec of codecs) {
  const packed = await new Bun.Archive(archives[codec]!).bytes()
  await Bun.write(join(folder, archiveOf(theme, codec)), packed)
  console.log(`${archiveOf(theme, codec)} (${(packed.length / 1e6).toFixed(1)} MB)`)
}
