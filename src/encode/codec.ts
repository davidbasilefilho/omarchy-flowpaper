import { dlopen, ptr } from "bun:ffi"
import { closeSync, openSync, readdirSync } from "node:fs"

import { av1Encoder, hasAv1Encoder } from "./av1"
import type { VideoEncoder, VideoFormat } from "./native"
import { hasVp9Encoder, vp9Encoder } from "./vp9"

/** A video format the wallpapers can use. */
export type Codec = "av1" | "vp9"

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
export function decodesInHardware(codec: Codec): boolean {
  try {
    return readdirSync(DEVICES)
      .filter((name) => name.startsWith("renderD"))
      .some((name) => profiles(`${DEVICES}/${name}`).includes(PROFILES[codec]))
  } catch {
    return false
  }
}

/** Picks AV1, or VP9 when only VP9 decodes in hardware or the AV1 encoder is missing. */
export function chooseCodec(
  can: { encode: (codec: Codec) => boolean; decode: (codec: Codec) => boolean } = {
    encode: (codec) => (codec === "av1" ? hasAv1Encoder() : hasVp9Encoder()),
    decode: decodesInHardware,
  },
): Codec {
  const available = (["av1", "vp9"] as const).filter((codec) => can.encode(codec))
  const codec = available.find((name) => can.decode(name)) ?? available[0]
  if (!codec)
    throw new Error(
      "No video encoder found. Install svt-av1 4 or libvpx 1.17, which come with ffmpeg on Omarchy.",
    )
  return codec
}

/** Starts a video in the given format. */
export const encoderFor = (codec: Codec, format: VideoFormat): VideoEncoder =>
  codec === "av1" ? av1Encoder(format) : vp9Encoder(format)
