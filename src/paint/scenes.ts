import type { SceneName } from "./catalog"
import { brightness, gradient, intensify, lift, mix, type RGB } from "./color"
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

/** The colors of a theme, arranged for one scene. */
export interface Look {
  /** Sheet colors, back to front. */
  sheets: RGB[]
  /** What the sheets fade into. */
  shade: RGB
  /** What lies behind all of them. */
  background: RGB
  light: boolean
  /** Whether to paint for an HDR screen, with light and colors that sRGB does not have. */
  hdr: boolean
}

/** Length of the opening animation. */
export const INTRO_SECONDS = 5
/** When the sheets set off, and how long they take. All of them move together. */
const [START, GROW] = [0.1, 4.8]
/**
 * How much farther the front sheet comes than the back one, so that the sheets fan out as they
 * arrive.
 */
const FAN = 0.25

/**
 * Quick but not abrupt start, and a long landing: every moment is slower than the one before by
 * about the same share, until only the pace of the loop is left.
 */
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - (1 - x) ** 4 * (1 + 4 * x))

/** How far the opening is: 0 before it, 1 once everything is in place. */
const grow = (m: Moment) => ease((m.t - START) / GROW)

/** How far an edge drifts from its place, in units of the picture's height. The same in every scene. */
const DRIFT = 0.055
/** Waves of the drift along one height of edge. */
const RIPPLE = 0.45

/** Moves an edge back and forth across itself, in slow waves that come round once per loop. */
function sway(edge: Float64Array, m: Moment, offset: number): Float64Array {
  const out = new Float64Array(edge.length),
    last = edge.length - 2
  let along = 0
  for (let i = 0; i <= last; i += 2) {
    const [from, to] = [Math.max(0, i - 2), Math.min(last, i + 2)]
    const dx = edge[to]! - edge[from]!,
      dy = edge[to + 1]! - edge[from + 1]!
    const length = Math.hypot(dx, dy) || 1
    if (i > 0) along += Math.hypot(edge[i]! - edge[i - 2]!, edge[i + 1]! - edge[i - 1]!)
    const wave =
      Math.sin(TAU * (along * RIPPLE + offset + m.phase)) * 0.7 +
      Math.sin(TAU * (along * RIPPLE * 0.6 + offset * 1.7 - m.phase)) * 0.3
    out[i] = edge[i]! - (dy / length) * DRIFT * wave
    out[i + 1] = edge[i + 1]! + (dx / length) * DRIFT * wave
  }
  return out
}

type Point = [number, number]

/**
 * A curve led by its points. It passes close to them instead of through them, and in return it
 * bends evenly all the way (a uniform cubic B-spline). It starts at the first point and ends at the
 * last.
 */
function spline(points: Point[], samples = 260): Float64Array {
  const last = points.length - 1
  const out = new Float64Array(samples * 2)
  // Past either end the points go on in a straight line.
  const at = (i: number, j: 0 | 1) =>
    i < 0
      ? 2 * points[0]![j] - points[1]![j]
      : i > last
        ? 2 * points[last]![j] - points[last - 1]![j]
        : points[i]![j]
  for (let k = 0; k < samples; k++) {
    const p = (k / (samples - 1)) * last
    const i = Math.min(last - 1, Math.floor(p)),
      t = p - i
    const [a, b, c, d] = [
      (1 - t) ** 3 / 6,
      (3 * t ** 3 - 6 * t * t + 4) / 6,
      (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6,
      t ** 3 / 6,
    ]
    for (const j of [0, 1] as const)
      out[k * 2 + j] = a * at(i - 1, j) + b * at(i, j) + c * at(i + 1, j) + d * at(i + 2, j)
  }
  return out
}

/**
 * Closes an edge through points outside the picture, in short steps so distances stay cheap to
 * find.
 */
function enclose(edge: Float64Array, corners: Point[]): Float64Array {
  const out = Array.from(edge),
    n = edge.length
  // Takes the corners in the order that makes the shorter way round, so the outline never crosses itself.
  const wayRound = ([a, b]: Point[]) =>
    Math.hypot(a![0] - edge[n - 2]!, a![1] - edge[n - 1]!) +
    Math.hypot(b![0] - edge[0]!, b![1] - edge[1]!)
  const back = corners.toReversed()
  const around = wayRound(back) < wayRound(corners) ? back : corners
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

/**
 * A few points that go on in a straight line from the end of an edge, past `to` and away from
 * `from`.
 */
function beyond(from: Point, to: Point): Point[] {
  const step = 0.06 / (Math.hypot(to[0] - from[0], to[1] - from[1]) || 1)
  return Array.from({ length: 50 }, (_, i) => [
    to[0] + (to[0] - from[0]) * step * (i + 1),
    to[1] + (to[1] - from[1]) * step * (i + 1),
  ])
}

const pointsOf = (edge: Float64Array): Point[] =>
  Array.from({ length: edge.length / 2 }, (_, i) => [edge[i * 2]!, edge[i * 2 + 1]!])

/** Closes two edges that run side by side into a strip whose ends lie far outside the picture. */
function strip(edge: Float64Array, far: Float64Array): Float64Array {
  const [there, back] = [pointsOf(edge), pointsOf(far).toReversed()]
  return Float64Array.from(
    [there, back]
      .flatMap((line) => [
        ...line,
        ...beyond(line.at(-2)!, line.at(-1)!),
        ...(line === there
          ? beyond(back[1]!, back[0]!)
          : beyond(there[1]!, there[0]!)
        ).toReversed(),
      ])
      .flat(),
  )
}

/** Turns an edge round a point and draws it closer to it. */
function fold(edge: Float64Array, [x, y]: Point, angle: number, size: number): Float64Array {
  const [cos, sin] = [Math.cos(angle) * size, Math.sin(angle) * size]
  const out = new Float64Array(edge.length)
  for (let i = 0; i < edge.length; i += 2) {
    const [dx, dy] = [edge[i]! - x, edge[i + 1]! - y]
    out[i] = x + dx * cos - dy * sin
    out[i + 1] = y + dx * sin + dy * cos
  }
  return out
}

/** How much of the sheets below a sheet hides: at least the first, and never more than the second. */
const [THIN, THICK] = [0.55, 0.68]
/** How far a color may go past what a screen shows before a sheet has to hide more. */
const TOLERANCE = 0.03

/**
 * The paint that gives a sheet its color over the one it usually lies on. Over any other sheet the
 * colors mix, so every piece where edges cross has a color of its own.
 */
function paintOver(color: RGB, below: RGB, thinnest: number): { base: RGB; alpha: number } {
  for (let alpha = thinnest; ; alpha += 0.05) {
    const base = color.map((c, k) => (c - (1 - alpha) * below[k]!) / alpha)
    if (alpha >= THICK || base.every((c) => c >= -TOLERANCE && c <= 1 + TOLERANCE)) {
      const [r = 0, g = 0, b = 0] = base.map((c) => Math.min(1, Math.max(0, c)))
      return { base: [r, g, b], alpha }
    }
  }
}

/** How much a sheet darkens the ones below it, right at its edge. */
const SHADOW = 0.045

const tables = new Map<string, Float32Array>()
const table = (stops: RGB[], vivid: number) => {
  const key = `${vivid}|${stops.join("|")}`
  let lut = tables.get(key)
  if (!lut) tables.set(key, (lut = gradient(stops, vivid)))
  return lut
}

/** How much stronger the colors of a sheet are in HDR. */
const VIVID = 1.25
/** How much more light than the sheet its edge has in HDR, and the most it can have, in whites. */
const [BRIGHTER, BRIGHTEST] = [8, 1.6]

/** The light along an edge, 0 to 255. In HDR it has the color of the sheet, brighter than white. */
function edgeLight(look: Look, base: RGB): [number, number, number] {
  if (!look.hdr) return [255, 255, 255]
  const [r, g, b] = intensify(base, VIVID, Math.min(BRIGHTER, BRIGHTEST / brightness(base)))
  return [r * 255, g * 255, b * 255]
}

function sheet(look: Look, base: RGB, curve: Float64Array, alpha: number, gx: number): Layer {
  // Flat colors, as in Ristretto's own wallpaper: a sheet only turns a little darker away from its edge.
  const bright = lift(base, look.light ? 0.012 : 0.02)
  const deep = mix(base, look.shade, look.light ? 0.1 : 0.2)
  // Written out field by field, so that every layer has the same shape and the painting stays fast.
  return {
    curve,
    closed: true,
    lut: table([bright, base, deep], look.hdr ? VIVID : 1),
    g0: gx < 0 ? 0.4 : -0.05,
    gd: 0.75,
    gx,
    gy: 0,
    alpha,
    // Just enough to lift a sheet off the ones below it. A thin bright line draws the edge, as in Ristretto's own wallpaper.
    shadow: look.light ? SHADOW / 4 : SHADOW,
    shadowReach: 0.035,
    light: edgeLight(look, base),
    glow: look.hdr ? 0.12 : 0,
    glowDepth: look.hdr ? 0.07 : 0.05,
    rim: look.hdr ? 0.9 : look.light ? 0.5 : 0.08,
  }
}

/** Where a sheet lies from its edge. */
interface Side {
  /** Corners outside the picture that close the sheet. */
  corners: Point[]
  /**
   * The way to where the sheet waits before it opens, on its own side so that its ends never show.
   * For a side with corners this is only the direction, and `distanceOf` says how far.
   */
  from: Point
}

const BELOW: Side = {
  corners: [
    [3.4, 4.6],
    [-1.6, 4.6],
  ],
  from: [0, 1],
}
const RIGHT: Side = {
  corners: [
    [5.4, 3.2],
    [5.4, -2.2],
  ],
  from: [1, 0],
}
/** For strips, which need no corners: they go on past the picture at both ends. */
const FROM_CORNER: Side = { corners: [], from: [0.85, 1.1] }
const FROM_TOP: Side = { corners: [], from: [0.6, -1.15] }
const LEFT: Side = {
  corners: [
    [-3.6, 3.2],
    [-3.6, -2.2],
  ],
  from: [-1, 0],
}

/** One sheet of a scene, as it rests once the opening is over. */
interface Shape {
  /** The edge, from one side of the picture to the other. */
  points: Point[]
  /** Where the sheet lies from its edge, and the side it comes in from. */
  side: Side
  /** The other edge of a strip. Without it, the sheet fills the picture up to its side. */
  far?: Point[]
  /** For the first strip of a ribbon: where the whole ribbon ends, and how many strips it has. */
  whole?: { far: Point[]; last: number }
  /**
   * For a petal, whose edge is a closed curve: how far it leans to the right. It unfolds from
   * `ROOT`.
   */
  lean?: number
  /** Which color it has, counted from the back. By default every sheet has its own. */
  color?: number
  /** Which sheet it lies on, when that is not the one before it on the same side. */
  over?: number
  /** How its color turns from left to right. */
  gx?: number
}

/** The sheets of a scene, from back to front. */
type Scene = Shape[]

/** How much farther the middle of an edge starts than its ends, so that it swings into place. */
const SWING = 0.35

/**
 * Sweeps and domes whose legs meet and cross in the lower corner, close to Ristretto's own
 * wallpaper.
 */
const curves: Scene = [
  {
    side: BELOW,
    points: [
      [-0.4, 0.6],
      [0, 0.36],
      [0.2, 0.23],
      [0.4, 0.08],
      [0.6, -0.07],
      [0.9, -0.24],
      [1.4, -0.42],
      [2.3, -0.6],
    ],
  },
  {
    side: BELOW,
    points: [
      [-0.4, 0.68],
      [0, 0.52],
      [0.3, 0.43],
      [0.62, 0.37],
      [0.97, 0.33],
      [1.35, 0.31],
      [1.8, 0.31],
      [2.3, 0.32],
    ],
  },
  {
    side: BELOW,
    points: [
      [-0.3, 1.24],
      [0, 0.86],
      [0.2, 0.59],
      [0.42, 0.36],
      [0.7, 0.16],
      [1, 0.02],
      [1.4, -0.09],
      [2.3, -0.25],
    ],
  },
  {
    side: BELOW,
    points: [
      [-0.2, 1.45],
      [0.06, 1],
      [0.21, 0.75],
      [0.4, 0.53],
      [0.66, 0.34],
      [0.98, 0.21],
      [1.36, 0.14],
      [1.8, 0.12],
      [2.3, 0.14],
    ],
  },
  {
    side: BELOW,
    points: [
      [-0.05, 1.45],
      [0.16, 1.04],
      [0.32, 0.8],
      [0.52, 0.58],
      [0.77, 0.4],
      [1.07, 0.31],
      [1.4, 0.3],
      [1.8, 0.41],
      [2.3, 0.65],
    ],
  },
  {
    side: BELOW,
    points: [
      [-0.4, 1.06],
      [0, 0.86],
      [0.3, 0.7],
      [0.6, 0.56],
      [0.9, 0.48],
      [1.2, 0.47],
      [1.5, 0.53],
      [1.8, 0.68],
      [2.3, 1.05],
    ],
  },
  {
    side: BELOW,
    points: [
      [0.03, 1.4],
      [0.21, 1.04],
      [0.4, 0.82],
      [0.65, 0.67],
      [0.94, 0.61],
      [1.23, 0.65],
      [1.49, 0.79],
      [1.71, 1.01],
      [1.95, 1.45],
    ],
  },
  {
    side: BELOW,
    points: [
      [-0.05, 1.42],
      [0.31, 1.04],
      [0.52, 0.87],
      [0.77, 0.79],
      [1.01, 0.8],
      [1.24, 0.91],
      [1.42, 1.08],
      [1.6, 1.45],
    ],
  },
]

/** Two walls of a canyon with the sky between them. */
const canyon: Scene = [
  {
    points: [
      [1.5, -0.35],
      [1.27, 0],
      [1.15, 0.25],
      [1.03, 0.5],
      [0.93, 0.72],
      [0.9, 0.95],
      [0.95, 1.35],
    ],
    side: RIGHT,
  },
  {
    points: [
      [1.95, -0.35],
      [1.62, 0],
      [1.47, 0.22],
      [1.36, 0.45],
      [1.2, 0.66],
      [1.06, 0.84],
      [1.0, 1.05],
      [1.0, 1.35],
    ],
    side: RIGHT,
  },
  {
    points: [
      [-0.3, -0.6],
      [0.18, -0.25],
      [0.42, 0],
      [0.6, 0.2],
      [0.74, 0.42],
      [0.87, 0.62],
      [1.02, 0.79],
      [1.22, 0.93],
      [1.5, 1.08],
      [1.9, 1.35],
    ],
    side: LEFT,
  },
  {
    points: [
      [-0.4, -0.12],
      [0, 0.04],
      [0.24, 0.16],
      [0.44, 0.3],
      [0.59, 0.48],
      [0.72, 0.67],
      [0.88, 0.84],
      [1.06, 0.98],
      [1.3, 1.16],
      [1.5, 1.35],
    ],
    side: LEFT,
  },
  {
    points: [
      [2.3, 0.12],
      [1.85, 0.38],
      [1.66, 0.55],
      [1.48, 0.74],
      [1.28, 0.88],
      [1.05, 0.98],
      [0.85, 1.12],
      [0.7, 1.35],
    ],
    side: RIGHT,
  },
  {
    points: [
      [-0.4, 0.26],
      [0, 0.36],
      [0.25, 0.45],
      [0.45, 0.57],
      [0.6, 0.73],
      [0.77, 0.89],
      [0.98, 1.05],
      [1.2, 1.35],
    ],
    side: LEFT,
  },
  {
    points: [
      [-0.4, 0.56],
      [0, 0.64],
      [0.24, 0.72],
      [0.44, 0.84],
      [0.62, 0.98],
      [0.85, 1.35],
    ],
    side: LEFT,
  },
]

/** Long petals that open from the lower edge. */
const petals: Scene = [
  {
    points: [
      [0.78, -0.5],
      [0.95, -0.16],
      [1.08, 0.14],
      [1.16, 0.44],
      [1.2, 0.74],
      [1.21, 1.04],
      [1.21, 1.35],
    ],
    side: LEFT,
  },
  {
    points: [
      [0.3, -0.45],
      [0.55, -0.14],
      [0.77, 0.14],
      [0.95, 0.43],
      [1.08, 0.73],
      [1.17, 1.04],
      [1.22, 1.35],
    ],
    side: LEFT,
  },
  {
    points: [
      [-0.5, -0.36],
      [-0.12, -0.12],
      [0.2, 0.1],
      [0.5, 0.33],
      [0.78, 0.58],
      [1.0, 0.83],
      [1.14, 1.08],
      [1.22, 1.35],
    ],
    side: LEFT,
  },
  {
    points: [
      [1.12, 1.35],
      [1.2, 1.02],
      [1.31, 0.72],
      [1.46, 0.44],
      [1.67, 0.16],
      [1.95, -0.1],
      [2.3, -0.35],
    ],
    side: RIGHT,
  },
  {
    points: [
      [-0.5, -0.08],
      [-0.05, 0.14],
      [0.24, 0.36],
      [0.47, 0.62],
      [0.64, 0.9],
      [0.76, 1.35],
    ],
    side: LEFT,
  },
  {
    points: [
      [1.24, 1.35],
      [1.35, 1.06],
      [1.5, 0.82],
      [1.7, 0.62],
      [1.95, 0.46],
      [2.35, 0.3],
    ],
    side: RIGHT,
  },
  {
    points: [
      [-0.5, 0.36],
      [-0.05, 0.52],
      [0.2, 0.68],
      [0.38, 0.87],
      [0.5, 1.08],
      [0.56, 1.35],
    ],
    side: LEFT,
  },
]

/** Long slopes that roll down from one side, with a strip of sky above them. */
const slopes: Scene = [
  {
    points: [
      [-0.6, -1.5],
      [0.4, -0.5],
      [0.8, -0.05],
      [1.12, 0.08],
      [1.45, 0.12],
      [1.8, 0.22],
      [2.4, 0.3],
    ],
    side: BELOW,
  },
  {
    points: [
      [-0.7, -1.3],
      [0.1, -0.42],
      [0.4, -0.1],
      [0.64, 0.1],
      [0.88, 0.18],
      [1.13, 0.23],
      [1.38, 0.33],
      [1.62, 0.4],
      [1.9, 0.44],
      [2.4, 0.58],
    ],
    side: BELOW,
  },
  {
    points: [
      [-0.7, -1.3],
      [-0.1, -0.42],
      [0.2, -0.12],
      [0.46, 0.06],
      [0.7, 0.22],
      [0.95, 0.32],
      [1.18, 0.44],
      [1.42, 0.56],
      [1.68, 0.62],
      [1.95, 0.7],
      [2.4, 0.86],
    ],
    side: BELOW,
  },
  {
    points: [
      [-0.4, -0.24],
      [0, -0.03],
      [0.3, 0.13],
      [0.56, 0.32],
      [0.82, 0.44],
      [1.06, 0.58],
      [1.3, 0.74],
      [1.56, 0.83],
      [1.88, 0.92],
      [2.4, 1.12],
    ],
    side: BELOW,
  },
  {
    points: [
      [-0.4, 0.08],
      [0, 0.2],
      [0.3, 0.34],
      [0.57, 0.54],
      [0.86, 0.68],
      [1.14, 0.86],
      [1.44, 0.98],
      [1.8, 1.12],
      [2.2, 1.35],
    ],
    side: BELOW,
  },
  {
    points: [
      [-0.4, 0.38],
      [0, 0.48],
      [0.3, 0.6],
      [0.56, 0.79],
      [0.82, 0.94],
      [1.08, 1.14],
      [1.3, 1.4],
    ],
    side: BELOW,
  },
  {
    points: [
      [-0.4, 0.7],
      [0, 0.78],
      [0.26, 0.89],
      [0.5, 1.07],
      [0.72, 1.4],
    ],
    side: BELOW,
  },
]

/** A wave that climbs across the picture and folds over itself. */
const wave: Scene = [
  {
    points: [
      [-0.4, 0.62],
      [0, 0.45],
      [0.17, 0.42],
      [0.35, 0.5],
      [0.6, 0.62],
      [1, 0.7],
      [2.4, 0.75],
    ],
    side: BELOW,
  },
  {
    points: [
      [-0.4, 0.86],
      [-0.05, 0.68],
      [0.13, 0.61],
      [0.3, 0.64],
      [0.48, 0.74],
      [0.72, 0.86],
      [1.1, 0.93],
      [2.4, 1],
    ],
    side: BELOW,
  },
  {
    points: [
      [-0.4, 1.1],
      [0, 0.93],
      [0.25, 0.8],
      [0.48, 0.61],
      [0.72, 0.36],
      [0.98, 0.12],
      [1.28, -0.06],
      [1.7, -0.22],
      [2.4, -0.4],
    ],
    side: BELOW,
  },
  {
    points: [
      [-0.35, 1.2],
      [0.05, 0.96],
      [0.32, 0.79],
      [0.62, 0.59],
      [0.92, 0.37],
      [1.2, 0.22],
      [1.48, 0.19],
      [1.78, 0.28],
      [2.4, 0.52],
    ],
    side: BELOW,
  },
  {
    points: [
      [-0.2, 1.35],
      [0.22, 1.0],
      [0.5, 0.8],
      [0.8, 0.6],
      [1.08, 0.45],
      [1.36, 0.4],
      [1.65, 0.47],
      [1.95, 0.63],
      [2.4, 0.9],
    ],
    side: BELOW,
  },
  {
    points: [
      [0.32, 1.35],
      [0.52, 1.04],
      [0.75, 0.8],
      [1.0, 0.65],
      [1.24, 0.61],
      [1.48, 0.69],
      [1.68, 0.86],
      [1.84, 1.1],
      [1.95, 1.35],
    ],
    side: BELOW,
  },
  {
    points: [
      [1.1, 1.35],
      [1.24, 1.06],
      [1.42, 0.8],
      [1.63, 0.58],
      [1.9, 0.38],
      [2.4, 0.12],
    ],
    side: RIGHT,
    over: 5,
  },
  {
    points: [
      [-0.5, 0.93],
      [-0.1, 0.85],
      [0.14, 0.83],
      [0.35, 0.88],
      [0.52, 1.0],
      [0.66, 1.35],
    ],
    side: LEFT,
    over: 2,
  },
]

/** Tall folds of cloth that meet in the lower corner. */
const folds: Scene = [
  {
    points: [
      [0.2, -0.42],
      [0.48, -0.16],
      [0.6, 0.04],
      [0.58, 0.22],
      [0.44, 0.42],
      [0.24, 0.63],
      [0.08, 0.86],
      [0, 1.1],
      [-0.04, 1.35],
    ],
    side: RIGHT,
  },
  {
    points: [
      [0.62, -0.42],
      [0.86, -0.17],
      [0.97, 0.04],
      [0.92, 0.23],
      [0.72, 0.41],
      [0.44, 0.59],
      [0.2, 0.8],
      [0.06, 1.03],
      [0, 1.35],
    ],
    side: RIGHT,
  },
  {
    points: [
      [1.03, -0.42],
      [1.25, -0.17],
      [1.35, 0.05],
      [1.28, 0.25],
      [1.03, 0.42],
      [0.7, 0.58],
      [0.4, 0.76],
      [0.2, 0.97],
      [0.1, 1.35],
    ],
    side: RIGHT,
  },
  {
    points: [
      [2.1, -0.42],
      [1.82, -0.04],
      [1.6, 0.18],
      [1.28, 0.38],
      [0.94, 0.57],
      [0.7, 0.77],
      [0.56, 0.98],
      [0.5, 1.35],
    ],
    side: RIGHT,
  },
  {
    points: [
      [2.2, -0.42],
      [1.86, 0.0],
      [1.65, 0.24],
      [1.4, 0.46],
      [1.18, 0.68],
      [1.03, 0.9],
      [0.96, 1.1],
      [0.94, 1.35],
    ],
    side: RIGHT,
  },
  {
    points: [
      [2.4, -0.35],
      [2.0, 0.08],
      [1.76, 0.35],
      [1.57, 0.6],
      [1.45, 0.84],
      [1.4, 1.06],
      [1.39, 1.35],
    ],
    side: RIGHT,
  },
]

/** The background runs like a river between two banks. */
const river: Scene = [
  {
    side: RIGHT,
    points: [
      [1.6, -0.35],
      [1.58, 0],
      [1.44, 0.22],
      [1.14, 0.4],
      [0.95, 0.58],
      [0.94, 0.8],
      [1.1, 1.02],
      [1.35, 1.35],
    ],
  },
  {
    side: LEFT,
    points: [
      [1.24, -0.35],
      [1.16, 0],
      [0.93, 0.18],
      [0.63, 0.33],
      [0.46, 0.53],
      [0.5, 0.78],
      [0.7, 1.02],
      [0.92, 1.35],
    ],
  },
  {
    side: RIGHT,
    points: [
      [2.1, -0.35],
      [1.98, 0],
      [1.8, 0.26],
      [1.46, 0.46],
      [1.22, 0.63],
      [1.14, 0.83],
      [1.24, 1.04],
      [1.44, 1.35],
    ],
  },
  {
    side: LEFT,
    points: [
      [1.02, -0.35],
      [0.92, 0],
      [0.66, 0.17],
      [0.38, 0.31],
      [0.2, 0.52],
      [0.2, 0.8],
      [0.34, 1.04],
      [0.5, 1.35],
    ],
  },
  {
    side: RIGHT,
    points: [
      [2.5, 0],
      [2.15, 0.28],
      [1.84, 0.48],
      [1.56, 0.66],
      [1.4, 0.86],
      [1.42, 1.06],
      [1.56, 1.35],
    ],
  },
  {
    side: LEFT,
    points: [
      [0.7, -0.35],
      [0.58, 0],
      [0.34, 0.15],
      [0.08, 0.31],
      [-0.08, 0.54],
      [-0.1, 0.82],
      [0, 1.06],
      [0.1, 1.35],
    ],
  },
]

/** Sheets that hang from the upper corner, over two that rise from the lower one. */
const canopy: Scene = [
  {
    side: RIGHT,
    points: [
      [-0.35, -0.4],
      [-0.05, 0],
      [0.2, 0.28],
      [0.54, 0.48],
      [0.94, 0.58],
      [1.3, 0.66],
      [1.58, 0.85],
      [1.8, 1.35],
    ],
  },
  {
    side: LEFT,
    points: [
      [-0.4, 0.42],
      [-0.05, 0.54],
      [0.18, 0.66],
      [0.37, 0.83],
      [0.5, 1.04],
      [0.56, 1.35],
    ],
  },
  {
    side: RIGHT,
    points: [
      [0.1, -0.4],
      [0.33, 0],
      [0.55, 0.23],
      [0.86, 0.38],
      [1.2, 0.46],
      [1.5, 0.56],
      [1.76, 0.77],
      [2.1, 1.2],
    ],
  },
  {
    side: RIGHT,
    points: [
      [0.52, -0.4],
      [0.7, 0],
      [0.9, 0.17],
      [1.16, 0.28],
      [1.44, 0.34],
      [1.7, 0.46],
      [2, 0.68],
      [2.4, 1],
    ],
  },
  {
    side: LEFT,
    points: [
      [-0.4, 0.7],
      [-0.08, 0.78],
      [0.1, 0.87],
      [0.23, 1.0],
      [0.3, 1.14],
      [0.32, 1.35],
    ],
  },
  {
    side: RIGHT,
    points: [
      [0.95, -0.4],
      [1.08, -0.02],
      [1.24, 0.1],
      [1.46, 0.17],
      [1.7, 0.24],
      [2, 0.4],
      [2.4, 0.7],
    ],
  },
  {
    side: RIGHT,
    points: [
      [1.3, -0.4],
      [1.42, -0.06],
      [1.56, 0.03],
      [1.75, 0.08],
      [2, 0.18],
      [2.4, 0.4],
    ],
  },
]

/** Cuts the space between two edges into strips that lie side by side, as one flat ribbon. */
function strips(side: Side, from: Point[], to: Point[], count: number): Scene {
  const between = (t: number) =>
    from.map(([x, y], i): Point => [x + (to[i]![0] - x) * t, y + (to[i]![1] - y) * t])
  return Array.from({ length: count }, (_, i) => ({
    side,
    points: between(i / count),
    // A hair more than its share, so that no gap shows between two strips.
    far: between(Math.min(1, (i + 1) / count + 0.002)),
    ...(i === 0 && { whole: { far: to, last: count } }),
  }))
}

/** One wide ribbon that dips and climbs, with the background on both sides of it. */
const ribbon: Scene = strips(
  FROM_CORNER,
  [
    [-0.5, 0.18],
    [-0.05, 0.27],
    [0.3, 0.39],
    [0.65, 0.47],
    [0.98, 0.43],
    [1.26, 0.26],
    [1.46, 0.03],
    [1.62, -0.25],
    [1.8, -0.7],
  ],
  [
    [-0.3, 1.75],
    [0.15, 1.5],
    [0.6, 1.3],
    [1, 1.12],
    [1.32, 0.95],
    [1.6, 0.74],
    [1.86, 0.48],
    [2.1, 0.2],
    [2.5, -0.3],
  ],
  5,
)

/** Two ribbons that cross. */
const weave: Scene = [
  ...strips(
    FROM_TOP,
    [
      [-0.5, -0.2],
      [-0.05, -0.02],
      [0.3, 0.14],
      [0.65, 0.3],
      [1, 0.42],
      [1.4, 0.5],
      [1.85, 0.52],
      [2.4, 0.48],
    ],
    [
      [-0.5, 0.42],
      [-0.1, 0.55],
      [0.25, 0.68],
      [0.6, 0.8],
      [0.98, 0.9],
      [1.4, 0.94],
      [1.85, 0.92],
      [2.4, 0.85],
    ],
    3,
  ),
  ...strips(
    FROM_CORNER,
    [
      [-0.5, 0.95],
      [-0.05, 0.8],
      [0.3, 0.64],
      [0.6, 0.44],
      [0.84, 0.2],
      [1.02, -0.06],
      [1.2, -0.45],
    ],
    [
      [0.1, 1.7],
      [0.5, 1.28],
      [0.85, 1],
      [1.16, 0.7],
      [1.42, 0.38],
      [1.6, 0.06],
      [1.78, -0.4],
    ],
    3,
  ),
]

/** Where the petals of a flower come together, below the picture. */
const ROOT: Point = [ASPECT / 2, 1.3]
/** How much of the petals below a petal hides. */
const PETAL = 0.72
/** The petals of a flower, ring by ring: how many on each side, how long, and how far apart. */
const RINGS = [
  { count: 4, length: 1.2, angle: 0.36 },
  { count: 3, length: 0.91, angle: 0.4 },
  { count: 2, length: 0.65, angle: 0.46 },
]

/** The edge of a petal: narrow at the root, widest two thirds up and round at the tip. */
const petal = (lean: number, length: number): Point[] =>
  Array.from({ length: 29 }, (_, i) => {
    const q = (TAU * i) / 28
    const up = (1 - Math.cos(q)) / 2
    const [x, y] = [-Math.sin(q) * (0.5 + 0.55 * up) * length * 0.375, up * length]
    const [cos, sin] = [Math.cos(lean), Math.sin(lean)]
    return [ROOT[0] + x * cos + y * sin, ROOT[1] + x * sin - y * cos]
  })

/**
 * A flower that opens from the lower edge, each ring from its outer petals to the one in the
 * middle.
 */
const bloom: Scene = RINGS.flatMap(({ count, length, angle }) =>
  Array.from({ length: count }, (_, i) => count - 1 - i).flatMap((k) =>
    (k === 0 ? [0] : [-k, k]).map((place) => ({ k, lean: place * angle, length })),
  ),
).map(({ k, lean, length }, i, all) => ({
  points: petal(lean, length * (1 + 0.035 * k)),
  side: BELOW,
  lean,
  // Both petals of a pair have the same color.
  color: all.slice(0, i + 1).filter((other) => other.lean <= 0).length - 1,
  gx: 0,
}))

const scenes: Record<SceneName, Scene> = {
  bloom,
  canopy,
  canyon,
  curves,
  folds,
  petals,
  ribbon,
  river,
  slopes,
  wave,
  weave,
}

/** Room for the shadow and the drift of an edge. */
const MARGIN = 0.1

/** How far the sheets on one side of a scene go to leave the picture. */
function distanceOf(scene: Scene, side: Side): number {
  if (side.corners.length === 0) return 1
  const axis = side.from[0] === 0 ? 1 : 0
  const [size, width] = axis === 0 ? [ASPECT, 1] : [1, ASPECT]
  const depths = scene
    .filter((shape) => shape.side === side)
    .flatMap(({ points }) => pointsOf(spline(points)))
    .filter((point) => point[1 - axis]! >= 0 && point[1 - axis]! <= width)
    .map((point) => (side.from[axis] > 0 ? size - point[axis] : point[axis]))
  return Math.max(...depths) + MARGIN
}

const distances = new Map(
  Object.values(scenes).map((scene) => [scene, scene.map(({ side }) => distanceOf(scene, side))]),
)

/** How many colors a scene asks for. */
export const colorsOf = (name: SceneName): number =>
  Math.max(...scenes[name].map(({ color }, i) => color ?? i)) + 1

/** The sheets of a scene at one moment, back to front. */
export function compose(name: SceneName, look: Look, m: Moment): Layer[] {
  const shapes = scenes[name],
    away = 1 - grow(m)
  return shapes.flatMap(({ points, side, far, whole, lean, color, over, gx = 0.2 }, i) => {
    const offset = i * 0.17,
      under =
        over === undefined
          ? shapes.findLast((other, k) => k < i && other.side === side && !lean && !far)
          : shapes[over],
      { base, alpha } = paintOver(
        look.sheets[color ?? i]!,
        under ? look.sheets[under.color ?? shapes.indexOf(under)]! : look.background,
        // A ribbon that crosses another is painted thicker, so that the crossing does not glare.
        far ? THICK : THIN,
      )
    if (lean !== undefined) {
      const open = fold(spline(points), ROOT, (0.25 - lean) * away, 1 - 0.95 * away)
      // Petals lie over many others, so they keep their own color.
      return sheet(look, look.sheets[color ?? i]!, sway(open, m, offset), PETAL, gx)
    }
    // The parts of a strip arrive as one.
    const fan = far ? 0 : (FAN * i) / (shapes.length - 1)
    const travel = distances.get(shapes)![i]! * away
    const place = (edge: Point[]) =>
      spline(
        edge.map(([x, y], k) => {
          const swing = SWING * Math.sin((Math.PI * k) / (edge.length - 1))
          const distance = travel * (1 + fan + swing)
          return [x + side.from[0] * distance, y + side.from[1] * distance]
        }),
      )
    const edge = sway(place(points), m, offset)
    if (!far) return sheet(look, base, enclose(edge, side.corners), alpha, gx)
    // A far edge moves like the edge of the next strip. The ribbon casts one shadow, as one sheet.
    const flat = {
      ...sheet(look, base, strip(edge, sway(place(far), m, offset + 0.17)), alpha, gx),
      shadow: 0,
    }
    if (!whole) return flat
    const outline = strip(edge, sway(place(whole.far), m, offset + 0.17 * whole.last))
    return [sheet(look, base, outline, 0, gx), flat]
  })
}
