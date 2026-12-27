import { mkdir, rename } from "node:fs/promises"
import { dirname, join } from "node:path"

/** Whether a file is already what it should be. Reading it spares the disk a write. */
async function holds(path: string, bytes: Uint8Array): Promise<boolean> {
  const file = Bun.file(path)
  return (
    (await file.exists()) &&
    file.size === bytes.length &&
    Buffer.compare(await file.bytes(), bytes) === 0
  )
}

/** Writes a file and gives it its name once it is complete, so Omarchy never sees half of one. */
export async function save(folder: string, name: string, data: Blob | Uint8Array): Promise<void> {
  const path = join(folder, name)
  const bytes = data instanceof Blob ? await data.bytes() : data
  if (await holds(path, bytes)) return
  await mkdir(dirname(path), { recursive: true })
  await Bun.write(`${path}.part`, bytes)
  await rename(`${path}.part`, path)
}
