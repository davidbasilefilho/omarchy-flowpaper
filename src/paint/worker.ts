import type { SceneName, ThemeName } from "./catalog"
import { gradient } from "./color"
import { toRgb, toYuv } from "./pixels"
import { render } from "./raster"
import { compose, type Moment } from "./scenes"
import { style, type Styled } from "./themes"

declare const self: Worker

/** `rgb` for stills, `yuv8` and `yuv10` for video. */
export type Format = "rgb" | "yuv8" | "yuv10"

/** What to paint. */
export interface Subject {
  theme: ThemeName
  scene: SceneName
  /** The theme's `colors.toml`. */
  palette: string
}

/** One picture to paint, in one or more formats. */
export interface Job extends Subject {
  width: number
  height: number
  moment: Moment
  formats: readonly Format[]
}

/** The painted picture in one format. */
export type Picture = Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>

const styles = new Map<string, Styled & { table: Float32Array }>()

/** Kept between pictures: at 1440p it takes 44 MB. */
let canvas = new Float32Array(0)

function styleOf({ theme, scene, palette }: Subject) {
  const key = `${theme}/${scene}`
  let found = styles.get(key)
  if (!found) {
    const styled = style(theme, scene, palette)
    found = { ...styled, table: gradient(styled.background) }
    styles.set(key, found)
  }
  return found
}

self.addEventListener("message", ({ data }: MessageEvent<Job>) => {
  const { scene, width, height, moment } = data
  const { look, table } = styleOf(data)
  if (canvas.length !== width * height * 3) canvas = new Float32Array(width * height * 3)
  const pixels = render(canvas, width, height, table, compose(scene, look, moment))
  const pictures = data.formats.map((format) =>
    format === "rgb"
      ? toRgb(pixels, width, height)
      : toYuv(pixels, width, height, format === "yuv10" ? 10 : 8),
  )
  self.postMessage(
    pictures,
    pictures.map((picture) => picture.buffer),
  )
})
