import { LUT_SIZE } from "./color"

/**
 * One painted sheet. Geometry is in units of the picture's height: y runs 0..1 from the top, x runs
 * 0..16/9.
 */
export interface Layer {
  /** X,y pairs. The sheet lies on the right of the direction of travel (y points down). */
  curve: Float64Array
  closed: boolean
  /** Color table; its position is `g0 + gd * depth + gx * x + gy * y`. */
  lut: Float32Array
  g0: number
  gd: number
  gx: number
  gy: number
  alpha: number
  /** Strength and reach of the shadow cast on the sheets below. */
  shadow: number
  shadowReach: number
  /** Strength and depth of the soft light along the edge. */
  glow: number
  glowDepth: number
  /** Strength of the hairline on the edge itself. */
  rim: number
}

/** Distances are worked out at every corner of a grid of cells this many pixels wide. */
const CELL = 8
/** Corners are handled in blocks, so that each block only looks at the part of the curve near it. */
const BLOCK = 4
const LAST = LUT_SIZE - 1
/** Stands for "too far outside to matter". */
const FAR = -1e6

/** Signed distance to the sheet's edge at every corner, in pixels, positive inside. */
function distanceGrid(layer: Layer, cols: number, rows: number, scale: number): Float32Array {
  const { curve, closed } = layer
  const points = curve.length / 2
  const count = closed ? points : points - 1
  // Each segment takes five numbers: its start, its direction and the inverse of its squared length.
  const segments = new Float64Array(count * 5)
  const near = new Float64Array(count * 5)
  const reach = new Float64Array(count)
  let longest = 0
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % points
    const x = curve[i * 2]! * scale
    const y = curve[i * 2 + 1]! * scale
    const dx = curve[j * 2]! * scale - x
    const dy = curve[j * 2 + 1]! * scale - y
    const square = dx * dx + dy * dy
    segments[i * 5] = x
    segments[i * 5 + 1] = y
    segments[i * 5 + 2] = dx
    segments[i * 5 + 3] = dy
    segments[i * 5 + 4] = square > 1e-12 ? 1 / square : 0
    if (square > longest) longest = square
  }
  longest = Math.sqrt(longest)
  const out = new Float32Array(cols * rows)
  if (closed) insideGrid(out, curve, cols, rows, scale)
  const radius = (BLOCK * CELL * Math.SQRT2) / 2
  // Beyond this, a corner outside the sheet touches no cell that the shadow reaches.
  const unseen = layer.shadowReach * scale + 1 + radius + 2 * CELL

  for (let top = 0; top < rows; top += BLOCK) {
    const bottom = Math.min(rows, top + BLOCK)
    for (let left = 0; left < cols; left += BLOCK) {
      const right = Math.min(cols, left + BLOCK)
      const cx = (left + BLOCK / 2) * CELL
      const cy = (top + BLOCK / 2) * CELL
      let best = Infinity
      let nearest = 0
      for (let i = 0; i < count; i++) {
        const dx = segments[i * 5]! - cx
        const dy = segments[i * 5 + 1]! - cy
        const distance = Math.sqrt(dx * dx + dy * dy)
        reach[i] = distance
        if (distance < best) {
          best = distance
          nearest = i
        }
      }
      if (best > unseen + longest) {
        // The edge does not cross this block, so all of it lies on the same side.
        const outside = closed ? out[top * cols + left]! < 0 : isLeft(segments, nearest, cx, cy)
        if (outside) {
          for (let row = top; row < bottom; row++)
            for (let col = left; col < right; col++) out[row * cols + col] = FAR
          continue
        }
      }
      const limit = best + 2 * radius + longest
      let used = 0
      for (let i = 0; i < count; i++) {
        if (reach[i]! > limit) continue
        for (let k = 0; k < 5; k++) near[used + k] = segments[i * 5 + k]!
        used += 5
      }
      for (let row = top; row < bottom; row++) {
        const y = row * CELL
        for (let col = left; col < right; col++) {
          const x = col * CELL
          let shortest = Infinity
          let side = 0
          for (let i = 0; i < used; i += 5) {
            const rx = x - near[i]!
            const ry = y - near[i + 1]!
            const dx = near[i + 2]!
            const dy = near[i + 3]!
            let t = (rx * dx + ry * dy) * near[i + 4]!
            t = t < 0 ? 0 : t > 1 ? 1 : t
            const ex = rx - t * dx
            const ey = ry - t * dy
            const square = ex * ex + ey * ey
            if (square < shortest) {
              shortest = square
              side = dx * ry - dy * rx
            }
          }
          const at = row * cols + col
          // Closed sheets can have sharp ends, where the nearest segment says nothing about the side.
          const inside = closed ? out[at]! > 0 : side >= 0
          out[at] = inside ? Math.sqrt(shortest) : -Math.sqrt(shortest)
        }
      }
    }
  }
  return out
}

/** Whether a point far from an open edge lies on its left, which is outside the sheet. */
function isLeft(segments: Float64Array, nearest: number, x: number, y: number): boolean {
  const at = nearest * 5
  const [rx, ry] = [x - segments[at]!, y - segments[at + 1]!]
  return segments[at + 2]! * ry - segments[at + 3]! * rx < 0
}

/** Marks each corner of the grid with 1 inside a closed curve and -1 outside, by counting crossings. */
function insideGrid(
  out: Float32Array,
  curve: Float64Array,
  cols: number,
  rows: number,
  scale: number,
): void {
  const points = curve.length / 2
  for (let row = 0; row < rows; row++) {
    const y = row * CELL + 1e-3
    const hits: { x: number; turn: number }[] = []
    for (let i = 0; i < points; i++) {
      const j = (i + 1) % points
      const y0 = curve[i * 2 + 1]! * scale
      const y1 = curve[j * 2 + 1]! * scale
      if (y0 <= y === y1 <= y) continue
      const x0 = curve[i * 2]! * scale
      const x1 = curve[j * 2]! * scale
      hits.push({ x: x0 + ((y - y0) / (y1 - y0)) * (x1 - x0), turn: y1 > y0 ? 1 : -1 })
    }
    hits.sort((a, b) => a.x - b.x)
    let next = 0
    let winding = 0
    for (let col = 0; col < cols; col++) {
      while (next < hits.length && hits[next]!.x <= col * CELL) winding += hits[next++]!.turn
      out[row * cols + col] = winding === 0 ? -1 : 1
    }
  }
}

/** The background under one cell. */
function paintBackground(
  out: Float32Array,
  width: number,
  scale: number,
  table: Float32Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  for (let y = y0; y < y1; y++) {
    const ny = ((y + 0.5) / scale) * 0.8
    for (let x = x0; x < x1; x++) {
      const p = ny + ((x + 0.5) / scale) * 0.1
      const from = ((p >= 1 ? 1 : p) * LAST + 0.5) | 0
      const to = (y * width + x) * 3
      out[to] = table[from * 3]!
      out[to + 1] = table[from * 3 + 1]!
      out[to + 2] = table[from * 3 + 2]!
    }
  }
}

/** The numbers of a layer that {@link paintLayer} reads, in the order it reads them. */
const settingsOf = (layer: Layer): Float64Array =>
  Float64Array.of(
    layer.g0,
    layer.gd,
    layer.gx,
    layer.gy,
    layer.alpha,
    layer.shadow,
    layer.shadowReach,
    layer.glow,
    layer.glowDepth,
    layer.rim,
  )

/**
 * One sheet, or the shadow it casts, over one cell. `a` to `d` are the distances at the cell's
 * corners. It takes numbers and tables instead of a {@link Layer}, because the ahead-of-time
 * compiler makes this loop twice as slow when it has to check the shape of an object.
 */
function paintLayer(
  out: Float32Array,
  width: number,
  scale: number,
  lut: Float32Array,
  settings: Float64Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  a: number,
  b: number,
  c: number,
  d: number,
): void {
  const g0 = settings[0]!
  const gd = settings[1]!
  const gx = settings[2]!
  const gy = settings[3]!
  const alpha = settings[4]!
  const shadow = settings[5]!
  const reach = settings[6]! * scale
  const glow = settings[7]!
  const glowDepth = settings[8]!
  const rim = settings[9]!
  const nearest = Math.min(a, b, c, d)
  const hairline = scale / 720
  const shaded = nearest < 0.5 && shadow > 0
  const lit = nearest < glowDepth * scale || nearest < hairline
  for (let y = y0; y < y1; y++) {
    const fy = (y + 0.5 - y0) / CELL
    const left = a + (c - a) * fy
    const step = (b + (d - b) * fy - left) / CELL
    const across = g0 + (gy * (y + 0.5)) / scale
    for (let x = x0; x < x1; x++) {
      const distance = left + step * (x + 0.5 - x0)
      const to = (y * width + x) * 3
      let red = out[to]!
      let green = out[to + 1]!
      let blue = out[to + 2]!
      if (shaded && distance < 0.5) {
        const t = 1 + distance / reach
        if (t > 0) {
          const keep = 1 - shadow * (t > 1 ? 1 : t * t * t)
          red *= keep
          green *= keep
          blue *= keep
        }
        if (distance <= -0.5) {
          out[to] = red
          out[to + 1] = green
          out[to + 2] = blue
          continue
        }
      }
      if (distance <= -0.5) continue
      const depth = distance > 0 ? distance / scale : 0
      const p = across + gd * depth + (gx * (x + 0.5)) / scale
      const from = ((p <= 0 ? 0 : p >= 1 ? 1 : p) * LAST + 0.5) | 0
      let r = lut[from * 3]!
      let g = lut[from * 3 + 1]!
      let bl = lut[from * 3 + 2]!
      if (lit) {
        let light = 0
        if (depth < glowDepth) {
          const t = 1 - depth / glowDepth
          light = glow * t * t * t
        }
        if (distance < hairline) light += rim * (1 - (distance > 0 ? distance : 0) / hairline)
        r += (255 - r) * light
        g += (255 - g) * light
        bl += (255 - bl) * light
      }
      const cover = (distance >= 0.5 ? 1 : distance + 0.5) * alpha
      out[to] = red + (r - red) * cover
      out[to + 1] = green + (g - green) * cover
      out[to + 2] = blue + (bl - blue) * cover
    }
  }
}

/**
 * Paints the sheets, back to front, over a background gradient. The canvas has three floats per
 * pixel (red, green, blue, 0 to 255), so each output format can round them in its own way.
 */
export function render(
  out: Float32Array,
  width: number,
  height: number,
  background: Float32Array,
  layers: Layer[],
): Float32Array {
  const scale = height
  const cols = Math.ceil(width / CELL) + 1
  const rows = Math.ceil(height / CELL) + 1
  const grids: Float32Array[] = []
  const settings: Float64Array[] = []
  const tables: Float32Array[] = []
  for (const layer of layers) {
    grids.push(distanceGrid(layer, cols, rows, scale))
    settings.push(settingsOf(layer))
    tables.push(layer.lut)
  }

  for (let row = 0; row < rows - 1; row++) {
    const y0 = row * CELL
    const y1 = Math.min(height, y0 + CELL)
    for (let col = 0; col < cols - 1; col++) {
      const x0 = col * CELL
      const x1 = Math.min(width, x0 + CELL)
      const o = row * cols + col
      // Nothing under a sheet that hides the whole cell has to be painted.
      let first = layers.length - 1
      for (; first >= 0; first--) {
        const g = grids[first]!
        if (settings[first]![4]! < 1) continue
        if (Math.min(g[o]!, g[o + 1]!, g[o + cols]!, g[o + cols + 1]!) > 1) break
      }
      if (first < 0) {
        paintBackground(out, width, scale, background, x0, y0, x1, y1)
        first = 0
      }
      for (let i = first; i < settings.length; i++) {
        const numbers = settings[i]!
        const g = grids[i]!
        const a = g[o]!
        const b = g[o + 1]!
        const c = g[o + cols]!
        const d = g[o + cols + 1]!
        if (Math.max(a, b, c, d) < -(numbers[6]! * scale + 1)) continue
        paintLayer(out, width, scale, tables[i]!, numbers, x0, y0, x1, y1, a, b, c, d)
      }
    }
  }
  return out
}
