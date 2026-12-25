import type { SceneName, ThemeName } from "./catalog"
import { gradient } from "./color"
import { type Output, rgb, toEightBits, yuv10 } from "./pixels"
import { render } from "./raster"
import { compose, type Moment } from "./scenes"
import { style, type Styled } from "./themes"

declare const self: Worker

/** `rgb` for stills, `yuv8` and `yuv10` for video. */
export type Format = "rgb" | "yuv8" | "yuv10"

/** What to paint. */
export interface Subject {
  /** The theme whose own arrangement of colors to use, or nothing for a theme that has none. */
  theme?: ThemeName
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
  /**
   * Memory of older pictures to paint over, so that a long video does not take new memory each
   * time.
   */
  spare?: ArrayBuffer[]
}

const styles = new Map<string, Styled & { table: Float32Array }>()

function styleOf({ theme, scene, palette }: Subject) {
  const key = `${theme}/${scene}/${palette}`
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
  const layers = compose(scene, look, moment)
  const paint = (output: Output) => {
    render(width, height, table, layers, output)
    return output.picture
  }
  const memory = (bytes: number) => data.spare?.find((buffer) => buffer.byteLength === bytes)
  // The picture for the videos is painted once, in 10 bits, whatever they need.
  const video =
    data.formats.some((format) => format !== "rgb") &&
    paint(yuv10(width, height, memory(width * height * 3)))
  const pictures = data.formats.map((format) => {
    if (!(video instanceof Uint16Array)) return paint(rgb(width, height))
    return format === "yuv8" ? toEightBits(video, width, memory(width * height * 1.5)) : video
  })
  self.postMessage(
    pictures,
    pictures.map((picture) => picture.buffer),
  )
})
