import { filesOf, type SceneName } from "./paint/catalog"
import { save } from "./save"

/**
 * The name of the painter's version and of the release that holds its wallpapers. The build writes
 * it here.
 */
export function wallpapersTag(): string {
  const tag = process.env.WALLPAPERS_TAG
  if (!tag) throw new Error("WALLPAPERS_TAG is not set. Run the program with `bun run dev`.")
  return tag
}

/** The page of the GitHub release that holds the wallpapers. */
export const releaseUrl = (): string =>
  `https://github.com/davidbasilefilho/omarchy-flowpaper/releases/download/${wallpapersTag()}`

/**
 * Downloads an archive of wallpapers and puts the chosen ones in a theme's folder. Returns the
 * bytes downloaded.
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
      await save(folder, name, file)
    }),
  )
  return archive.length
}
