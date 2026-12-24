// Prints the tag of the release that holds the wallpapers. It names the content of src/paint in the
// current commit, so the wallpapers are painted again only when the code that paints them changes.
import { $ } from "bun"

/** The tag of the release that holds what the committed src/paint paints. */
export async function wallpapersTag(): Promise<string> {
  const tree = await $`git rev-parse HEAD:src/paint`.cwd(`${import.meta.dir}/..`).text()
  return `wallpapers-${tree.slice(0, 12)}`
}

if (import.meta.main) console.log(await wallpapersTag())
