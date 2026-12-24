import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { download } from "../src/download"
import { chooseCodec } from "../src/hardware"
import { archiveOf, filesOf } from "../src/paint/catalog"

const packed = await new Bun.Archive({
  ...Object.fromEntries(filesOf("bloom").map((name) => [name, `bloom ${name}`])),
  ...Object.fromEntries(filesOf("silk").map((name) => [name, `silk ${name}`])),
  "../outside.webp": "not ours",
}).bytes()
const server = Bun.serve({
  port: 0,
  fetch: ({ url }) =>
    url.endsWith("nord-av1.tar") ? new Response(packed) : new Response("no", { status: 404 }),
})
const url = `${server.url.href}${archiveOf("nord", "av1")}`

let folder = ""
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "flowpaper-"))
})
afterAll(async () => {
  await server.stop(true)
  await rm(folder, { recursive: true })
})

test("only the chosen styles reach the folder", async () => {
  const theme = join(folder, "nord")
  expect(await download(url, ["bloom"], theme)).toBe(packed.length)
  const files = await readdir(folder, { recursive: true, withFileTypes: true })
  const names = files
    .filter((file) => file.isFile())
    .map((file) => join(file.parentPath, file.name))
  expect(names.toSorted()).toEqual(
    filesOf("bloom")
      .map((name) => join(theme, name))
      .toSorted(),
  )
  expect(await Bun.file(join(theme, "loops/flowpaper-bloom.mp4")).text()).toBe(
    "bloom loops/flowpaper-bloom.mp4",
  )
})

test("a missing archive or style is an error", async () => {
  await expect(download(`${url}.old`, ["bloom"], folder)).rejects.toThrow("answered 404")
  await expect(download(url, ["shell"], folder)).rejects.toThrow("has no flowpaper-shell.webp")
})

test("AV1 comes first, and VP9 takes over when only that decodes in hardware", () => {
  expect(chooseCodec(() => true)).toBe("av1")
  expect(chooseCodec((codec) => codec === "vp9")).toBe("vp9")
  expect(chooseCodec(() => false)).toBe("av1")
})
