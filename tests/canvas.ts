import { CELL, type Output } from "../src/paint/pixels"
import { type Layer, render } from "../src/paint/raster"

/** Paints into red, green and blue floats, without the rounding and noise of the real outputs. */
export function paintFloats(
  width: number,
  height: number,
  background: Float32Array,
  layers: Layer[],
): Float32Array {
  const pixels = new Float32Array(width * height * 3)
  const fill = (x0: number, y0: number, at: (x: number, y: number, channel: number) => number) => {
    for (let y = 0; y < CELL && y0 + y < height; y++)
      for (let x = 0; x < CELL && x0 + x < width; x++)
        for (let channel = 0; channel < 3; channel++)
          pixels[((y0 + y) * width + x0 + x) * 3 + channel] = at(x, y, channel)
  }
  const output: Output = {
    picture: new Uint8Array(0),
    blend(x0, y0, corners, above, below) {
      fill(x0, y0, (x, y, channel) => {
        const [s, t] = [(x + 0.5) / CELL, (y + 0.5) / CELL]
        const row = (from: number) =>
          corners[from + channel]! * (1 - s) + corners[from + 3 + channel]! * s
        return row(above) * (1 - t) + row(below) * t
      })
    },
    copy(x0, y0, cell) {
      fill(x0, y0, (x, y, channel) => cell[(y * CELL + x) * 3 + channel]!)
    },
  }
  render(width, height, background, layers, output)
  return pixels
}

/** Copies whole pictures into an output, cell by cell. */
export function write(
  output: Output,
  pixels: Float32Array,
  width: number,
  height: number,
): Output["picture"] {
  const cell = new Float32Array(CELL * CELL * 3)
  for (let y0 = 0; y0 < height; y0 += CELL)
    for (let x0 = 0; x0 < width; x0 += CELL) {
      for (let y = 0; y < CELL && y0 + y < height; y++) {
        const from = ((y0 + y) * width + x0) * 3
        cell.set(pixels.subarray(from, from + CELL * 3), y * CELL * 3)
      }
      output.copy(x0, y0, cell)
    }
  return output.picture
}
