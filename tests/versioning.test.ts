import { expect, test } from "bun:test"

import { $ } from "bun"

import { version } from "../package.json"
import { bump, isGreater, versionOf } from "../scripts/bump-version"

test("the version is ZeroVer", () => {
  expect(version).toMatch(/^0\.\d+\.\d+$/)
})

test("versions compare and advance by number", () => {
  expect(isGreater("0.10.0", "0.9.9")).toBe(true)
  expect(isGreater("0.1.0", "0.1.0")).toBe(false)
  expect(isGreater("0.1.9", "0.2.0")).toBe(false)
  expect(bump("0.4.7", "minor")).toBe("0.5.0")
  expect(bump("0.4.7", "patch")).toBe("0.4.8")
})

/** The merge that brings main back into dev has main as its second parent. */
const isSyncBack = async () => {
  const parent = await $`git rev-parse --verify --quiet HEAD^2`.nothrow().quiet()
  const main = await $`git rev-parse origin/main`.quiet()
  return parent.exitCode === 0 && parent.text() === main.text()
}

test("the version is greater than the one on main", async () => {
  // On main itself the two are the same by definition.
  if (process.env.GITHUB_REF_NAME === "main" && process.env.GITHUB_EVENT_NAME === "push") return
  const found = await $`git rev-parse --verify --quiet origin/main`.nothrow().quiet()
  if (found.exitCode !== 0) {
    // A checkout without main cannot prove anything, so in CI that is a mistake in the workflow.
    expect(process.env.CI).toBeUndefined()
    return
  }
  if (await isSyncBack()) return
  const main = await $`git show origin/main:package.json`.nothrow().quiet()
  // Before the first release, main has no package.
  if (main.exitCode !== 0) return
  expect(isGreater(version, versionOf(main.text()))).toBe(true)
})
