import { LUT_SIZE } from "./color"
import { CELL, type Output } from "./pixels"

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
  /** The color of the light along the edge, 0 to 255, or more for HDR. */
  light: readonly [number, number, number]
  /** Strength and reach of the shadow cast on the sheets below. */
  shadow: number
  shadowReach: number
  /** Strength and depth of the soft light along the edge. */
  glow: number
  glowDepth: number
  /** Strength of the hairline on the edge itself. */
  rim: number
}

/** Corners are handled in blocks, so that each block only looks at the part of the curve near it. */
const BLOCK = 4
const LAST = LUT_SIZE - 1
/** Stands for "too far outside to matter". */
const FAR = -1e6
/** Marks a cell where the background can be seen. */
const NONE = 255

/** Distance between the first corners of two blocks that touch, in pixels. */
const SPAN = BLOCK * CELL

/** Segments of a curve are looked at in runs of this many, each inside a circle. */
const RUN = 12
/** How far the corners of a cell that touches a block can be from the corners of the block. */
const AROUND = CELL * Math.SQRT2

/**
 * Signed distance to the sheet's edge at every corner, in pixels, positive inside. Blocks marked in
 * `hidden` lie under other sheets and are skipped. A sheet that lets nothing through marks the
 * blocks it covers, for the sheets under it.
 */
function distanceGrid(
  layer: Layer,
  cols: number,
  rows: number,
  scale: number,
  hidden: Uint8Array,
): Float32Array {
  const { curve, closed } = layer
  const points = curve.length / 2
  const count = closed ? points : points - 1
  // Each segment takes five numbers: its start, its direction and the inverse of its squared length.
  const segments = new Float64Array(count * 5)
  const near = new Float64Array(count * 5)
  for (let i = 0; i < count; i++) {
    const j = i + 1 === points ? 0 : i + 1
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
  }
  const runs = Math.ceil(count / RUN)
  const circles = circlesOf(segments, count, runs)
  const reach = new Float64Array(runs)
  const out = new Float32Array(cols * rows)
  if (closed) insideGrid(out, curve, cols, rows, scale)
  const radius = ((BLOCK - 1) * CELL * Math.SQRT2) / 2
  // Beyond this, a corner outside the sheet touches no cell that the shadow reaches.
  const unseen = layer.shadowReach * scale + 1 + radius + 2 * CELL
  const hides = layer.alpha >= 1 ? hairlineOf(scale) + AROUND : Infinity

  // Distances at the first corner of every block, and one more on each side, filled when needed.
  const across = Math.ceil(cols / BLOCK) + 1
  const lattice = new Float32Array(across * (Math.ceil(rows / BLOCK) + 1)).fill(-1)
  /** The distance from the first corner of a block to the curve, whatever side it lies on. */
  function away(row: number, col: number): number {
    const at = row * across + col
    const known = lattice[at]!
    if (known >= 0) return known
    const x = col * SPAN
    const y = row * SPAN
    let best = Infinity
    let first = 0
    // The nearest run first, so that most of the others cannot win.
    for (let k = 0; k < runs; k++) {
      const dx = circles[k * 3]! - x
      const dy = circles[k * 3 + 1]! - y
      reach[k] = Math.sqrt(dx * dx + dy * dy) - circles[k * 3 + 2]!
      if (reach[k]! < reach[first]!) first = k
    }
    for (let n = -1; n < runs; n++) {
      const k = n < 0 ? first : n
      if (n === first || (reach[k]! > 0 && reach[k]! * reach[k]! > best)) continue
      const end = Math.min(count, (k + 1) * RUN) * 5
      for (let i = k * RUN * 5; i < end; i += 5) {
        const rx = x - segments[i]!
        const ry = y - segments[i + 1]!
        const dx = segments[i + 2]!
        const dy = segments[i + 3]!
        let t = (rx * dx + ry * dy) * segments[i + 4]!
        t = t < 0 ? 0 : t > 1 ? 1 : t
        const ex = rx - t * dx
        const ey = ry - t * dy
        const square = ex * ex + ey * ey
        if (square < best) best = square
      }
    }
    return (lattice[at] = Math.sqrt(best))
  }

  let block = 0
  for (let top = 0; top < rows; top += BLOCK) {
    const bottom = Math.min(rows, top + BLOCK)
    for (let left = 0; left < cols; left += BLOCK, block++) {
      const right = Math.min(cols, left + BLOCK)
      if (hidden[block]! > 0) {
        for (let row = top; row < bottom; row++)
          for (let col = left; col < right; col++) out[row * cols + col] = FAR
        continue
      }
      if (closed) {
        const [row, col] = [top / BLOCK, left / BLOCK]
        const a = away(row, col)
        // Nothing in this block is near the edge, so all of it lies on the same side.
        if (a > unseen + SPAN * Math.SQRT2) {
          if (out[top * cols + left]! < 0) {
            for (let y = top; y < bottom; y++)
              for (let x = left; x < right; x++) out[y * cols + x] = FAR
            continue
          }
          // Deep in a sheet the color hardly changes, so the corners in between are blended.
          const b = away(row, col + 1)
          const c = away(row + 1, col)
          const d = away(row + 1, col + 1)
          for (let y = top; y < bottom; y++) {
            const t = (y - top) / BLOCK
            const start = a + (c - a) * t
            const step = (b + (d - b) * t - start) / BLOCK
            for (let x = left; x < right; x++) out[y * cols + x] = start + step * (x - left)
          }
          if (Math.min(a, b, c, d) > hides) hidden[block] = 1
          continue
        }
      }
      const cx = (left + (BLOCK - 1) / 2) * CELL
      const cy = (top + (BLOCK - 1) / 2) * CELL
      // The distance from the middle of the block to the curve, looking only at runs that can win.
      let bound = Infinity
      for (let k = 0; k < runs; k++) {
        const dx = circles[k * 3]! - cx
        const dy = circles[k * 3 + 1]! - cy
        const middle = Math.sqrt(dx * dx + dy * dy)
        const size = circles[k * 3 + 2]!
        reach[k] = middle - size
        if (middle + size < bound) bound = middle + size
      }
      let best = Infinity
      let turn = 0
      for (let k = 0; k < runs; k++) {
        if (reach[k]! > bound) continue
        const end = Math.min(count, (k + 1) * RUN) * 5
        for (let i = k * RUN * 5; i < end; i += 5) {
          const rx = cx - segments[i]!
          const ry = cy - segments[i + 1]!
          const dx = segments[i + 2]!
          const dy = segments[i + 3]!
          let t = (rx * dx + ry * dy) * segments[i + 4]!
          t = t < 0 ? 0 : t > 1 ? 1 : t
          const ex = rx - t * dx
          const ey = ry - t * dy
          const square = ex * ex + ey * ey
          if (square < best) {
            best = square
            turn = dx * ry - dy * rx
          }
        }
      }
      best = Math.sqrt(best)
      if (best > unseen) {
        // The edge does not cross this block, so all of it lies on the same side.
        const outside = closed ? out[top * cols + left]! < 0 : turn < 0
        if (outside) {
          for (let row = top; row < bottom; row++)
            for (let col = left; col < right; col++) out[row * cols + col] = FAR
          continue
        }
      }
      // Only these segments can be the nearest one to a corner of the block.
      const limit = best + 2 * radius
      const square = limit * limit
      let used = 0
      for (let k = 0; k < runs; k++) {
        if (reach[k]! > limit) continue
        const end = Math.min(count, (k + 1) * RUN) * 5
        for (let i = k * RUN * 5; i < end; i += 5) {
          const rx = cx - segments[i]!
          const ry = cy - segments[i + 1]!
          const dx = segments[i + 2]!
          const dy = segments[i + 3]!
          let t = (rx * dx + ry * dy) * segments[i + 4]!
          t = t < 0 ? 0 : t > 1 ? 1 : t
          const ex = rx - t * dx
          const ey = ry - t * dy
          if (ex * ex + ey * ey > square) continue
          near[used] = segments[i]!
          near[used + 1] = segments[i + 1]!
          near[used + 2] = dx
          near[used + 3] = dy
          near[used + 4] = segments[i + 4]!
          used += 5
        }
      }
      let lowest = Infinity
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
            const from = ex * ex + ey * ey
            if (from < shortest) {
              shortest = from
              side = dx * ry - dy * rx
            }
          }
          const at = row * cols + col
          // Closed sheets can have sharp ends, where the nearest segment says nothing about the side.
          const inside = closed ? out[at]! > 0 : side >= 0
          const distance = inside ? Math.sqrt(shortest) : -Math.sqrt(shortest)
          out[at] = distance
          if (distance < lowest) lowest = distance
        }
      }
      if (lowest > hides) hidden[block] = 1
    }
  }
  return out
}

/** The width of the bright line on an edge, in pixels. */
const hairlineOf = (scale: number) => scale / 720

/** A circle around each run of segments: its middle and its radius. */
function circlesOf(segments: Float64Array, count: number, runs: number): Float64Array {
  const circles = new Float64Array(runs * 3)
  for (let k = 0; k < runs; k++) {
    const from = k * RUN
    const to = Math.min(count, from + RUN)
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let i = from; i < to; i++) {
      const x = segments[i * 5]!
      const y = segments[i * 5 + 1]!
      const endX = x + segments[i * 5 + 2]!
      const endY = y + segments[i * 5 + 3]!
      x0 = Math.min(x0, x, endX)
      y0 = Math.min(y0, y, endY)
      x1 = Math.max(x1, x, endX)
      y1 = Math.max(y1, y, endY)
    }
    circles[k * 3] = (x0 + x1) / 2
    circles[k * 3 + 1] = (y0 + y1) / 2
    circles[k * 3 + 2] = Math.hypot(x1 - x0, y1 - y0) / 2
  }
  return circles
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
  /** Lines of corners lie this far below the cells, so that they pass through no point of the curve. */
  const BELOW = 1e-3
  const crossings: { x: number; turn: number }[][] = Array.from({ length: rows }, () => [])
  for (let i = 0; i < points; i++) {
    const j = i + 1 === points ? 0 : i + 1
    const y0 = curve[i * 2 + 1]! * scale
    const y1 = curve[j * 2 + 1]! * scale
    if (y0 === y1) continue
    const x0 = curve[i * 2]! * scale
    const x1 = curve[j * 2]! * scale
    const first = Math.max(0, Math.ceil((Math.min(y0, y1) - BELOW) / CELL))
    const last = Math.min(rows, Math.ceil((Math.max(y0, y1) - BELOW) / CELL))
    for (let row = first; row < last; row++) {
      const y = row * CELL + BELOW
      crossings[row]!.push({
        x: x0 + ((y - y0) / (y1 - y0)) * (x1 - x0),
        turn: y1 > y0 ? 1 : -1,
      })
    }
  }
  for (const [row, hits] of crossings.entries()) {
    hits.sort((a, b) => a.x - b.x)
    let next = 0
    let winding = 0
    for (let col = 0; col < cols; col++) {
      while (next < hits.length && hits[next]!.x <= col * CELL) winding += hits[next++]!.turn
      out[row * cols + col] = winding === 0 ? -1 : 1
    }
  }
}

/** The numbers of a layer that the painting reads, in the order it reads them. */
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
    ...layer.light,
  )

/** The background at every corner. */
function backgroundCorners(
  out: Float32Array,
  cols: number,
  rows: number,
  scale: number,
  table: Float32Array,
): void {
  for (let row = 0, to = 0; row < rows; row++) {
    const ny = ((row * CELL) / scale) * 0.8
    for (let col = 0; col < cols; col++, to += 3) {
      const p = ny + ((col * CELL) / scale) * 0.1
      const from = ((p >= 1 ? 1 : p) * LAST + 0.5) | 0
      out[to] = table[from * 3]!
      out[to + 1] = table[from * 3 + 1]!
      out[to + 2] = table[from * 3 + 2]!
    }
  }
}

/**
 * One sheet, or the shadow it casts, at every corner. The result only holds for cells that the edge
 * does not cross, which is where it is used.
 */
function layerCorners(
  out: Float32Array,
  cols: number,
  rows: number,
  scale: number,
  lut: Float32Array,
  settings: Float64Array,
  distances: Float32Array,
): void {
  const g0 = settings[0]!
  const gd = settings[1]! / scale
  const gx = (settings[2]! * CELL) / scale
  const gy = (settings[3]! * CELL) / scale
  const alpha = settings[4]!
  const shadow = settings[5]!
  const reach = settings[6]! * scale
  const glow = settings[7]!
  const glowDepth = settings[8]! * scale
  const red = settings[10]!
  const green = settings[11]!
  const blue = settings[12]!
  for (let row = 0, at = 0; row < rows; row++) {
    const across = g0 + gy * row
    for (let col = 0; col < cols; col++, at++) {
      const distance = distances[at]!
      if (distance <= -reach) continue
      const to = at * 3
      if (distance <= 0) {
        const t = 1 + distance / reach
        const keep = 1 - shadow * t * t * t
        out[to] = out[to]! * keep
        out[to + 1] = out[to + 1]! * keep
        out[to + 2] = out[to + 2]! * keep
        continue
      }
      const p = across + gd * distance + gx * col
      const from = ((p <= 0 ? 0 : p >= 1 ? 1 : p) * LAST + 0.5) | 0
      let r = lut[from * 3]!
      let g = lut[from * 3 + 1]!
      let b = lut[from * 3 + 2]!
      if (distance < glowDepth) {
        const t = 1 - distance / glowDepth
        const light = glow * t * t * t
        r += (red - r) * light
        g += (green - g) * light
        b += (blue - b) * light
      }
      out[to] = out[to]! + (r - out[to]!) * alpha
      out[to + 1] = out[to + 1]! + (g - out[to + 1]!) * alpha
      out[to + 2] = out[to + 2]! + (b - out[to + 2]!) * alpha
    }
  }
}

/**
 * Finds the cells that a visible edge crosses, and for every cell the lowest sheet that can be
 * seen.
 */
function findEdges(
  edges: Uint8Array,
  lowest: Uint8Array,
  cols: number,
  rows: number,
  scale: number,
  opaque: boolean,
  index: number,
  distances: Float32Array,
): void {
  const hairline = Math.max(hairlineOf(scale), 0.5)
  for (let row = 0, cell = 0; row < rows - 1; row++) {
    for (let col = 0, at = row * cols; col < cols - 1; col++, at++, cell++) {
      const a = distances[at]!
      const b = distances[at + 1]!
      const c = distances[at + cols]!
      const d = distances[at + cols + 1]!
      const low = Math.min(a, b, c, d)
      if (low >= hairline) {
        if (opaque) {
          edges[cell] = 0
          lowest[cell] = index
        }
      } else if (Math.max(a, b, c, d) > -0.5) {
        edges[cell] = 1
        // Nothing under a sheet that hides the whole cell has to be painted.
        if (opaque && low > 1) lowest[cell] = index
      }
    }
  }
}

/** The background under one cell, pixel by pixel. */
function paintBackground(
  out: Float32Array,
  scale: number,
  table: Float32Array,
  x0: number,
  y0: number,
): void {
  for (let y = 0, to = 0; y < CELL; y++) {
    const ny = ((y0 + y + 0.5) / scale) * 0.8
    for (let x = 0; x < CELL; x++, to += 3) {
      const p = ny + ((x0 + x + 0.5) / scale) * 0.1
      const from = ((p >= 1 ? 1 : p) * LAST + 0.5) | 0
      out[to] = table[from * 3]!
      out[to + 1] = table[from * 3 + 1]!
      out[to + 2] = table[from * 3 + 2]!
    }
  }
}

/**
 * One sheet, or the shadow it casts, over one cell, pixel by pixel. `a` to `d` are the distances at
 * the cell's corners.
 */
function paintLayer(
  out: Float32Array,
  scale: number,
  lut: Float32Array,
  settings: Float64Array,
  x0: number,
  y0: number,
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
  const lightRed = settings[10]!
  const lightGreen = settings[11]!
  const lightBlue = settings[12]!
  const nearest = Math.min(a, b, c, d)
  const hairline = hairlineOf(scale)
  const shaded = nearest < 0.5 && shadow > 0
  const lit = nearest < glowDepth * scale || nearest < hairline
  for (let y = 0, to = 0; y < CELL; y++) {
    const fy = (y + 0.5) / CELL
    const left = a + (c - a) * fy
    const step = (b + (d - b) * fy - left) / CELL
    const across = g0 + (gy * (y0 + y + 0.5)) / scale
    for (let x = 0; x < CELL; x++, to += 3) {
      const distance = left + step * (x + 0.5)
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
      const p = across + gd * depth + (gx * (x0 + x + 0.5)) / scale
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
        r += (lightRed - r) * light
        g += (lightGreen - g) * light
        bl += (lightBlue - bl) * light
      }
      const cover = (distance >= 0.5 ? 1 : distance + 0.5) * alpha
      out[to] = red + (r - red) * cover
      out[to + 1] = green + (g - green) * cover
      out[to + 2] = blue + (bl - blue) * cover
    }
  }
}

/**
 * Paints the sheets, back to front, over a background gradient. Colors change slowly except at the
 * edges of the sheets, so only the cells that an edge crosses are painted pixel by pixel. The
 * others are painted at their corners, and the output blends between those.
 */
export function render(
  width: number,
  height: number,
  background: Float32Array,
  layers: Layer[],
  output: Output,
): void {
  const scale = height
  const cols = Math.ceil(width / CELL) + 1
  const rows = Math.ceil(height / CELL) + 1
  const cells = (cols - 1) * (rows - 1)

  const hidden = new Uint8Array(Math.ceil(cols / BLOCK) * Math.ceil(rows / BLOCK))
  const grids: Float32Array[] = []
  for (let i = layers.length - 1; i >= 0; i--)
    grids[i] = distanceGrid(layers[i]!, cols, rows, scale, hidden)

  const settings = layers.map(settingsOf)
  const corners = new Float32Array(cols * rows * 3)
  const edges = new Uint8Array(cells)
  const lowest = new Uint8Array(cells).fill(NONE)
  backgroundCorners(corners, cols, rows, scale, background)
  for (const [i, layer] of layers.entries()) {
    layerCorners(corners, cols, rows, scale, layer.lut, settings[i]!, grids[i]!)
    findEdges(edges, lowest, cols, rows, scale, layer.alpha >= 1, i, grids[i]!)
  }

  const cell = new Float32Array(CELL * CELL * 3)
  for (let row = 0, at = 0; row < rows - 1; row++) {
    const y0 = row * CELL
    for (let col = 0; col < cols - 1; col++, at++) {
      const x0 = col * CELL
      const o = row * cols + col
      if (edges[at] === 0) {
        output.blend(x0, y0, corners, o * 3, (o + cols) * 3)
        continue
      }
      let first = lowest[at]!
      if (first === NONE) {
        paintBackground(cell, scale, background, x0, y0)
        first = 0
      }
      for (let i = first; i < layers.length; i++) {
        const numbers = settings[i]!
        const g = grids[i]!
        const a = g[o]!
        const b = g[o + 1]!
        const c = g[o + cols]!
        const d = g[o + cols + 1]!
        if (Math.max(a, b, c, d) < -(numbers[6]! * scale + 1)) continue
        paintLayer(cell, scale, layers[i]!.lut, numbers, x0, y0, a, b, c, d)
      }
      output.copy(x0, y0, cell)
    }
  }
}
