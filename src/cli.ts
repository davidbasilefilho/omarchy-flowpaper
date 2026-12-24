#!/usr/bin/env bun
import { parseArgs } from "node:util"

import { version } from "../package.json"
import { chooseCodec, type Codec } from "./encode/codec"
import {
  currentTheme,
  installedThemes,
  isInstalled,
  removeWallpapers,
  wallpaperFolder,
} from "./omarchy"
import { createPool, defaultThreads } from "./pool"
import type { SceneName } from "./scenes"
import { sceneNames, themeNames } from "./themes"
import { makeWallpaper } from "./wallpaper"

const HELP = `Animated wallpapers for every Omarchy theme, painted on your computer.

Usage: omarchy-flowpaper <command> [theme...] [options]

Commands:
  install   Paint wallpapers and put them where Omarchy finds them
  remove    Delete the wallpapers this program made
  list      Show the themes and the styles

Without a theme, install and remove use the current one.

Options:
  --all             Use every installed theme
  --style <names>   Paint only these styles, separated by commas
  --codec <name>    av1 or vp9. The default is what your graphics card decodes
  --threads <n>     Threads to paint with. The default leaves four free
  --force           Paint again what is already there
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

function pickThemes(named: string[], all: boolean): string[] {
  if (all) return installedThemes()
  const current = currentTheme()
  const themes = named.length > 0 ? named : current ? [current] : []
  if (themes.length === 0) throw new UsageError("Name a theme, or use --all.")
  const unknown = themes.find((theme) => !themeNames.includes(theme))
  if (unknown)
    throw new UsageError(`No wallpapers for the theme "${unknown}". See the list command.`)
  return themes
}

function pickStyles(value: string | undefined): SceneName[] {
  if (value === undefined) return sceneNames
  const names = value.split(",").map((name) => name.trim())
  const styles = sceneNames.filter((scene) => names.includes(scene))
  const unknown = names.find((name) => !sceneNames.some((scene) => scene === name))
  if (unknown !== undefined)
    throw new UsageError(`No style "${unknown}". The styles are ${sceneNames.join(", ")}.`)
  return styles
}

function pickCodec(value: string | undefined): Codec {
  if (value === undefined) return chooseCodec()
  if (value === "av1" || value === "vp9") return value
  throw new UsageError(`No codec "${value}". Use av1 or vp9.`)
}

function pickThreads(value: string | undefined): number {
  if (value === undefined) return defaultThreads()
  const threads = Number(value)
  if (!Number.isInteger(threads) || threads < 1 || threads > 256)
    throw new UsageError("--threads takes a whole number from 1 to 256.")
  return threads
}

async function install(
  themes: string[],
  styles: SceneName[],
  codec: Codec,
  threads: number,
  force: boolean,
) {
  const wanted = themes.flatMap((theme) => styles.map((scene) => ({ theme, scene })))
  const jobs = wanted.filter(
    ({ theme, scene }) => force || !isInstalled(wallpaperFolder(theme), scene),
  )
  const kept = wanted.length - jobs.length
  if (kept > 0) console.log(`${kept} already there. Use --force to paint them again.`)
  if (jobs.length === 0) return
  console.log(`Painting ${jobs.length} with ${threads} threads, as ${codec.toUpperCase()} video.`)
  const pool = createPool(threads)
  let done = 0
  for (const { theme, scene } of jobs) {
    const start = performance.now()
    await makeWallpaper(pool, theme, scene, codec, wallpaperFolder(theme))
    const seconds = ((performance.now() - start) / 1000).toFixed(0)
    console.log(`[${++done}/${jobs.length}] ${theme} ${scene} (${seconds} s)`)
  }
  pool.close()
  console.log("Done. Pick one with Omarchy's background menu.")
}

async function remove(themes: string[]) {
  let files = 0
  for (const theme of themes) files += await removeWallpapers(wallpaperFolder(theme))
  console.log(`Deleted ${files} files.`)
}

function list() {
  const current = currentTheme()
  console.log(`Styles: ${sceneNames.join(", ")}\n\nThemes:`)
  for (const theme of themeNames) console.log(`  ${theme}${theme === current ? " (current)" : ""}`)
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      all: { type: "boolean", default: false },
      style: { type: "string" },
      codec: { type: "string" },
      threads: { type: "string" },
      force: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  })
  const [command, ...named] = positionals
  if (values.version) console.log(version)
  else if (values.help || command === undefined) console.log(HELP)
  else if (command === "list") list()
  else if (command === "remove") await remove(pickThemes(named, values.all))
  else if (command === "install")
    await install(
      pickThemes(named, values.all),
      pickStyles(values.style),
      pickCodec(values.codec),
      pickThreads(values.threads),
      values.force,
    )
  else throw new UsageError(`No command "${command}". See --help.`)
}

try {
  await main()
  process.exit(0)
} catch (error) {
  const mistake = error instanceof UsageError || isBadOption(error)
  console.error(mistake ? error.message : error)
  process.exit(1)
}
