import { INTRO_SECONDS, type Moment } from "./scenes"

/** Pictures per second of the openings that are painted ahead of time. */
export const INTRO_FPS = 60
/** Pictures per second of the loop, whose motion is slow. */
export const LOOP_FPS = 30
/** Length of the loop. */
export const LOOP_SECONDS = 16

/** The still picture: everything in place, at the start of the loop. */
export const SETTLED: Moment = { t: Infinity, phase: 0 }

/** The opening. Its last picture is the still, already moving at the speed the loop starts with. */
export function introMoments(fps: number = INTRO_FPS): Moment[] {
  const count = INTRO_SECONDS * fps
  return Array.from({ length: count }, (_, i) => ({
    t: i === count - 1 ? Infinity : i / fps,
    phase: (i - (count - 1)) / fps / LOOP_SECONDS,
  }))
}

/** The endless part, from the still back to the picture before it. */
export function loopMoments(fps: number = LOOP_FPS): Moment[] {
  const count = LOOP_SECONDS * fps
  return Array.from({ length: count }, (_, i) => ({ t: Infinity, phase: i / count }))
}
