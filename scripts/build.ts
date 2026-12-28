// Compiles the program ahead of time into dist/omarchy-flowpaper, for the platform this runs on.
// It builds twice: the first executable records which functions a start needs, and the second one
// puts them next to each other, so a cold start reads less of the file.
import { rm } from "node:fs/promises"
import { join } from "node:path"

import { $ } from "bun"

import { painterVersion } from "./painter-version"

const root = join(import.meta.dir, "..")
const out = join(root, "dist", "omarchy-flowpaper")
const recorder = `${out}-recorder`
const order = `${out}.order`
const painter = await painterVersion()

const compile = (outfile: string, aot: { aotRecordOrder?: boolean; aotOrder?: string }) =>
  Bun.build({
    // The worker paints in threads of its own.
    entrypoints: [join(root, "src", "cli.ts"), join(root, "src", "paint", "worker.ts")],
    define: { "process.env.PAINTER_VERSION": JSON.stringify(painter) },
    // Nothing here runs code from a string, and saying so lets the compiler drop the interpreter.
    compile: { outfile, aot: true, trim: true, disallowCodeGenerationFromStrings: true, ...aot },
  })

await rm(join(root, "dist"), { recursive: true, force: true })
await compile(recorder, { aotRecordOrder: true })
await $`${recorder} list`.env({ ...process.env, BUN_AOT_ORDER_OUT: order }).quiet()
await compile(out, { aotOrder: order })
await Promise.all([recorder, order].map((file) => rm(file)))

const version = (await $`${out} --version`.text()).trim()
console.log(`${out} ${version}, ${painter}, ${(Bun.file(out).size / 1e6).toFixed(1)} MB`)
