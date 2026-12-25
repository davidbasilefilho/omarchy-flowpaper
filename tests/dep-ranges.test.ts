import { expect, test } from "bun:test"

import manifest from "../package.json"

/** ^X.0.0, ^0.X.0 or ^0.0.X, so the lockfile alone decides the exact version. */
const RANGE = /^\^(?:[1-9]\d*\.0\.0|0\.[1-9]\d*\.0|0\.0\.\d+)$/

test("every declared dependency range is a zeroed caret", () => {
  for (const [name, range] of Object.entries(manifest.devDependencies))
    expect(range, name).toMatch(RANGE)
  expect(manifest).not.toHaveProperty("dependencies")
})
