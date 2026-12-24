import { dlopen, ptr, read } from "bun:ffi"

import { check, copyFrom, pointer, type VideoEncoder, type VideoFormat } from "./native"

const LIBRARY = "libvpx.so.12"
/** `VPX_ENCODER_ABI_VERSION`: libvpx refuses to start when it does not match its own. */
const ABI = 39

const CONTEXT_SIZE = 56
const IMAGE_SIZE = 136
const I420 = 0x102
/** `vpx_codec_enc_cfg_t` in vpx_encoder.h. */
const CONFIGURATION = {
  size: 504,
  threads: 4,
  width: 12,
  height: 16,
  timebase: 28,
  lookahead: 44,
  rateControl: 72,
  bitrate: 112,
  keyFrameDistance: 168,
}
const CONSTANT_QUALITY = 3
/** `vpx_codec_cx_pkt_t`; its kind is 0 for a picture. */
const PACKET = { kind: 0, buffer: 8, length: 16 }
/** Control numbers from vp8cx.h, each with the value used here. */
const CONTROLS: [name: string, id: number, value: number][] = [
  ["cpu-used", 13, Number(process.env.P ?? 3)],
  ["alt-ref frames", 14, 1],
  ["quality", 25, Number(process.env.Q ?? 20)],
  ["tile columns", 33, 4],
  ["BT.709", 46, 2],
  ["limited range", 51, 0],
  ["row threads", 55, 1],
]
/** `VPX_DL_GOOD_QUALITY`, in microseconds. */
const GOOD_QUALITY = BigInt(process.env.D ?? 1_000_000)

const open = () =>
  dlopen(LIBRARY, {
    vpx_codec_vp9_cx: { args: [], returns: "ptr" },
    vpx_codec_enc_config_default: { args: ["ptr", "ptr", "u32"], returns: "i32" },
    vpx_codec_enc_init_ver: { args: ["ptr", "ptr", "ptr", "i64", "i32"], returns: "i32" },
    vpx_codec_control_: { args: ["ptr", "i32", "i32"], returns: "i32" },
    vpx_codec_encode: { args: ["ptr", "ptr", "i64", "u64", "i64", "u64"], returns: "i32" },
    vpx_codec_get_cx_data: { args: ["ptr", "ptr"], returns: "ptr" },
    vpx_codec_destroy: { args: ["ptr"], returns: "i32" },
    vpx_img_wrap: { args: ["ptr", "i32", "u32", "u32", "u32", "ptr"], returns: "ptr" },
  }).symbols

/** Whether this computer has the libvpx version that {@link vp9Encoder} calls. */
export function hasVp9Encoder(): boolean {
  try {
    open()
    return true
  } catch {
    return false
  }
}

/** Encodes 8-bit VP9 with libvpx, called in this process, for graphics cards that cannot decode AV1. */
export function vp9Encoder(format: VideoFormat): VideoEncoder {
  const vpx = open()
  const { width, height, fps } = format
  const codec = vpx.vpx_codec_vp9_cx()
  const configuration = new DataView(new ArrayBuffer(CONFIGURATION.size))
  check(
    "vpx_codec_enc_config_default",
    vpx.vpx_codec_enc_config_default(codec, ptr(configuration), 0),
  )
  const set = (offset: number, value: number) => configuration.setUint32(offset, value, true)
  set(CONFIGURATION.threads, Math.min(16, navigator.hardwareConcurrency))
  set(CONFIGURATION.width, width)
  set(CONFIGURATION.height, height)
  set(CONFIGURATION.timebase, 1)
  set(CONFIGURATION.timebase + 4, fps)
  set(CONFIGURATION.lookahead, 25)
  set(CONFIGURATION.rateControl, CONSTANT_QUALITY)
  set(CONFIGURATION.bitrate, 0)
  // One key frame: the loop only ever restarts from the beginning.
  set(CONFIGURATION.keyFrameDistance, 9999)

  const context = new Uint8Array(CONTEXT_SIZE)
  check(
    "vpx_codec_enc_init_ver",
    vpx.vpx_codec_enc_init_ver(ptr(context), codec, ptr(configuration), 0, ABI),
  )
  for (const [name, id, value] of CONTROLS)
    check(`vpx_codec_control_ ${name}`, vpx.vpx_codec_control_(ptr(context), id, value))

  const samples: Uint8Array[] = []
  const image = new Uint8Array(IMAGE_SIZE)
  let sent = 0

  /** Takes every packet that is ready and says whether there was any. */
  function drain(): boolean {
    const position = new BigUint64Array(1)
    let any = false
    for (;;) {
      const packet = vpx.vpx_codec_get_cx_data(ptr(context), ptr(position))
      if (!packet) return any
      any = true
      if (read.i32(packet, PACKET.kind) !== 0) continue
      const length = Number(read.u64(packet, PACKET.length))
      samples.push(copyFrom(pointer(read.ptr(packet, PACKET.buffer)), length))
    }
  }

  return {
    add(picture) {
      if (picture.BYTES_PER_ELEMENT !== 1) throw new Error("VP9 pictures have 8-bit samples")
      vpx.vpx_img_wrap(ptr(image), I420, width, height, 1, ptr(picture))
      check(
        "vpx_codec_encode",
        vpx.vpx_codec_encode(ptr(context), ptr(image), sent, 1n, 0, GOOD_QUALITY),
      )
      sent++
      drain()
    },
    finish() {
      do
        check("vpx_codec_encode", vpx.vpx_codec_encode(ptr(context), null, -1, 1n, 0, GOOD_QUALITY))
      while (drain())
      check("vpx_codec_destroy", vpx.vpx_codec_destroy(ptr(context)))
      if (samples.length !== sent) throw new Error(`VP9: ${samples.length} of ${sent} pictures`)
      return { codec: "vp9", format, samples }
    },
  }
}
