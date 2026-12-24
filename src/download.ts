import { mkdir, rename } from "node:fs/promises"
import { dirname, join } from "node:path"

import { filesOf, type SceneName } from "./paint/catalog"

/** The page of the GitHub release that holds the wallpapers. The build writes its tag here. */
export function releaseUrl(): string {
  const tag = process.env.WALLPAPERS_TAG
  if (!tag) throw new Error("WALLPAPERS_TAG is not set. Run the program with `bun run dev`.")
  return `https://github.com/davidbasilefilho/omarchy-flowpaper/releases/download/${tag}`
}

/**
 * Downloads an archive of wallpapers and puts the chosen ones in a theme's folder. Each file gets
 * its name once it is complete, so Omarchy never sees half of one. Returns the bytes downloaded.
 */
export async function download(url: string, styles: SceneName[], folder: string): Promise<number> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const archive = await response.bytes()
  const files = await new Bun.Archive(archive).files()
  // Only names this program knows are written, whatever the archive holds.
  await Promise.all(
    styles.flatMap(filesOf).map(async (name) => {
      const file = files.get(name)
      if (!file) throw new Error(`${url} has no ${name}`)
      const path = join(folder, name)
      await mkdir(dirname(path), { recursive: true })
      await Bun.write(`${path}.part`, file)
      await rename(`${path}.part`, path)
    }),
  )
  return archive.length
}
