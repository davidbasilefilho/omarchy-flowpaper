// Turns the version in package.json into the prerelease of the current commit, for example
// 0.2.0-dev.2026-12-24.18-05-09.g1a2b3c4. It comes from the commit alone, so a second run of the
// same workflow gives the same version.
import { $ } from "bun"

import { version } from "../package.json"
import { writeVersion } from "./bump-version"

const commit = (await $`git rev-parse HEAD`.text()).trim()
const time = new Date(Number(await $`git show -s --format=%ct HEAD`.text()) * 1000)
const [date, clock] = time.toISOString().slice(0, 19).split("T")

const next = `${version}-dev.${date}.${clock?.replaceAll(":", "-")}.g${commit.slice(0, 7)}`
await writeVersion(next)
console.log(next)
