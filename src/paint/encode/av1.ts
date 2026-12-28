import { dlopen, ptr, read } from "bun:ffi"

import {
  address,
  BT2020_COLORS,
  check,
  copyFrom,
  cString,
  HDR_LIGHT,
  pointer,
  type VideoEncoder,
  type VideoFormat,
} from "./native"

/**
 * The ABI this file is written for; a library with another major version may lay its structs out
 * differently.
 */
const LIBRARY = "libSvtAv1Enc.so.4"

/** `EbBufferHeaderType` in EbSvtAv1.h. */
const HEADER = { size: 144, buffer: 8, filled: 16, allocated: 20, pts: 56, type: 76, flags: 104 }
/** `EbSvtIOFormat` in EbSvtAv1.h. */
const PLANES = { size: 40, y: 0, u: 8, v: 16, strides: 24 }
/** `EbSvtAv1EncConfiguration` takes 664 bytes. The rest is room for a later minor version. */
const CONFIGURATION_SIZE = 4096

const INVALID_PICTURE = 255
const END_OF_STREAM = 1
const EMPTY_QUEUE = 0x80002033

/** What tells a player how bright and colorful an HDR video is, as SVT-AV1 reads it. */
function hdrSettings(): [name: string, value: string][] {
  const [green, blue, red, white] = BT2020_COLORS.map(([x, y]) => `(${x},${y})`)
  const { brightest, average, darkest } = HDR_LIGHT
  return [
    ["mastering-display", `G${green}B${blue}R${red}WP${white}L(${brightest},${darkest})`],
    ["content-light", `${brightest},${average}`],
  ]
}

const open = () =>
  dlopen(LIBRARY, {
    svt_av1_enc_init_handle: { args: ["ptr", "ptr"], returns: "i32" },
    svt_av1_enc_parse_parameter: { args: ["ptr", "ptr", "ptr"], returns: "i32" },
    svt_av1_enc_set_parameter: { args: ["ptr", "ptr"], returns: "i32" },
    svt_av1_enc_init: { args: ["ptr"], returns: "i32" },
    svt_av1_enc_send_picture: { args: ["ptr", "ptr"], returns: "i32" },
    svt_av1_enc_get_packet: { args: ["ptr", "ptr", "u8"], returns: "i32" },
    svt_av1_enc_release_out_buffer: { args: ["ptr"], returns: "void" },
    svt_av1_enc_deinit: { args: ["ptr"], returns: "i32" },
    svt_av1_enc_deinit_handle: { args: ["ptr"], returns: "i32" },
  }).symbols

/**
 * Leaves only errors in the library's log, which it prints on its own. It reads the setting from
 * the C environment, where changes to `process.env` do not arrive.
 */
function silence(): void {
  const { setenv } = dlopen("libc.so.6", {
    setenv: { args: ["ptr", "ptr", "i32"], returns: "i32" },
  }).symbols
  setenv(ptr(cString("SVT_LOG")), ptr(cString("1")), 0)
}

/** Whether this computer has the SVT-AV1 version that {@link av1Encoder} calls. */
export function hasAv1Encoder(): boolean {
  try {
    open()
    return true
  } catch {
    return false
  }
}

/**
 * Encodes 10-bit AV1 with SVT-AV1, called in this process. Ten bits keep the long gradients free of
 * bands without the noise that eight bits need, which also makes the files smaller.
 */
export function av1Encoder(format: VideoFormat): VideoEncoder {
  const svt = open()
  const { width, height, fps, hdr = false } = format
  const luma = width * height
  const slot = new BigUint64Array(1)
  const configuration = new Uint8Array(CONFIGURATION_SIZE)
  silence()
  check("svt_av1_enc_init_handle", svt.svt_av1_enc_init_handle(ptr(slot), ptr(configuration)))
  const encoder = pointer(slot[0])
  const settings: [name: string, value: number | string][] = [
    ["width", width],
    ["height", height],
    ["fps-num", fps],
    ["fps-denom", 1],
    ["input-depth", 10],
    // The faster presets leave blocks along the soft edges, which jump from one picture to the next.
    // No quality makes up for that, and this preset needs fewer bits.
    ["preset", 5],
    ["crf", 8],
    ["enable-variance-boost", 1],
    // The pictures have no noise to filter out over time.
    ["enable-tf", 0],
    // These two halve the memory, and the encoder is as fast, because the painting keeps the other cores busy.
    ["lp", 2],
    ["lookahead", 8],
    // One key frame: the loop only ever restarts from the beginning.
    ["keyint", -1],
    // BT.2020 with the PQ curve, or BT.709.
    ["color-primaries", hdr ? 9 : 1],
    ["transfer-characteristics", hdr ? 16 : 1],
    ["matrix-coefficients", hdr ? 9 : 1],
    ["color-range", 0],
    ...(hdr ? hdrSettings() : []),
  ]
  for (const [name, value] of settings) {
    const status = svt.svt_av1_enc_parse_parameter(
      ptr(configuration),
      ptr(cString(name)),
      ptr(cString(String(value))),
    )
    check(`svt_av1_enc_parse_parameter ${name}`, status)
  }
  check("svt_av1_enc_set_parameter", svt.svt_av1_enc_set_parameter(encoder, ptr(configuration)))
  check("svt_av1_enc_init", svt.svt_av1_enc_init(encoder))

  const samples: Uint8Array[] = []
  const packet = new BigUint64Array(1)
  let sent = 0

  /** Takes every packet that is ready, or waits for all of them once the last picture is in. */
  function drain(finishing: boolean): void {
    for (;;) {
      const status = svt.svt_av1_enc_get_packet(encoder, ptr(packet), finishing ? 1 : 0) >>> 0
      if (status === EMPTY_QUEUE) return
      check("svt_av1_enc_get_packet", status)
      const header = pointer(packet[0])
      const length = read.u32(header, HEADER.filled)
      const last = (read.u32(header, HEADER.flags) & END_OF_STREAM) !== 0
      if (length > 0) samples.push(copyFrom(pointer(read.ptr(header, HEADER.buffer)), length))
      svt.svt_av1_enc_release_out_buffer(ptr(packet))
      if (last) return
    }
  }

  function send(planes: DataView | null): void {
    const header = new DataView(new ArrayBuffer(HEADER.size))
    header.setUint32(0, HEADER.size, true)
    header.setUint32(HEADER.type, INVALID_PICTURE, true)
    if (planes) {
      header.setBigUint64(HEADER.buffer, address(planes), true)
      header.setUint32(HEADER.filled, luma * 3, true)
      header.setUint32(HEADER.allocated, luma * 3, true)
      header.setBigInt64(HEADER.pts, BigInt(sent), true)
    } else header.setUint32(HEADER.flags, END_OF_STREAM, true)
    check("svt_av1_enc_send_picture", svt.svt_av1_enc_send_picture(encoder, ptr(header)))
  }

  return {
    add(picture) {
      if (picture.BYTES_PER_ELEMENT !== 2) throw new Error("AV1 pictures have 10-bit samples")
      const planes = new DataView(new ArrayBuffer(PLANES.size))
      const start = address(picture)
      planes.setBigUint64(PLANES.y, start, true)
      planes.setBigUint64(PLANES.u, start + BigInt(luma * 2), true)
      planes.setBigUint64(PLANES.v, start + BigInt(luma * 2 + luma / 2), true)
      planes.setUint32(PLANES.strides, width, true)
      planes.setUint32(PLANES.strides + 4, width / 2, true)
      planes.setUint32(PLANES.strides + 8, width / 2, true)
      send(planes)
      sent++
      drain(false)
    },
    finish() {
      send(null)
      drain(true)
      check("svt_av1_enc_deinit", svt.svt_av1_enc_deinit(encoder))
      check("svt_av1_enc_deinit_handle", svt.svt_av1_enc_deinit_handle(encoder))
      if (samples.length !== sent) throw new Error(`AV1: ${samples.length} of ${sent} pictures`)
      return { codec: "av1", format, samples }
    },
  }
}
