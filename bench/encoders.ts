// enc.ts <width> <height> variants... : encode time, size and quality of an opening piece at 180 fps and a loop piece
import { writeFileSync, appendFileSync, rmSync } from "node:fs"
const S = import.meta.dir, R = `${S}/../src/paint/`
const { createPool } = await import(R + "pool"), { introMoments, loopMoments } = await import(R + "timeline"), { av1Encoder } = await import(R + "encode/av1"), { mp4 } = await import(R + "encode/mp4")
const [w, h, ...variants] = process.argv.slice(2); const width = Number(w), height = Number(h)
const palette = await (await import(R + "themes")).downloadPalette("nord")
const pool = createPool(4)
const sets = { intro: { fps: 60, m: introMoments(60).slice(100, 190) }, loop: { fps: 30, m: loopMoments(30).slice(0, 90) } }
for (const [name, { fps, m }] of Object.entries(sets)) {
  const pics: Uint16Array[] = []
  const raw = `${S}/raw-${name}.yuv`; rmSync(raw, { force: true })
  const t0 = performance.now()
  for await (const [p] of pool.sequence(m.map((moment: unknown) => ({ theme: "nord", scene: "curves", palette, width, height, moment, formats: ["yuv10"] })))) pics.push(p.slice())
  console.log(name, "painting", ((performance.now() - t0) / m.length).toFixed(1), "ms a picture")
  for (const p of pics) appendFileSync(raw, new Uint8Array(p.buffer))
  for (const v of variants) {
    process.env.AV1 = v === "now" ? "" : v
    const cpu = process.cpuUsage(), t = performance.now()
    const e = av1Encoder({ width, height, fps }); for (const p of pics) e.add(p)
    const out = mp4(e.finish()), s = (performance.now() - t) / 1000, c = process.cpuUsage(cpu).user / 1e6
    writeFileSync(`${S}/o.mp4`, out)
    const q = Bun.spawnSync(["ffmpeg", "-i", `${S}/o.mp4`, "-f", "rawvideo", "-pix_fmt", "yuv420p10le", "-s", `${width}x${height}`, "-r", String(fps), "-i", raw, "-lavfi", "[0:v]settb=AVTB,setpts=N[a];[1:v]settb=AVTB,setpts=N[b];[a][b]psnr", "-f", "null", "-"]).stderr.toString().match(/PSNR y:(\S+).*average:(\S+) min:(\S+)/)
    console.log(name, v.padEnd(44), `${s.toFixed(1)} s`, `cpu ${c.toFixed(0)} s`, `${(out.length / 1e6).toFixed(2)} MB`, `psnr y ${q?.[1]} min ${q?.[3]}`)
  }
  rmSync(raw)
}
pool.close(); process.exit(0)
