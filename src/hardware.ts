import { dlopen, ptr } from "bun:ffi"
import { closeSync, openSync, readdirSync } from "node:fs"
import { availableParallelism, constants, setPriority } from "node:os"

import { type Codec, codecs } from "./paint/catalog"
import { ANY_SCREEN, type VideoFormat } from "./paint/wallpaper"

/** `VAProfileVP9Profile0` and `VAProfileAV1Profile0` in va.h. */
const PROFILES: Record<Codec, number> = { vp9: 19, av1: 32 }
const DEVICES = "/dev/dri"

/** The formats that one graphics card decodes, as its driver reports them through VA-API. */
function profiles(device: string): Int32Array {
  const file = openSync(device, "r+")
  try {
    const drm = dlopen("libva-drm.so.2", {
      vaGetDisplayDRM: { args: ["i32"], returns: "ptr" },
    }).symbols
    const va = dlopen("libva.so.2", {
      vaSetInfoCallback: { args: ["ptr", "ptr", "ptr"], returns: "ptr" },
      vaInitialize: { args: ["ptr", "ptr", "ptr"], returns: "i32" },
      vaMaxNumProfiles: { args: ["ptr"], returns: "i32" },
      vaQueryConfigProfiles: { args: ["ptr", "ptr", "ptr"], returns: "i32" },
      vaTerminate: { args: ["ptr"], returns: "i32" },
    }).symbols
    const display = drm.vaGetDisplayDRM(file)
    if (!display) return new Int32Array(0)
    va.vaSetInfoCallback(display, null, null)
    const version = new Int32Array(2)
    if (va.vaInitialize(display, ptr(version), ptr(version, 4)) !== 0) return new Int32Array(0)
    const found = new Int32Array(va.vaMaxNumProfiles(display))
    const count = new Int32Array(1)
    const status = va.vaQueryConfigProfiles(display, ptr(found), ptr(count))
    va.vaTerminate(display)
    return status === 0 ? found.slice(0, count[0]) : new Int32Array(0)
  } finally {
    closeSync(file)
  }
}

/** Whether a graphics card in this computer decodes the format, so playing it costs next to nothing. */
function decodesInHardware(codec: Codec): boolean {
  try {
    return readdirSync(DEVICES)
      .filter((name) => name.startsWith("renderD"))
      .some((name) => profiles(`${DEVICES}/${name}`).includes(PROFILES[codec]))
  } catch {
    return false
  }
}

/** Picks the best format that the graphics card decodes, or AV1 when it decodes none. */
export const chooseCodec = (decodes: (codec: Codec) => boolean = decodesInHardware): Codec =>
  codecs.find((codec) => decodes(codec)) ?? "av1"

/** The size of a screen and how many pictures it shows per second. */
export interface Screen {
  width: number
  height: number
  refreshRate: number
}

const isScreen = (value: unknown): value is Screen =>
  typeof value === "object" &&
  value !== null &&
  ["width", "height", "refreshRate"].every((key) => typeof Reflect.get(value, key) === "number")

/** The screens in use, as Hyprland reports them. None when it does not run. */
export async function screens(): Promise<Screen[]> {
  try {
    const found: unknown = await Bun.$`hyprctl monitors -j`.quiet().json()
    return Array.isArray(found) ? found.filter(isScreen) : []
  } catch {
    return []
  }
}

/**
 * Whether a screen is in HDR mode and Omarchy's wallpaper player shows HDR videos on it. A player
 * that cannot does not report the brightness of white.
 */
export async function showsHdr(): Promise<boolean> {
  try {
    const player: unknown = await Bun.$`owe status`.quiet().json()
    return (
      typeof player === "object" && player !== null && Number(Reflect.get(player, "hdr_white")) > 0
    )
  } catch {
    return false
  }
}

/** More pictures per second than this ask too much of many graphics cards. */
const FASTEST = 240

/**
 * The video that suits every screen. The opening has one picture for each time the fastest screen
 * refreshes, or for every second time when that is too fast, so that it moves evenly. The size
 * fills the largest screen, up to what Omarchy shows. Without a screen to look at, it is the video
 * that people download.
 */
export function videoFormat(all: Screen[], hdr = false): VideoFormat {
  if (all.length === 0) return ANY_SCREEN
  const rate = Math.round(Math.max(60, ...all.map(({ refreshRate }) => refreshRate)))
  const needed = Math.max(
    720,
    ...all.map(({ width, height }) => Math.max(height, (width * 9) / 16)),
  )
  // The painter works in cells of 8 pixels, and 72 lines of a 16:9 picture keep both sides whole.
  const height = Math.min(1440, Math.ceil(needed / 72) * 72)
  return { width: (height / 9) * 16, height, introFps: rate / Math.ceil(rate / FASTEST), hdr }
}

/** How many processor cores painting may keep busy: half of them, and never more than eight. */
export const paintingThreads = (cores: number = availableParallelism()): number =>
  Math.max(1, Math.min(8, Math.floor(cores / 2)))

/** Bytes of `cpu_set_t`, which has one bit for each core. */
const CORE_SET = 128

/**
 * Makes this process give way to every other one and stay on a few cores, with the threads it
 * starts from now on. Painting takes a while, and the person goes on using the computer.
 */
export function giveWay(cores: number): void {
  setPriority(constants.priority.PRIORITY_LOW)
  const { sched_getaffinity: read, sched_setaffinity: write } = dlopen("libc.so.6", {
    sched_getaffinity: { args: ["i32", "u64", "ptr"], returns: "i32" },
    sched_setaffinity: { args: ["i32", "u64", "ptr"], returns: "i32" },
  }).symbols
  const set = new Uint8Array(CORE_SET)
  if (read(0, BigInt(CORE_SET), ptr(set)) < 0) return
  let left = cores
  for (let core = 0; core < CORE_SET * 8; core++) {
    const [at, bit] = [core >> 3, 1 << (core & 7)]
    if ((set[at]! & bit) !== 0 && left-- <= 0) set[at]! &= ~bit
  }
  write(0, BigInt(CORE_SET), ptr(set))
}
