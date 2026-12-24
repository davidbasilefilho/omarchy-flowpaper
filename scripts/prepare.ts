// Installs the git hooks after `bun install`. Does nothing in CI or outside a git work tree.
import { $ } from "bun"

const inside = await $`git rev-parse --is-inside-work-tree`.quiet().nothrow()
if (!process.env.CI && inside.exitCode === 0) await $`mise x -- hk install --mise`
