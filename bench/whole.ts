// bench.ts <root> <threads> <w> <h> <fps> <codecs> <scene>
const [root, threads, w, h, fps, codecs, scene] = process.argv.slice(2) as string[]
const { createPool } = await import(`${root}/src/paint/pool`)
const { paintStill, makeWallpaper } = await import(`${root}/src/paint/wallpaper`)
const { introMoments, loopMoments } = await import(`${root}/src/paint/timeline`)
const { av1Encoder } = await import(`${root}/src/paint/encode/av1`)
const { vp9Encoder } = await import(`${root}/src/paint/encode/vp9`)
const palette = await (await import(`${root}/src/paint/themes`)).downloadPalette("nord")
const pool = createPool(Number(threads))
const [width, height] = [Number(w), Number(h)]
const subject = { theme: "nord", scene: scene ?? "curves", palette }
const T = async (name: string, f: () => Promise<unknown>) => { const s = performance.now(); await f(); console.log(name, ((performance.now() - s) / 1000).toFixed(1), "s, rss", (process.memoryUsage().rss / 1e6).toFixed(0), "MB") }
await T("warm still 4k", () => paintStill(pool, subject))
await T("still 4k", () => paintStill(pool, subject))
const jobs = loopMoments().map((moment: unknown) => ({ ...subject, width, height, moment, formats: codecs!.split(",").map((c) => c === "av1" ? "yuv10" : "yuv8") }))
await T("paint loop only", async () => { for await (const _ of pool.sequence(jobs)); })
await T("whole wallpaper", async () => { const f = await makeWallpaper(pool, subject, codecs!.split(","), { width, height, introFps: Number(fps) }); console.log(f.map((r: Record<string, Uint8Array>) => Object.entries(r).map(([k, v]) => `${k} ${(v.length / 1e6).toFixed(2)}`).join(", ")).join("\n")) })
console.log("cpu", process.cpuUsage().user / 1e6, "peak", process.resourceUsage().maxRSS / 1e3)
pool.close()
process.exit(0)
