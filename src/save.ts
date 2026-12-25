import { mkdir, rename } from "node:fs/promises"
import { dirname, join } from "node:path"

/** Writes a file and gives it its name once it is complete, so Omarchy never sees half of one. */
export async function save(folder: string, name: string, data: Blob | Uint8Array): Promise<void> {
  const path = join(folder, name)
  await mkdir(dirname(path), { recursive: true })
  await Bun.write(`${path}.part`, data)
  await rename(`${path}.part`, path)
}
