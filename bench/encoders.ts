// Speed, size and quality of the encoders' settings, on pictures of the painter.
import { mkdtemp } from "node:fs/promises"

import { type Codec, sceneNames } from "../src/paint/catalog"
import { gradient } from "../src/paint/color"
import { av1Encoder } from "../src/paint/encode/av1"
import { mp4 } from "../src/paint/encode/mp4"
import { vp9Encoder } from "../src/paint/encode/vp9"
import { yuv8, yuv10 } from "../src/paint/pixels"
import { createPool } from "../src/paint/pool"
import { render } from "../src/paint/raster"
import { compose } from "../src/paint/scenes"
import { downloadPalette, style } from "../src/paint/themes"
import { introMoments, loopMoments } from "../src/paint/timeline"
import type { Picture } from "../src/paint/worker"

const size = { width: 2560, height: 1440 }
const palette = await downloadPalette("nord")

if (process.argv[2] === "one") {
  // A process per setting, because the encoders read them when they are loaded.
  const [, , , codec = "", clip = ""] = process.argv
  const isAv1 = codec === "av1"
  const raw = Bun.file(`${process.env.DIR}/${clip}-${codec}.raw`)
  const samples = isAv1
    ? new Uint16Array(await raw.arrayBuffer())
    : new Uint8Array(await raw.arrayBuffer())
  const each = size.width * size.height * 1.5
  const count = samples.length / each
  const start = performance.now()
  const cpu = process.cpuUsage()
  const encoder = (isAv1 ? av1Encoder : vp9Encoder)({ ...size, fps: 60 })
  for (let i = 0; i < count; i++) encoder.add(samples.slice(i * each, (i + 1) * each))
  const file = mp4(encoder.finish())
  const wall = (performance.now() - start) / count
  const used = process.cpuUsage(cpu)
  const path = `${process.env.DIR}/out.mp4`
  await Bun.write(path, file)
  const decoder = Bun.spawn(
    [
      "ffmpeg",
      "-v",
      "error",
      "-i",
      path,
      "-f",
      "rawvideo",
      "-pix_fmt",
      isAv1 ? "yuv420p10le" : "yuv420p",
      "-",
    ],
    { stdout: "pipe" },
  )
  const decoded = new Uint8Array(await new Response(decoder.stdout).arrayBuffer())
  const got = isAv1 ? new Uint16Array(decoded.buffer) : decoded
  const luma = size.width * size.height
  let worst = 99,
    total = 0
  for (let k = 0; k < count; k++) {
    let sum = 0
    for (let i = k * each; i < k * each + luma; i++) sum += (got[i]! - samples[i]!) ** 2
    total += sum
    worst = Math.min(worst, 10 * Math.log10((isAv1 ? 1023 : 255) ** 2 / (sum / luma)))
  }
  const psnr = 10 * Math.log10((isAv1 ? 1023 : 255) ** 2 / (total / luma / count))
  console.log(
    clip,
    codec,
    `preset ${process.env.P} q ${process.env.Q ?? 20} d ${process.env.D ?? "good"}:`,
    wall.toFixed(1),
    "ms wall",
    ((used.user + used.system) / 1000 / count).toFixed(1),
    "ms cpu",
    (file.length / 1000).toFixed(0),
    "KB",
    psnr.toFixed(2),
    "dB worst",
    worst.toFixed(2),
  )
  process.exit(0)
}

console.log("render + yuv10 + yuv8, one thread, ms per picture")
for (const scene of sceneNames) {
  const { look, background } = style("nord", scene, palette)
  const table = gradient(background)
  let sum = 0
  for (let k = -5; k < 15; k++) {
    const m = [...introMoments(), ...loopMoments()][(k + 5) * 35]!
    const t = performance.now()
    render(size.width, size.height, table, compose(scene, look, m), [
      yuv10(size.width, size.height),
      yuv8(size.width, size.height),
    ])
    if (k >= 0) sum += (performance.now() - t) / 15
  }
  console.log(scene, sum.toFixed(1), "ms")
}

const dir = await mkdtemp("/tmp/bench-")
const N = 90
const pool = createPool(4)
const clips = {
  intro: ["curves", introMoments().slice(80, 80 + N)],
  loop: ["bloom", loopMoments().slice(100, 100 + N)],
} as const
for (const [clip, [scene, moments]] of Object.entries(clips)) {
  const t = performance.now()
  const pictures: Picture[][] = []
  for await (const p of pool.sequence(
    moments.map((moment) => ({
      theme: "nord" as const,
      scene,
      palette,
      ...size,
      moment,
      formats: ["yuv10", "yuv8"] as const,
    })),
  ))
    pictures.push(p)
  console.log(
    clip,
    "paint on 4 threads",
    ((performance.now() - t) / N).toFixed(1),
    "ms per picture",
  )
  await Bun.write(`${dir}/${clip}-av1.raw`, new Blob(pictures.map((p) => p[0]!)))
  await Bun.write(`${dir}/${clip}-vp9.raw`, new Blob(pictures.map((p) => p[1]!)))
}
pool.close()
const run = async (codec: Codec, env: Record<string, string>) => {
  for (const clip of Object.keys(clips))
    await Bun.spawn(["bun", import.meta.path, "one", codec, clip], {
      env: { ...process.env, DIR: dir, ...env },
      stdio: ["ignore", "inherit", "inherit"],
    }).exited
}
for (const P of ["8", "9", "10", "11", "12"]) await run("av1", { P })
for (const P of ["3", "4", "5", "6", "7", "8"]) await run("vp9", { P })
for (const P of ["5", "7", "8", "9"]) await run("vp9", { P, D: "1" })
process.exit(0)
