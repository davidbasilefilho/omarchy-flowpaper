import { existsSync } from "node:fs"
import { copyFile, link, mkdir, readdir, rename, rm } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

import { wallpapersTag } from "./download"
import { save } from "./save"

/** Where the files painted on this computer are kept, in one folder per version of the painter. */
export const cacheFolder = (home: string = homedir()): string =>
  join(home, ".cache/omarchy-flowpaper")

/** Puts a file of the cache in another folder too. Both names share the same space on the disk. */
async function place(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true })
  const part = `${to}.part`
  await rm(part, { force: true })
  try {
    await link(from, part)
  } catch {
    // The two folders are on different disks.
    await copyFile(from, part)
  }
  await rename(part, to)
  // Renaming does nothing when both names already are the same file.
  await rm(part, { force: true })
}

/**
 * Puts painted files in a folder. They are painted only the first time: `subject` is everything
 * their look depends on, apart from the painter itself.
 */
export async function paintOnce(
  subject: unknown,
  folder: string,
  names: readonly string[],
  paint: () => Promise<Record<string, Uint8Array>>,
  home: string = homedir(),
): Promise<void> {
  const key = new Bun.CryptoHasher("sha256").update(JSON.stringify(subject)).digest("hex")
  const kept = join(cacheFolder(home), wallpapersTag(), key.slice(0, 16))
  if (!names.every((name) => existsSync(join(kept, name)))) {
    const files = await paint()
    for (const name of names) await save(kept, name, files[name]!)
  }
  for (const name of names) await place(join(kept, name), join(folder, name))
}

/** Deletes what older versions of the painter left in the cache. */
export async function forgetOldPaintings(home: string = homedir()): Promise<void> {
  const folder = cacheFolder(home)
  if (!existsSync(folder)) return
  const old = (await readdir(folder)).filter(
    (name) => name.startsWith("wallpapers-") && name !== wallpapersTag(),
  )
  await Promise.all(old.map((name) => rm(join(folder, name), { recursive: true })))
}
