import { existsSync } from "node:fs"
import { rm } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

import { save } from "./save"

const UNIT = "omarchy-flowpaper-layout"

/**
 * Omarchy remembers one wallpaper for each theme. Whenever the wallpaper changes to one of ours,
 * this makes it remember the same style for every theme that has it.
 */
const SCRIPT = `#!/bin/bash
state=$HOME/.local/state/omarchy
folder=$HOME/.config/omarchy/backgrounds
picture=$(readlink "$state/current/background")
[[ $picture == "$folder"/*/flowpaper-*.webp ]] || exit 0
mkdir -p "$state/theme-backgrounds"
for same in "$folder"/*/"\${picture##*/}"; do
  theme=\${same%/*}
  printf '%s\\n' "$same" >"$state/theme-backgrounds/\${theme##*/}"
done
`

/** The files of the unit that runs the script, relative to the home folder. */
const FILES = {
  ".local/share/omarchy-flowpaper/keep-layout": SCRIPT,
  [`.config/systemd/user/${UNIT}.service`]: `[Unit]
Description=Use the same flowpaper style in every Omarchy theme

[Service]
Type=oneshot
ExecStart=/bin/bash %h/.local/share/omarchy-flowpaper/keep-layout
`,
  [`.config/systemd/user/${UNIT}.path`]: `[Unit]
Description=Notice when the Omarchy wallpaper changes

[Path]
PathChanged=%h/.local/state/omarchy/current

[Install]
WantedBy=default.target
`,
}

const systemctl = (...args: string[]) => Bun.$`systemctl --user ${args}`.quiet().nothrow()

/** Writes the files that keep the style when the theme changes. */
export async function writeKeeper(home: string = homedir()): Promise<void> {
  for (const [name, text] of Object.entries(FILES))
    await save(home, name, new TextEncoder().encode(text))
}

/** Keeps the style in use when the person changes the theme, from now on and after a restart. */
export async function keepLayout(): Promise<boolean> {
  await writeKeeper()
  await systemctl("daemon-reload")
  const { exitCode } = await systemctl("enable", "--now", `${UNIT}.path`)
  await systemctl("start", `${UNIT}.service`)
  return exitCode === 0
}

/** Undoes {@link keepLayout}. */
export async function forgetLayout(home: string = homedir()): Promise<void> {
  const files = Object.keys(FILES)
    .map((name) => join(home, name))
    .filter((file) => existsSync(file))
  if (files.length === 0) return
  await systemctl("disable", "--now", `${UNIT}.path`)
  await Promise.all(files.map((file) => rm(file)))
  await systemctl("daemon-reload")
}
