import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { download } from "../src/download"
import { chooseCodec } from "../src/hardware"
import { archiveOf, filesOf } from "../src/paint/catalog"

const packed = await new Bun.Archive({
  ...Object.fromEntries(filesOf("folds").map((name) => [name, `folds ${name}`])),
  ...Object.fromEntries(filesOf("wave").map((name) => [name, `wave ${name}`])),
  "../outside.webp": "not ours",
}).bytes()
let busy = true
const server = Bun.serve({
  port: 0,
  fetch({ url }) {
    if (!url.endsWith("nord-av1.tar")) return new Response("no", { status: 404 })
    if (!busy) return new Response(packed)
    busy = false
    return new Response("later", { status: 503 })
  },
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

test("only the chosen styles reach the folder, also when the server is busy at first", async () => {
  const theme = join(folder, "nord")
  expect(await download(url, ["folds"], theme)).toBe(packed.length)
  const files = await readdir(folder, { recursive: true, withFileTypes: true })
  const names = files
    .filter((file) => file.isFile())
    .map((file) => join(file.parentPath, file.name))
  expect(names.toSorted()).toEqual(
    filesOf("folds")
      .map((name) => join(theme, name))
      .toSorted(),
  )
  expect(await Bun.file(join(theme, "loops/flowpaper-folds.mp4")).text()).toBe(
    "folds loops/flowpaper-folds.mp4",
  )
})

test("a missing archive or style is an error", async () => {
  await expect(download(`${url}.old`, ["folds"], folder)).rejects.toThrow("answered 404")
  await expect(download(url, ["weave"], folder)).rejects.toThrow("has no flowpaper-weave.webp")
})

test("AV1 comes first, and VP9 takes over when only that decodes in hardware", () => {
  expect(chooseCodec(() => true)).toBe("av1")
  expect(chooseCodec((codec) => codec === "vp9")).toBe("vp9")
  expect(chooseCodec(() => false)).toBe("av1")
})
