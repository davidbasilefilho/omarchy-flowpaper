#!/usr/bin/env bun
import { parseArgs } from "node:util"

import { version } from "../package.json"
import { download, releaseUrl } from "./download"
import { chooseCodec } from "./hardware"
import { currentTheme, installedThemes, removeWallpapers, wallpaperFolder } from "./omarchy"
import {
  archiveOf,
  type Codec,
  isTheme,
  type SceneName,
  sceneNames,
  type ThemeName,
  themeNames,
} from "./paint/catalog"

const HELP = `Animated wallpapers for every Omarchy theme.

Usage: omarchy-flowpaper <command> [theme...] [options]

Commands:
  install   Download wallpapers and put them where Omarchy finds them
  remove    Delete the wallpapers this program installed
  list      Show the themes and the styles

Without a theme, install and remove use the current one.

Options:
  --all             Install for every installed theme, or remove from every theme
  --style <names>   Install only these styles, separated by commas
  --codec <name>    av1 or vp9. The default is what your graphics card decodes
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
function pickThemes(named: string[], all: boolean, every: () => ThemeName[]): ThemeName[] {
  if (all) {
    if (named.length > 0) throw new UsageError("Name themes or use --all, not both.")
    const themes = every()
    if (themes.length === 0) throw new UsageError("Found no Omarchy themes on this computer.")
    return themes
  }
  const current = currentTheme()
  const themes = named.length > 0 ? named : current ? [current] : []
  if (themes.length === 0) throw new UsageError("Name a theme, or use --all.")
  return themes.map((theme) => {
    if (isTheme(theme)) return theme
    throw new UsageError(`No wallpapers for the theme "${theme}". See the list command.`)
  })
}

function pickStyles(value: string | undefined): SceneName[] {
  if (value === undefined) return [...sceneNames]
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

async function install(themes: ThemeName[], styles: SceneName[], codec: Codec) {
  for (const theme of themes) {
    const url = `${releaseUrl()}/${archiveOf(theme, codec)}`
    const bytes = await download(url, styles, wallpaperFolder(theme))
    console.log(`${theme}: ${styles.join(", ")} (${(bytes / 1e6).toFixed(1)} MB)`)
  }
  console.log("Done. Pick one in Omarchy's background menu.")
}

async function remove(themes: ThemeName[]) {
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
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  })
  const [command, ...named] = positionals
  if (values.version) console.log(version)
  else if (values.help || command === undefined) console.log(HELP)
  else if (command === "list") list()
  else if (command === "remove") {
    if (values.style !== undefined || values.codec !== undefined)
      throw new UsageError("remove deletes every style. --style and --codec are for install.")
    // A theme can leave Omarchy after its wallpapers were installed, so this looks in all of them.
    await remove(pickThemes(named, values.all, () => [...themeNames]))
  } else if (command === "install") {
    const themes = pickThemes(named, values.all, installedThemes)
    await install(themes, pickStyles(values.style), pickCodec(values.codec))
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
