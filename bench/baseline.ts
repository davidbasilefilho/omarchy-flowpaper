// Where the time goes in the painter of the tree given as the first argument.
import { sceneNames } from "../src/paint/catalog"
import { gradient } from "../src/paint/color"
import { av1Encoder } from "../src/paint/encode/av1"
import { mp4 } from "../src/paint/encode/mp4"
import { vp9Encoder } from "../src/paint/encode/vp9"
import { toYuv } from "../src/paint/pixels"
import { createPool } from "../src/paint/pool"
import { render } from "../src/paint/raster"
import { compose } from "../src/paint/scenes"
import { downloadPalette, style } from "../src/paint/themes"
import { introMoments, loopMoments } from "../src/paint/timeline"

const [W, H] = [2560, 1440]
const palette = await downloadPalette("nord")
const all = [...introMoments(), ...loopMoments()]
const canvas = new Float32Array(W * H * 3)
console.log("scene layers compose render yuv10 yuv8 (ms per picture, one thread)")
for (const scene of sceneNames) {
  const { look, background } = style("nord", scene, palette)
  const table = gradient(background)
  const sum = [0, 0, 0, 0]
  let layers = 0
  for (let k = -3; k < 10; k++) {
    const m = all[Math.floor(((k + 3) / 13) * all.length)]!
    const t0 = performance.now()
    const list = compose(scene, look, m)
    const t1 = performance.now()
    render(canvas, W, H, table, list)
    const t2 = performance.now()
    toYuv(canvas, W, H, 10)
    const t3 = performance.now()
    toYuv(canvas, W, H, 8)
    const t4 = performance.now()
    layers = list.length
    if (k >= 0) [t1 - t0, t2 - t1, t3 - t2, t4 - t3].forEach((v, i) => (sum[i]! += v / 10))
  }
  console.log(scene, layers, ...sum.map((v) => v.toFixed(1)))
}
const N = 120
const pool = createPool(4)
const size = { width: W, height: H }
for (const scene of ["curves", "bloom"] as const) {
  const jobs = introMoments()
    .slice(60, 60 + N)
    .map((moment) => ({
      theme: "nord" as const,
      scene,
      palette,
      ...size,
      moment,
      formats: ["yuv10", "yuv8"] as const,
    }))
  const pictures = []
  let t = performance.now()
  for await (const p of pool.sequence(jobs)) pictures.push(p)
  console.log(
    scene,
    "paint on 4 threads",
    ((performance.now() - t) / N).toFixed(1),
    "ms per picture",
  )
  for (const [i, make] of [av1Encoder, vp9Encoder].entries()) {
    t = performance.now()
    const cpu = process.cpuUsage()
    const e = make({ ...size, fps: 60 })
    for (const p of pictures) e.add(p[i]!)
    const file = mp4(e.finish())
    const used = process.cpuUsage(cpu)
    console.log(
      scene,
      i ? "vp9" : "av1",
      ((performance.now() - t) / N).toFixed(1),
      "ms wall,",
      ((used.user + used.system) / 1000 / N).toFixed(1),
      "ms cpu per picture,",
      file.length,
      "bytes",
    )
  }
}
process.exit(0)
