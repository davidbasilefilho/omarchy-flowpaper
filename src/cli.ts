#!/usr/bin/env bun
import { rm } from "node:fs/promises"
import { parseArgs } from "node:util"

import { version } from "../package.json"
import { cacheFolder, forgetOldPaintings } from "./cache"
import { chooseCodec, screens, showsHdr, videoFormat } from "./hardware"
import { forgetLayout, keepLayout } from "./layout"
import {
  currentTheme,
  installedThemes,
  ownColors,
  removeWallpapers,
  wallpaperFiles,
  wallpaperFolder,
  wallpaperThemes,
} from "./omarchy"
import { type Codec, isTheme, retiredNames, type SceneName, sceneNames } from "./paint/catalog"
import { type Order, paintStills, paintThemes, startPainting, whatIsMissing } from "./painting"

const HELP = `Animated wallpapers for every Omarchy theme.

Usage: omarchy-flowpaper <command> [theme...] [options]

Commands:
  install   Paint wallpapers for your screen and put them where Omarchy finds them
  remove    Delete the wallpapers this program installed
  list      Show the themes and the styles

Without a theme, install and remove use the current one. The wallpapers are painted
on this computer, in the background. A theme of your own gets them in its colors.

Options:
  --all             Install for every installed theme, or remove from every theme
  --style <names>   Install only these styles, separated by commas
  --codec <name>    av1 or vp9. The default is what your graphics card plays
  --wait            Paint in this terminal and show the progress, not in the background
  --nvenc           Experimental: encode on an NVIDIA card. Never tested on one
  -h, --help        Show this help
  -v, --version     Show the version
`

/** A mistake in the command, which needs no stack trace. */
class UsageError extends Error {}

/** Whether `parseArgs` refused an option. */
const isBadOption = (error: unknown): error is TypeError =>
  error instanceof TypeError &&
  "code" in error &&
  typeof error.code === "string" &&
  error.code.startsWith("ERR_PARSE_ARGS")

/** The themes a command works on. `every` gives the ones that `--all` stands for. */
function pickThemes(named: string[], all: boolean, every: () => string[]): string[] {
  if (all) {
    if (named.length > 0) throw new UsageError("Name themes or use --all, not both.")
    const themes = every()
    if (themes.length === 0) throw new UsageError("Found no Omarchy themes on this computer.")
    return themes
  }
  const current = currentTheme()
  const themes = named.length > 0 ? named : current ? [current] : []
  if (themes.length === 0) throw new UsageError("Name a theme, or use --all.")
  const unknown = themes.find((theme) => !isTheme(theme) && !ownColors(theme))
  if (unknown !== undefined)
    throw new UsageError(
      `No colors for the theme "${unknown}". See the list command. If the theme is yours, switch to it first.`,
    )
  return themes
}

function pickStyles(value: string | undefined): SceneName[] {
  if (value === undefined) return [...sceneNames]
  const names = value.split(",").map((name) => name.trim())
  const styles = sceneNames.filter((style) => names.includes(style))
  const unknown = names.find((name) => !sceneNames.some((style) => style === name))
  if (unknown !== undefined)
    throw new UsageError(`No style "${unknown}". The styles are ${sceneNames.join(", ")}.`)
  return styles
}

function pickCodec(value: string | undefined): Codec {
  if (value === undefined) return chooseCodec()
  if (value === "av1" || value === "vp9") return value
  throw new UsageError(`No codec "${value}". Use av1 or vp9.`)
}

/** Says what is being painted and for which screen. */
function describe({ format }: Order): string {
  const { width, height, introFps, hdr } = format
  return `for your screen: ${width}x${height}, ${introFps} Hz${hdr ? ", HDR" : ""}`
}

async function install(themes: string[], order: Order, wait: boolean) {
  const missing = whatIsMissing(order)
  if (missing !== undefined) throw new UsageError(missing)
  if (order.nvenc)
    console.log(
      "--nvenc is experimental: it was never tested on an NVIDIA card. If a wallpaper looks wrong, run install again without it.",
    )
  await forgetOldPaintings()
  await paintStills(themes, order)
  for (const theme of themes) await removeWallpapers(wallpaperFolder(theme), retiredNames)
  await keepLayout()
  if (!wait && (await startPainting(themes, order))) {
    console.log(
      `The wallpapers are being painted in the background, ${describe(order)}. Until one is ready, you see its still picture, or the version you had.\nPick one in Omarchy's background menu. If it does not move yet, pick it again later.`,
    )
    return
  }
  console.log(`Painting ${describe(order)}.`)
  await paintThemes(themes, order)
  console.log("Done. Pick one in Omarchy's background menu.")
}

async function remove(themes: string[]) {
  let files = 0
  for (const theme of themes) files += await removeWallpapers(wallpaperFolder(theme))
  if (wallpaperThemes().every((theme) => wallpaperFiles(wallpaperFolder(theme)).length === 0)) {
    await forgetLayout()
    await rm(cacheFolder(), { recursive: true, force: true })
  }
  console.log(`Deleted ${files} files.`)
}

function list() {
  const current = currentTheme()
  console.log(`Styles: ${sceneNames.join(", ")}\n\nThemes:`)
  for (const theme of installedThemes()) {
    const notes = [theme === current && "current", ownColors(theme) && "your own"].filter(Boolean)
    console.log(`  ${theme}${notes.length > 0 ? ` (${notes.join(", ")})` : ""}`)
  }
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      all: { type: "boolean", default: false },
      style: { type: "string" },
      codec: { type: "string" },
      wait: { type: "boolean", default: false },
      nvenc: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  })
  const [command, ...named] = positionals
  if (values.version) console.log(version)
  else if (values.help || command === undefined) console.log(HELP)
  else if (command === "list") list()
  else if (command === "remove") {
    if (values.style !== undefined || values.codec !== undefined || values.wait || values.nvenc)
      throw new UsageError(
        "remove deletes every style. --style, --codec, --wait and --nvenc are for install.",
      )
    // A theme can leave Omarchy after its wallpapers were installed, so this looks in all of them.
    await remove(pickThemes(named, values.all, wallpaperThemes))
  } else if (command === "install") {
    const themes = pickThemes(named, values.all, installedThemes)
    const codec = pickCodec(values.codec)
    const hdr = codec === "av1" && (await showsHdr())
    const order = {
      styles: pickStyles(values.style),
      codec,
      format: videoFormat(await screens(), hdr),
      nvenc: values.nvenc,
    }
    await install(themes, order, values.wait)
  } else throw new UsageError(`No command "${command}". See --help.`)
}

try {
  await main()
  process.exit(0)
} catch (error) {
  const mistake = error instanceof UsageError || isBadOption(error)
  console.error(mistake ? error.message : error)
  process.exit(1)
}
