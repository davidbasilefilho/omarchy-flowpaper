import { dlopen, type Pointer, ptr } from "bun:ffi"
import { closeSync, openSync, readdirSync } from "node:fs"

import { check, pointer } from "./native"

const DEVICES = "/dev/dri"

/** The graphics cards of this computer, as the files that programs reach them through. */
export function graphicsCards(): string[] {
  try {
    return readdirSync(DEVICES)
      .filter((name) => name.startsWith("renderD"))
      .map((name) => `${DEVICES}/${name}`)
  } catch {
    return []
  }
}

const open = () => ({
  ...dlopen("libva-drm.so.2", { vaGetDisplayDRM: { args: ["i32"], returns: "ptr" } }).symbols,
  ...dlopen("libva.so.2", {
    vaSetInfoCallback: { args: ["ptr", "ptr", "ptr"], returns: "ptr" },
    vaInitialize: { args: ["ptr", "ptr", "ptr"], returns: "i32" },
    vaTerminate: { args: ["ptr"], returns: "i32" },
    vaMaxNumProfiles: { args: ["ptr"], returns: "i32" },
    vaQueryConfigProfiles: { args: ["ptr", "ptr", "ptr"], returns: "i32" },
    vaMaxNumEntrypoints: { args: ["ptr"], returns: "i32" },
    vaQueryConfigEntrypoints: { args: ["ptr", "i32", "ptr", "ptr"], returns: "i32" },
    vaGetConfigAttributes: { args: ["ptr", "i32", "i32", "ptr", "i32"], returns: "i32" },
    vaCreateConfig: { args: ["ptr", "i32", "i32", "ptr", "i32", "ptr"], returns: "i32" },
    vaCreateSurfaces: {
      args: ["ptr", "u32", "u32", "u32", "ptr", "u32", "ptr", "u32"],
      returns: "i32",
    },
    vaCreateContext: {
      args: ["ptr", "u32", "i32", "i32", "i32", "ptr", "i32", "ptr"],
      returns: "i32",
    },
    vaCreateBuffer: {
      args: ["ptr", "u32", "i32", "u32", "u32", "ptr", "ptr"],
      returns: "i32",
    },
    vaDestroyBuffer: { args: ["ptr", "u32"], returns: "i32" },
    vaMapBuffer: { args: ["ptr", "u32", "ptr"], returns: "i32" },
    vaUnmapBuffer: { args: ["ptr", "u32"], returns: "i32" },
    vaCreateImage: { args: ["ptr", "ptr", "i32", "i32", "ptr"], returns: "i32" },
    vaPutImage: {
      args: ["ptr", "u32", "u32", "i32", "i32", "u32", "u32", "i32", "i32", "u32", "u32"],
      returns: "i32",
    },
    vaBeginPicture: { args: ["ptr", "u32", "u32"], returns: "i32" },
    vaRenderPicture: { args: ["ptr", "u32", "ptr", "i32"], returns: "i32" },
    vaEndPicture: { args: ["ptr", "u32"], returns: "i32" },
    vaSyncSurface: { args: ["ptr", "u32"], returns: "i32" },
  }).symbols,
})

/** The driver of one graphics card, reached through VA-API. */
export interface Card {
  va: ReturnType<typeof open>
  display: Pointer
  /** Ends the driver and everything that was made with it. */
  close: () => void
}

/** Starts the driver of a graphics card, or throws when it has none for video. */
export function openCard(device: string): Card {
  const va = open()
  const file = openSync(device, "r+")
  try {
    const found = va.vaGetDisplayDRM(file)
    if (!found) throw new Error(`${device} has no video driver`)
    const display = pointer(found)
    va.vaSetInfoCallback(display, null, null)
    const version = new Int32Array(2)
    check("vaInitialize", va.vaInitialize(display, ptr(version), ptr(version, 4)))
    return {
      va,
      display,
      close() {
        va.vaTerminate(display)
        closeSync(file)
      },
    }
  } catch (error) {
    closeSync(file)
    throw error
  }
}
