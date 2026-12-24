import { gradient, lift, mix, type RGB } from "./color"
import type { Layer } from "./raster"

/** Width of the picture in units of its height. */
export const ASPECT = 16 / 9
const TAU = Math.PI * 2

/** Seconds since the intro began (Infinity once settled) and the position in the endless loop. */
export interface Moment {
  t: number
  /** 0..1, wraps. The still is phase 0; the intro runs up to it from below. */
  phase: number
}

/** How a theme colors and varies a scene. */
export interface Look {
  /** Sheet colors, back to front. */
  sheets: RGB[]
  /** What the sheets fade into: usually the theme background. */
  shade: RGB
  light: boolean
  mirror?: boolean
  /** Varies proportions between themes that share a composition. */
  seed?: number
  /** Tone of the picture: 1 is the default depth of shadow and light. */
  relief?: number
}

/** Length of the opening animation. */
export const INTRO_SECONDS = 5
const GROW = 3.1
const SPREAD = 1.5

const easeOut = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - (1 - x) ** 4)
const easeInOut = (x: number) =>
  x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2
/** Quick but not abrupt start, long landing. */
const ease = (x: number) => easeOut(0.35 * easeInOut(x) + 0.65 * Math.min(1, Math.max(0, x)))

const grow = (m: Moment, i: number, n: number) =>
  ease((m.t - 0.15 - (SPREAD * i) / Math.max(1, n - 1)) / GROW)

const rand = (seed: number, i: number) => {
  const s = Math.sin(seed * 127.1 + i * 311.7 + 17.3) * 43758.5453
  return s - Math.floor(s)
}
const vary = (seed: number, i: number, amount: number) => (rand(seed, i) * 2 - 1) * amount

/** Slow drift, periodic in phase. */
const drift = (m: Moment, s: number, k: number, offset: number) =>
  Math.sin(TAU * (s * k + offset + m.phase)) * 0.7 +
  Math.sin(TAU * (s * k * 0.6 + offset * 1.7 - m.phase)) * 0.3

type Point = [number, number]

function spline(points: Point[], samples = 260): Float64Array {
  const out = new Float64Array(samples * 2)
  const at = (i: number) => points[Math.min(points.length - 1, Math.max(0, i))]!
  for (let k = 0; k < samples; k++) {
    const p = (k / (samples - 1)) * (points.length - 1)
    const i = Math.min(points.length - 2, Math.floor(p)),
      t = p - i
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    for (let j = 0; j < 2; j++) {
      out[k * 2 + j] =
        0.5 *
        (2 * b[j]! +
          (c[j]! - a[j]!) * t +
          (2 * a[j]! - 5 * b[j]! + 4 * c[j]! - d[j]!) * t * t +
          (3 * b[j]! - a[j]! - 3 * c[j]! + d[j]!) * t ** 3)
    }
  }
  return out
}

/** Evens out the bends a spline leaves between unevenly spaced points. The ends stay put. */
function relax(curve: Float64Array, passes = 90): Float64Array {
  let from = curve
  for (let p = 0; p < passes; p++) {
    const to = from.slice()
    for (let i = 2; i < from.length - 2; i++)
      to[i] = 0.25 * from[i - 2]! + 0.5 * from[i]! + 0.25 * from[i + 2]!
    from = to
  }
  return from
}

function sample(fn: (s: number) => Point, samples = 260, wrap = false): Float64Array {
  const out = new Float64Array(samples * 2)
  for (let k = 0; k < samples; k++)
    [out[k * 2], out[k * 2 + 1]] = fn(k / (wrap ? samples : samples - 1))
  return out
}

/**
 * Closes an edge through points outside the picture, in short steps so distances stay cheap to
 * find.
 */
function enclose(edge: Float64Array, around: Point[]): Float64Array {
  const out = Array.from(edge),
    n = edge.length
  const path: Point[] = [[edge[n - 2]!, edge[n - 1]!], ...around, [edge[0]!, edge[1]!]]
  for (let i = 0; i + 1 < path.length; i++) {
    const [[x0, y0], [x1, y1]] = [path[i]!, path[i + 1]!]
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.06))
    for (let k = 1; k <= steps; k++)
      if (i + 2 < path.length || k < steps)
        out.push(x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps)
  }
  return Float64Array.from(out)
}

const tables = new Map<string, Float32Array>()
const table = (stops: RGB[]) => {
  const key = stops.join("|")
  let lut = tables.get(key)
  if (!lut) tables.set(key, (lut = gradient(stops)))
  return lut
}

/** What a scene may set on a sheet. The rest follows from the theme. */
type Options = Partial<
  Pick<Layer, "closed" | "g0" | "gd" | "gx" | "gy" | "alpha" | "glow" | "glowDepth">
>

function sheet(look: Look, i: number, curve: Float64Array, over: Options = {}): Layer {
  const n = look.sheets.length,
    base = look.sheets[i % n]!
  const relief = look.relief ?? 1
  // Each sheet leans towards its neighbours' hues, so the picture reads as one light and not as cut paper.
  const bright = lift(
    mix(base, look.sheets[Math.max(0, i - 1)]!, 0.22),
    (look.light ? 0.03 : 0.055) * relief,
  )
  const deep = mix(
    mix(base, look.sheets[Math.min(n - 1, i + 1)]!, 0.25),
    look.shade,
    (look.light ? 0.2 : 0.4) * relief,
  )
  // Written out field by field, so that every layer has the same shape and the painting stays fast.
  return {
    curve,
    closed: over.closed ?? false,
    lut: table([bright, base, mix(base, deep, 0.6), deep]),
    g0: over.g0 ?? 0,
    gd: over.gd ?? 1.1,
    gx: over.gx ?? 0,
    gy: over.gy ?? 0,
    alpha: over.alpha ?? 1,
    shadow: (look.light ? 0.1 : 0.22) * relief,
    shadowReach: look.light ? 0.07 : 0.1,
    glow: over.glow ?? (look.light ? 0.14 : 0.07) * relief,
    glowDepth: over.glowDepth ?? 0.06,
    rim: look.light ? 0.45 : 0.2,
  }
}

/** The name of a composition. */
export type SceneName = "bloom" | "curves" | "dunes" | "orbits" | "ribbons" | "shell" | "silk"
/** Lays out the sheets of a composition at one moment. */
export type Scene = (look: Look, m: Moment) => Layer[]

/** Long overlapping swells, as in Big Sur. */
const dunes: Scene = (look, m) => {
  const n = look.sheets.length,
    seed = look.seed ?? 1
  return look.sheets.map((_, i) => {
    const f = i / (n - 1),
      g = grow(m, i, n),
      way = i % 2 ? -1 : 1
    const base = 0.3 + 0.62 * f ** 1.05 + vary(seed, i, 0.025)
    const amp = (0.17 - 0.07 * f) * (1 + (1 - g) * 1.1),
      p = rand(seed, i + 40)
    return sheet(
      look,
      i,
      sample((s) => {
        const x = -0.15 + s * (ASPECT + 0.3)
        const u = x / ASPECT
        const y =
          base +
          way * amp * Math.cos(Math.PI * (u * 1.25 + p * 0.5)) +
          0.045 * Math.sin(TAU * (u * 0.9 + p + (1 - g) * 0.35))
        return [x, y + (1 - g) * (1.15 - base * 0.5) + 0.013 * drift(m, u, 0.75, p + i * 0.13)]
      }),
      { gd: 1.5, gx: 0.36 * way, g0: way > 0 ? -0.2 : 0.42, alpha: i % 3 === 1 ? 0.86 : 1 },
    )
  })
}

/** Petals opening from below the lower edge, as in Ventura. */
const bloom: Scene = (look, m) => {
  const n = look.sheets.length,
    seed = look.seed ?? 1,
    layers: Layer[] = []
  const cx = ASPECT * 0.5 + vary(seed, 3, 0.06),
    cy = 1.3
  const petals: { angle: number; size: number; color: number }[] = []
  // Rings from the back to the front, each opening from its outer pair to its middle petal.
  const rings = [
    { count: 4, reach: 1.24, step: 0.36, first: 0 },
    { count: 3, reach: 0.94, step: 0.4, first: 0.42 },
    { count: 2, reach: 0.66, step: 0.46, first: 0.8 },
  ]
  for (const { count, reach, step, first } of rings) {
    for (let k = count - 1; k >= 0; k--) {
      for (const side of k === 0 ? [0] : [-1, 1]) {
        petals.push({
          angle: side * k * step,
          size: reach * (1 + 0.035 * k),
          color: first + ((count - 1 - k) / (count - 1)) * 0.3,
        })
      }
    }
  }
  petals.forEach((p, i) => {
    const g = grow(m, i, petals.length)
    const sway = 0.018 * drift(m, 0, 0, i * 0.13 + seed * 0.2)
    const a = p.angle * g + sway + (1 - g) * 0.25,
      len = p.size * (0.05 + 0.95 * g),
      wide = p.size * 0.27 * (0.35 + 0.65 * g)
    const [sin, cos] = [Math.sin(a), Math.cos(a)]
    layers.push(
      sheet(
        look,
        Math.min(n - 1, Math.round(p.color * (n - 1))),
        sample(
          (s) => {
            const q = TAU * s
            // A petal: narrow at the root, widest two thirds up, round at the tip.
            const v = (1 - Math.cos(q)) / 2,
              u = Math.sin(q) * (0.5 + 0.55 * v)
            const lx = -u * wide * 1.35,
              ly = v * len
            return [cx + lx * cos + ly * sin, cy + lx * sin - ly * cos]
          },
          280,
          true,
        ),
        {
          closed: true,
          gd: 0.25,
          gx: -0.16 * Math.sin(p.angle),
          gy: 0.95,
          g0: 0.95 * (p.size - 1.3) + 0.14 * Math.sin(p.angle) + 0.02,
          glowDepth: 0.1,
          glow: (look.light ? 0.3 : 0.15) * (look.relief ?? 1),
          alpha: 0.88,
        },
      ),
    )
  })
  return layers
}

/** Great discs setting behind a lower corner, each off the last one's center. */
const orbits: Scene = (look, m) => {
  const n = look.sheets.length,
    seed = look.seed ?? 1
  return look.sheets.map((_, i) => {
    const f = i / (n - 1),
      g = grow(m, i, n)
    const r = (1.3 - 1.0 * f ** 0.86 + vary(seed, i, 0.02)) * (0.02 + 0.98 * g)
    // The centers walk along an arc, so the bands pinch on one side and open on the other.
    const a = 2.5 * f + seed * 0.35
    const cx = 1.3 + 0.13 * Math.cos(a) + (1 - g) * 0.25,
      cy = 1.06 + 0.1 * Math.sin(a) + (1 - g) * 0.5
    const sx = 0.012 * drift(m, 0, 0, i * 0.21),
      sy = 0.012 * drift(m, 0, 0, i * 0.21 + 0.25)
    return sheet(
      look,
      i,
      sample(
        (s) => {
          const q = TAU * s,
            rr = r * (1 + 0.012 * Math.sin(2 * q + TAU * (m.phase + i * 0.17)))
          return [cx + Math.cos(q) * rr * 1.08 + sx, cy + Math.sin(q) * rr + sy]
        },
        320,
        true,
      ),
      {
        closed: true,
        gd: 0.5,
        gx: 0.3,
        gy: 0.75,
        g0: -0.24 - 0.3 * f - 0.35 * (1 - r),
        alpha: i === 1 || i === 2 ? 0.86 : 1,
      },
    )
  })
}

/** Bands that cross the picture and turn over, as in Monterey. They rise as thin threads and open. */
const ribbons: Scene = (look, m) => {
  const n = look.sheets.length,
    seed = look.seed ?? 1
  return look.sheets.map((_, i) => {
    const f = i / (n - 1),
      g = grow(m, i, n),
      p = rand(seed, i + 5)
    const mid = 0.36 + 0.62 * f + vary(seed, i, 0.03),
      half = (0.185 - 0.03 * f) * (0.04 + 0.96 * g)
    const path = (u: number) =>
      mid -
      0.34 * (u - 0.5) * (1 + 1.2 * (1 - g)) +
      0.15 * Math.sin(TAU * (u * 0.72 + 0.12 * i + seed * 0.1 + (1 - g) * 0.3)) +
      (1 - g) * (1.75 - mid) +
      0.012 * drift(m, u, 0.8, p)
    const wide = (u: number) =>
      half * (0.2 + 0.8 * Math.sin(Math.PI * (u + 0.19 * i + p * 0.3)) ** 2) +
      0.006 * g * drift(m, u, 1, p + 0.4)
    return sheet(
      look,
      i,
      sample(
        (s) => {
          const down = s < 0.5,
            x = -0.25 + (ASPECT + 0.5) * (down ? s * 2 : 2 - s * 2),
            u = x / ASPECT
          return [x, path(u) + (down ? -1 : 1) * wide(u)]
        },
        420,
        true,
      ),
      {
        closed: true,
        gd: 1.1,
        gx: (i % 2 ? -1 : 1) * 0.42,
        g0: i % 2 ? 0.7 : -0.05,
        alpha: i % 3 === 1 ? 0.85 : 1,
      },
    )
  })
}

/** Sweeps and domes whose legs cross on the way down, closest to Ristretto's Color Curves. */
const CURVES: { points: Point[]; alpha?: number; gx?: number }[] = [
  {
    points: [
      [-0.3, 1.02],
      [0, 0.83],
      [0.2, 0.68],
      [0.39, 0.47],
      [0.55, 0.28],
      [0.74, 0.1],
      [0.98, -0.07],
      [1.4, -0.3],
      [2.3, -0.6],
    ],
    gx: 0.25,
  },
  {
    points: [
      [-0.08, 1.18],
      [0.12, 1.0],
      [0.3, 0.81],
      [0.48, 0.6],
      [0.67, 0.42],
      [0.92, 0.26],
      [1.22, 0.11],
      [1.55, -0.02],
      [2.3, -0.24],
    ],
    gx: -0.25,
  },
  {
    points: [
      [-0.4, 1.2],
      [-0.05, 0.94],
      [0.2, 0.77],
      [0.46, 0.61],
      [0.72, 0.5],
      [1.0, 0.44],
      [1.4, 0.45],
      [2.3, 0.62],
    ],
    alpha: 0.62,
    gx: 0.45,
  },
  {
    points: [
      [0.23, 1.3],
      [0.29, 1.02],
      [0.37, 0.83],
      [0.5, 0.67],
      [0.68, 0.52],
      [0.92, 0.395],
      [1.2, 0.325],
      [1.5, 0.23],
      [1.82, 0.13],
      [2.3, 0.03],
    ],
    gx: 0.3,
  },
  {
    points: [
      [0.55, 1.3],
      [0.72, 0.68],
      [0.9, 0.48],
      [1.08, 0.365],
      [1.28, 0.3],
      [1.5, 0.285],
      [1.8, 0.325],
      [2.3, 0.46],
    ],
    gx: 0.1,
  },
  {
    points: [
      [0.13, 1.32],
      [0.36, 0.99],
      [0.52, 0.79],
      [0.7, 0.605],
      [0.9, 0.455],
      [1.12, 0.365],
      [1.38, 0.335],
      [1.62, 0.35],
      [1.85, 0.4],
      [2.3, 0.55],
    ],
    gx: 0.2,
  },
  {
    points: [
      [-0.1, 1.3],
      [0.17, 1.02],
      [0.37, 0.84],
      [0.55, 0.71],
      [0.75, 0.6],
      [0.97, 0.525],
      [1.2, 0.5],
      [1.46, 0.54],
      [1.7, 0.63],
      [1.95, 0.77],
      [2.3, 1.02],
    ],
    alpha: 0.86,
    gx: 0.2,
  },
  {
    points: [
      [0.33, 1.28],
      [0.42, 0.98],
      [0.53, 0.82],
      [0.69, 0.71],
      [0.87, 0.645],
      [1.04, 0.627],
      [1.23, 0.655],
      [1.42, 0.74],
      [1.6, 0.88],
      [1.74, 1.05],
      [1.84, 1.28],
    ],
    gx: 0.3,
  },
  {
    points: [
      [0.24, 1.25],
      [0.42, 0.99],
      [0.59, 0.855],
      [0.76, 0.785],
      [0.91, 0.765],
      [1.05, 0.79],
      [1.18, 0.86],
      [1.27, 0.97],
      [1.33, 1.25],
    ],
    gx: 0.3,
  },
  {
    points: [
      [0.28, 1.25],
      [0.46, 0.99],
      [0.62, 0.875],
      [0.76, 0.825],
      [0.89, 0.815],
      [1.02, 0.845],
      [1.12, 0.91],
      [1.18, 1.0],
      [1.22, 1.25],
    ],
    gx: 0.1,
  },
]
const curves: Scene = (look, m) =>
  CURVES.map(({ points, alpha = 1, gx = 0 }, i) => {
    const g = grow(m, i, CURVES.length),
      last = points.length - 1
    // Unfolds from the lower corner: low and flat first, then up to its full height.
    const edge = relax(
      spline(
        points.map(([x, y], k) => {
          const height = 1.12 + (y - 1.12) * g
          return [
            x + (1 - g) * 0.35 * (k / last - 0.5),
            height + (1 - g) * 0.3 + 0.013 * drift(m, k / last, 0.8, i * 0.17),
          ]
        }),
      ),
    )
    return sheet(
      look,
      i,
      enclose(edge, [
        [Math.max(2.4, edge[edge.length - 2]!), 3.2],
        [-0.8, 3.2],
      ]),
      { closed: true, gd: 0.75, gx, g0: gx < 0 ? 0.4 : -0.05, alpha },
    )
  })

/** Upright folds of cloth falling across the picture. */
const silk: Scene = (look, m) => {
  const n = look.sheets.length,
    seed = look.seed ?? 1
  return look.sheets.map((_, i) => {
    const f = i / (n - 1),
      g = grow(m, i, n),
      p = rand(seed, i + 60)
    const base = 0.5 + 1.16 * f + vary(seed, i, 0.03),
      amp = 0.17 - 0.05 * f
    return sheet(
      look,
      i,
      // Travels upwards, so the sheet lies to the right of its edge.
      sample((s) => {
        const y = 1.2 - s * 1.4
        const x =
          base +
          0.42 * (0.5 - y) +
          amp * Math.sin(TAU * (y * 0.62 + 0.09 * i + seed * 0.17 + (1 - g) * 0.3))
        return [x + (1 - g) * (ASPECT + 0.5 - base * 0.6) + 0.013 * drift(m, y, 0.8, p), y]
      }),
      { gd: 1.7, gy: 0.5, g0: -0.2, alpha: i % 3 === 1 ? 0.88 : 1 },
    )
  })
}

/** Blades turning around a lower corner, like a shell. */
const shell: Scene = (look, m) => {
  const n = look.sheets.length,
    seed = look.seed ?? 1
  const cx = 0.3 + vary(seed, 1, 0.05),
    cy = 1.1
  return look.sheets.map((_, i) => {
    const f = i / (n - 1),
      g = grow(m, i, n)
    // Blades start folded away below the lower edge and turn up into place.
    const rest = -2.12 + 2.0 * f + vary(seed, i, 0.03)
    const start = rest + (1 - g) * (0.8 - rest) + 0.013 * drift(m, 0, 0, i * 0.12)
    const edge = sample((s) => {
      const r = s * 2.6
      // Each blade bends more the farther it reaches.
      const a =
        start + 0.62 * Math.sin(Math.min(1.9, r) * 0.95) + 0.012 * drift(m, s, 1.2, i * 0.15)
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.98]
    }, 260)
    return sheet(
      look,
      i,
      enclose(edge, [
        [3.6, Math.min(edge[edge.length - 1]!, 3.4)],
        [3.6, 3.6],
        [cx, 3.6],
      ]),
      { closed: true, gd: 1.3, gx: 0.3, gy: 0.3, g0: -0.3, alpha: i % 3 === 1 ? 0.88 : 1 },
    )
  })
}

/** Every composition, by the name its files get. */
export const scenes: ReadonlyMap<SceneName, Scene> = new Map<SceneName, Scene>([
  ["bloom", bloom],
  ["curves", curves],
  ["dunes", dunes],
  ["orbits", orbits],
  ["ribbons", ribbons],
  ["shell", shell],
  ["silk", silk],
])

/** The sheets of a scene at one moment, back to front. */
export function compose(name: SceneName, look: Look, m: Moment): Layer[] {
  const layers = scenes.get(name)!(look, m)
  if (!look.mirror) return layers
  for (const l of layers) {
    const n = l.curve.length / 2,
      flipped = new Float64Array(l.curve.length)
    for (let k = 0; k < n; k++) {
      flipped[k * 2] = ASPECT - l.curve[(n - 1 - k) * 2]!
      flipped[k * 2 + 1] = l.curve[(n - 1 - k) * 2 + 1]!
    }
    l.curve = flipped
    l.g0 += l.gx * ASPECT
    l.gx = -l.gx
  }
  return layers
}
