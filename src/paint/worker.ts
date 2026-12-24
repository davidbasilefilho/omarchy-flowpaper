import type { SceneName, ThemeName } from "./catalog"
import { gradient } from "./color"
import { type Output, rgb, yuv8, yuv10 } from "./pixels"
import { render } from "./raster"
import { compose, type Moment } from "./scenes"
import { style, type Styled } from "./themes"

declare const self: Worker

const OUTPUTS = { rgb, yuv8, yuv10 }

/** `rgb` for stills, `yuv8` and `yuv10` for video. */
export type Format = keyof typeof OUTPUTS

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
export type Picture = Output["picture"]

const styles = new Map<string, Styled & { table: Float32Array }>()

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
  const outputs = data.formats.map((format) => OUTPUTS[format](width, height))
  render(width, height, table, compose(scene, look, moment), outputs)
  const pictures = outputs.map((output) => output.picture)
  self.postMessage(
    pictures,
    pictures.map((picture) => picture.buffer),
  )
})
