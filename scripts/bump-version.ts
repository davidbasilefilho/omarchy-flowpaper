// Usage: bun scripts/bump-version.ts <minor|patch>
import { join } from "node:path"

const manifestFile = join(import.meta.dir, "..", "package.json")

const numbers = (version: string): [minor: number, patch: number] => {
  const [, minor, patch] = /^0\.(\d+)\.(\d+)$/.exec(version) ?? []
  if (minor === undefined || patch === undefined) throw new Error(`Not a 0.X.Y version: ${version}`)
  return [Number(minor), Number(patch)]
}

/** The version a package.json text declares. */
export function versionOf(manifest: string): string {
  const parsed: unknown = JSON.parse(manifest)
  if (typeof parsed === "object" && parsed && "version" in parsed)
    if (typeof parsed.version === "string") return parsed.version
  throw new Error("package.json declares no version")
}

/** Writes another version into package.json and leaves the rest as it is. */
export async function writeVersion(next: string): Promise<string> {
  const text = await Bun.file(manifestFile).text()
  const version = versionOf(text)
  await Bun.write(manifestFile, text.replace(`"version": "${version}"`, `"version": "${next}"`))
  return version
}

/** Whether version `a` is newer than version `b`. */
export function isGreater(a: string, b: string): boolean {
  const [[minorA, patchA], [minorB, patchB]] = [numbers(a), numbers(b)]
  return minorA === minorB ? patchA > patchB : minorA > minorB
}

/** The next minor or patch version. The major version stays 0. */
export function bump(version: string, part: "minor" | "patch"): string {
  const [minor, patch] = numbers(version)
  return part === "minor" ? `0.${minor + 1}.0` : `0.${minor}.${patch + 1}`
}

if (import.meta.main) {
  const part = process.argv[2]
  if (part !== "minor" && part !== "patch") throw new Error("Name the part to bump: minor or patch")
  const next = bump(versionOf(await Bun.file(manifestFile).text()), part)
  console.log(`${await writeVersion(next)} -> ${next}`)
}
