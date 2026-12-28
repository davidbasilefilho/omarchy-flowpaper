import { existsSync } from "node:fs"
import { copyFile, link, mkdir, readdir, rename, rm } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

import { save } from "./save"

/** The version of the painter, which the build writes here. A new one paints everything again. */
export function painterVersion(): string {
  const version = process.env.PAINTER_VERSION
  if (!version) throw new Error("PAINTER_VERSION is not set. Run the program with `bun run dev`.")
  return version
}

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
 * their look depends on, apart from the painter itself. Painting takes a while, so `wanted` says at
 * the end whether the person still wants them there.
 */
export async function paintOnce(
  subject: unknown,
  folder: string,
  names: readonly string[],
  paint: () => Promise<Record<string, Uint8Array>>,
  wanted: () => boolean = () => true,
  home: string = homedir(),
): Promise<void> {
  const key = new Bun.CryptoHasher("sha256").update(JSON.stringify(subject)).digest("hex")
  const kept = join(cacheFolder(home), painterVersion(), key.slice(0, 16))
  if (!names.every((name) => existsSync(join(kept, name)))) {
    const files = await paint()
    for (const name of names) await save(kept, name, files[name]!)
  }
  if (!wanted()) return
  for (const name of names) await place(join(kept, name), join(folder, name))
}

/** Deletes what older versions of the painter left in the cache. */
export async function forgetOldPaintings(home: string = homedir()): Promise<void> {
  const folder = cacheFolder(home)
  if (!existsSync(folder)) return
  const old = (await readdir(folder)).filter(
    (name) => name.startsWith("wallpapers-") && name !== painterVersion(),
  )
  await Promise.all(old.map((name) => rm(join(folder, name), { recursive: true })))
}
