// Prints the version of the painter. It names the content of src/paint in the current commit, so
// wallpapers are painted again only when the code that paints them changes.
import { $ } from "bun"

/** The version of the committed src/paint. */
export async function painterVersion(): Promise<string> {
  const tree = await $`git rev-parse HEAD:src/paint`.cwd(`${import.meta.dir}/..`).text()
  return `wallpapers-${tree.slice(0, 12)}`
}

if (import.meta.main) console.log(await painterVersion())
