import { dlopen, linkSymbols, type Pointer, ptr } from "bun:ffi"

import { address, check, copyFrom, pointer, type VideoEncoder, type VideoFormat } from "./native"
import { writeP010 } from "./p010"

/**
 * Everything here follows nvEncodeAPI.h 12.0, the first one with AV1. Later drivers still take it.
 * It has never run on an NVIDIA card, only against a stand-in for the library, so the program uses
 * it only when asked to.
 */
const API = 12
/** The version field of a struct: its own version, and a mark that some of them carry. */
const version = (own: number, marked = false) =>
  (API | (own << 16) | (7 << 28) | (marked ? 1 << 31 : 0)) >>> 0

/** `NV_ENC_CONFIG`, inside `NV_ENC_PRESET_CONFIG`. */
const CONFIGURATION = {
  start: 8,
  profile: 4,
  keyDistance: 20,
  distance: 24,
  rateControl: 44,
  quality: 48,
  rateFlags: 76,
  av1Flags: 184,
  av1KeyDistance: 188,
  colors: 236,
  fullRange: 248,
  backwards: 256,
}
const CONSTANT_QUALITY = 0

const guid = (bytes: string) => Uint8Array.fromHex(bytes)
const AV1 = guid("8922350aa70a5947862d5d15cd16d254")
const AV1_MAIN = guid("f5392a5f4ef1954f9a9eb76d568fcf97")
/** The slowest and best preset, P7, tuned for quality. */
const PRESET = guid("128c8484716f134c931b53e283f57974")
const HIGH_QUALITY = 1

const CUDA = 1
const FRAME = 1
const TEN_BITS = 0x10000
const FOREVER = 0xffffffff
/** The step of the samples, as in the encoder for the other cards. */
const QUALITY = 5
/** `NV_ENC_CONFIG_AV1`: 4:2:0, with 10 bits going in and coming out. */
const AV1_FLAGS = 0x12080

/** A struct of C, all zeros but for its version. */
function struct(size: number, name: number): DataView {
  const out = new DataView(new ArrayBuffer(size))
  out.setUint32(0, name, true)
  return out
}
/** A GUID as a function takes it: by value, which on x64 is the same as two numbers of 64 bits. */
const halves = (bytes: Uint8Array) => Array.from(new BigUint64Array(bytes.slice().buffer))
const put = (to: DataView, at: number, bytes: Uint8Array) =>
  new Uint8Array(to.buffer).set(bytes, at)

const open = () => ({
  ...dlopen("libcuda.so.1", {
    cuInit: { args: ["u32"], returns: "i32" },
    cuDeviceGet: { args: ["ptr", "i32"], returns: "i32" },
    cuCtxCreate_v2: { args: ["ptr", "u32", "i32"], returns: "i32" },
    cuCtxDestroy_v2: { args: ["ptr"], returns: "i32" },
  }).symbols,
  ...dlopen("libnvidia-encode.so.1", {
    NvEncodeAPICreateInstance: { args: ["ptr"], returns: "i32" },
  }).symbols,
})

/** Whether this computer has the NVIDIA libraries that {@link nvencEncoder} calls. */
export function hasNvencEncoder(): boolean {
  try {
    return open().cuInit(0) === 0
  } catch {
    return false
  }
}

/**
 * Encodes 10-bit AV1 on an NVIDIA card with NVENC, called in this process. Experimental. It throws
 * when the card or its driver refuses, which every card before the RTX 40 series does.
 */
export function nvencEncoder(format: VideoFormat): VideoEncoder {
  const { width, height, fps, hdr = false } = format
  const library = open()
  check("cuInit", library.cuInit(0))
  const device = new Int32Array(1)
  check("cuDeviceGet", library.cuDeviceGet(ptr(device), 0))
  const slot = new BigUint64Array(1)
  check("cuCtxCreate", library.cuCtxCreate_v2(ptr(slot), 0, device[0]!))
  const cuda = pointer(slot[0])

  // `NV_ENCODE_API_FUNCTION_LIST`: the library writes the address of each function in it.
  const list = struct(2552, version(2))
  check("NvEncodeAPICreateInstance", library.NvEncodeAPICreateInstance(ptr(list)))
  const entry = (offset: number) => pointer(list.getBigUint64(offset, true))
  const {
    open: begin,
    presetFor,
    destroy,
    ...steps
  } = linkSymbols({
    open: { ptr: entry(240), args: ["ptr", "ptr"], returns: "i32" },
    presetFor: {
      ptr: entry(320),
      args: ["ptr", "u64", "u64", "u64", "u64", "u32", "ptr"],
      returns: "i32",
    },
    initialize: { ptr: entry(96), args: ["ptr", "ptr"], returns: "i32" },
    createInput: { ptr: entry(104), args: ["ptr", "ptr"], returns: "i32" },
    createOutput: { ptr: entry(120), args: ["ptr", "ptr"], returns: "i32" },
    encode: { ptr: entry(136), args: ["ptr", "ptr"], returns: "i32" },
    lockOutput: { ptr: entry(144), args: ["ptr", "ptr"], returns: "i32" },
    unlockOutput: { ptr: entry(152), args: ["ptr", "ptr"], returns: "i32" },
    lockInput: { ptr: entry(160), args: ["ptr", "ptr"], returns: "i32" },
    unlockInput: { ptr: entry(168), args: ["ptr", "ptr"], returns: "i32" },
    destroy: { ptr: entry(224), args: ["ptr"], returns: "i32" },
  }).symbols

  const session = struct(1552, version(1))
  session.setUint32(4, CUDA, true)
  session.setBigUint64(8, slot[0]!, true)
  session.setUint32(24, API, true)
  const handle = new BigUint64Array(1)
  check("nvEncOpenEncodeSessionEx", begin(ptr(session), ptr(handle)))
  const encoder = pointer(handle[0])
  /** Calls one of the functions that take the encoder and a struct or a buffer. */
  const step = (name: keyof typeof steps, value: Pointer) =>
    check(`NVENC ${name}`, steps[name](encoder, value))

  const preset = struct(5128, version(4, true))
  preset.setUint32(CONFIGURATION.start, version(8, true), true)
  check(
    "nvEncGetEncodePresetConfigEx",
    presetFor(encoder, ...halves(AV1), ...halves(PRESET), HIGH_QUALITY, ptr(preset)),
  )
  const setting = (at: number, value: number) =>
    preset.setUint32(CONFIGURATION.start + at, value, true)
  put(preset, CONFIGURATION.start + CONFIGURATION.profile, AV1_MAIN)
  // One key frame, and each picture built on the one before, so that one goes in and one comes out.
  setting(CONFIGURATION.keyDistance, FOREVER)
  setting(CONFIGURATION.distance, 1)
  setting(CONFIGURATION.rateControl, CONSTANT_QUALITY)
  for (let i = 0; i < 3; i++) setting(CONFIGURATION.quality + i * 4, QUALITY)
  setting(CONFIGURATION.rateFlags, 0)
  setting(CONFIGURATION.av1Flags, AV1_FLAGS)
  setting(CONFIGURATION.av1KeyDistance, FOREVER)
  for (const [i, value] of (hdr ? [9, 16, 9] : [1, 1, 1]).entries())
    setting(CONFIGURATION.colors + i * 4, value)
  setting(CONFIGURATION.fullRange, 0)
  setting(CONFIGURATION.backwards, 0)

  const plan = struct(1808, version(5, true))
  put(plan, 4, AV1)
  put(plan, 20, PRESET)
  // The size, its proportions, the rate and, further on, the largest size.
  for (const [at, value] of [
    [36, width],
    [40, height],
    [44, width],
    [48, height],
    [52, fps],
    [56, 1],
    [64, 1],
    [96, width],
    [100, height],
    [136, HIGH_QUALITY],
  ] as const)
    plan.setUint32(at, value, true)
  plan.setBigUint64(88, address(preset) + BigInt(CONFIGURATION.start), true)
  step("initialize", ptr(plan))

  const input = struct(776, version(1))
  input.setUint32(4, width, true)
  input.setUint32(8, height, true)
  input.setUint32(16, TEN_BITS, true)
  step("createInput", ptr(input))
  const from = input.getBigUint64(24, true)
  const output = struct(776, version(1))
  step("createOutput", ptr(output))
  const to = output.getBigUint64(16, true)

  const samples: Uint8Array[] = []

  return {
    add(picture) {
      if (!(picture instanceof Uint16Array)) throw new Error("AV1 pictures have 10-bit samples")
      const memory = struct(1544, version(1))
      memory.setBigUint64(8, from, true)
      step("lockInput", ptr(memory))
      const pitch = memory.getUint32(24, true)
      writeP010(picture, width, height, pointer(memory.getBigUint64(16, true)), {
        pitch,
        colorPitch: pitch,
        start: 0,
        colorStart: pitch * height,
      })
      step("unlockInput", pointer(from))

      const job = struct(3360, version(6, true))
      job.setUint32(4, width, true)
      job.setUint32(8, height, true)
      job.setUint32(12, pitch, true)
      job.setUint32(20, samples.length, true)
      job.setBigUint64(24, BigInt(samples.length), true)
      job.setBigUint64(40, from, true)
      job.setBigUint64(48, to, true)
      job.setUint32(64, TEN_BITS, true)
      job.setUint32(68, FRAME, true)
      step("encode", ptr(job))

      const done = struct(1544, version(2))
      done.setBigUint64(8, to, true)
      step("lockOutput", ptr(done))
      samples.push(copyFrom(pointer(done.getBigUint64(56, true)), done.getUint32(36, true)))
      step("unlockOutput", pointer(to))
    },
    finish() {
      check("nvEncDestroyEncoder", destroy(encoder))
      library.cuCtxDestroy_v2(cuda)
      return { codec: "av1", format, samples }
    },
  }
}
