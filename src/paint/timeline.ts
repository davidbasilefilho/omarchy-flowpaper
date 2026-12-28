import { INTRO_SECONDS, type Moment } from "./scenes"

/** Pictures per second of the openings that are painted ahead of time. */
export const INTRO_FPS = 60
/** Pictures per second of the loop, whose motion is slow. */
export const LOOP_FPS = 30
/** Length of the loop. */
export const LOOP_SECONDS = 7

/** The still picture: everything in place, at the start of the loop. */
export const SETTLED: Moment = { t: Infinity, phase: 0 }

/**
 * The opening. It ends one picture before the still, at the speed of the loop, which goes on from
 * the still. No picture is shown twice, so the motion does not stop in between.
 */
export function introMoments(fps: number = INTRO_FPS): Moment[] {
  const count = INTRO_SECONDS * fps
  return Array.from({ length: count }, (_, i) => ({
    t: i / fps,
    phase: (i - count) / fps / LOOP_SECONDS,
  }))
}

/** The endless part, from the still back to the picture before it. */
export function loopMoments(fps: number = LOOP_FPS): Moment[] {
  const count = LOOP_SECONDS * fps
  return Array.from({ length: count }, (_, i) => ({ t: Infinity, phase: i / count }))
}
