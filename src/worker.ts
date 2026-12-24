import { gradient } from "./color"
import { toRgb, toYuv } from "./pixels"
import { render } from "./raster"
import { compose, type Moment, type SceneName } from "./scenes"
import { loadTheme, type Styled } from "./themes"

declare const self: Worker

/** One picture to paint. */
export interface Job {
  theme: string
  scene: SceneName
  width: number
  height: number
  moment: Moment
  /** `rgb` for stills, `yuv8` and `yuv10` for video. */
  format: "rgb" | "yuv8" | "yuv10"
}

/** The painted picture, in the format the job asked for. */
export type Picture = Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>

const styles = new Map<string, Styled & { table: Float32Array }>()

/** Kept between pictures: at 1440p it takes 44 MB. */
let canvas = new Float32Array(0)

function styleOf(theme: string, scene: SceneName) {
  const key = `${theme}/${scene}`
  let found = styles.get(key)
  if (!found) {
    const styled = loadTheme(theme, scene)
    found = { ...styled, table: gradient(styled.background) }
    styles.set(key, found)
  }
  return found
}

self.addEventListener("message", ({ data }: MessageEvent<Job>) => {
  const { theme, scene, format } = data
  // The compiler knows nothing about a message, and whole numbers let it use the fast path for pixels.
  /* oxlint-disable typescript/no-unnecessary-type-conversion */
  const width = Number(data.width) | 0
  const height = Number(data.height) | 0
  const moment = { t: Number(data.moment.t), phase: Number(data.moment.phase) }
  /* oxlint-enable typescript/no-unnecessary-type-conversion */
  const { look, table } = styleOf(theme, scene)
  if (canvas.length !== width * height * 3) canvas = new Float32Array(width * height * 3)
  const pixels = render(canvas, width, height, table, compose(scene, look, moment))
  const picture =
    format === "rgb"
      ? toRgb(pixels, width, height)
      : toYuv(pixels, width, height, format === "yuv10" ? 10 : 8)
  self.postMessage(picture, [picture.buffer])
})
