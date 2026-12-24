import { dlopen, ptr } from "bun:ffi"
import { closeSync, openSync, readdirSync } from "node:fs"

import { type Codec, codecs } from "./paint/catalog"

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
