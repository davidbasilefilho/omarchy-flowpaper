// memory.ts <width> <height> <fps> <from> <to> <settings> : one opening piece in a process of its own
const R = `${import.meta.dir}/../src/paint/`
const { createPool } = await import(R + "pool"), { introMoments } = await import(R + "timeline"), { av1Encoder } = await import(R + "encode/av1"), { mp4 } = await import(R + "encode/mp4")
const [w, h, f, from, to, settings] = process.argv.slice(2)
const [width, height, fps] = [Number(w), Number(h), Number(f)]
const palette = await (await import(R + "themes")).downloadPalette("nord")
if (settings !== "now") process.env.AV1 = settings
const pool = createPool(4)
const wanted = introMoments(fps).slice(Number(from), Number(to))
const jobs = (m: unknown[]) => m.map((moment) => ({ theme: "nord", scene: "curves", palette, width, height, moment, formats: ["yuv10"] }))
const before = process.memoryUsage().rss, t = performance.now(), cpu = process.cpuUsage()
const encoder = av1Encoder({ width, height, fps })
for await (const [p] of pool.sequence(jobs(wanted))) encoder.add(p)
const file = mp4(encoder.finish())
const wall = (performance.now() - t) / wanted.length, used = process.cpuUsage(cpu).user / 1000 / wanted.length, peak = process.resourceUsage().maxRSS / 1e3
await Bun.write("/tmp/o.mp4", file)
Bun.spawnSync(["ffmpeg", "-v", "error", "-y", "-i", "/tmp/o.mp4", "-f", "rawvideo", "-pix_fmt", "yuv420p10le", "/tmp/o.raw"])
const got = Bun.file("/tmp/o.raw"), size = width * height
let sum = 0, worst = 99, n = 0
for (let k = 0; k < wanted.length; k += 7) {
  const [p] = await pool.paint(jobs([wanted[k]])[0] as never)
  const g = new Uint16Array(await got.slice(k * size * 3, k * size * 3 + size * 2).arrayBuffer())
  let e = 0; for (let i = 0; i < size; i++) e += (g[i]! - p[i]!) ** 2
  const db = 10 * Math.log10(1023 ** 2 / (e / size)); sum += db; n++; worst = Math.min(worst, db)
}
console.log(`flowpaper ${settings!.padEnd(34)} ${wall.toFixed(1)} ms wall ${used.toFixed(0)} ms cpu, peak ${peak.toFixed(0)} MB, ${(file.length / 1e6).toFixed(2)} MB, ${(sum / n).toFixed(1)} dB worst ${worst.toFixed(1)}`)
pool.close(); process.exit(0)
