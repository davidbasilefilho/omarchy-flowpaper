// Usage: bun scripts/publish.ts <package.tgz> <dev|latest>
// Publishes a packed file under an npm tag. The workflows run it, and npm trusts them by name, so
// there is no token. It ends without publishing when this version is already there with the same
// content, and fails when the content is another one, because npm never replaces a version.
import { appendFile } from "node:fs/promises"
import { resolve } from "node:path"

import { $ } from "bun"

const BRANCHES: Record<string, string> = { dev: "dev", latest: "main" }

const [file, tag = ""] = process.argv.slice(2)
const branch = BRANCHES[tag]
if (!file || !branch) throw new Error("Name the packed file and the npm tag: dev or latest")

const manifest: unknown = JSON.parse(await $`tar -xzOf ${file} package/package.json`.text())
if (typeof manifest !== "object" || !manifest || !("name" in manifest) || !("version" in manifest))
  throw new Error(`${file} holds no package`)
const { name, version } = manifest

const url = `https://registry.npmjs.org/${String(name)}/${String(version)}`
const found = await fetch(url, { cache: "no-store" })
if (found.ok) {
  const published = JSON.stringify(await found.json())
  const hash = new Bun.CryptoHasher("sha512").update(await Bun.file(file).bytes()).digest("base64")
  if (!published.includes(`"sha512-${hash}"`)) throw new Error(`${url} is there with other content`)
  console.log(`${url} is already published`)
} else if (found.status === 404) {
  // An older run that starts late must not move the tag back to an older commit.
  const head = (await $`git ls-remote origin refs/heads/${branch}`.text()).slice(0, 40)
  const commit = (await $`git rev-parse HEAD`.text()).trim()
  if (head === commit) {
    // npm takes a relative path such as dist/x.tgz for a GitHub repository.
    await $`npm publish ${resolve(file)} --access public --tag ${tag}`
  } else {
    console.log(`::warning::${branch} is at ${head} now, so ${commit} is not published`)
    if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "superseded=true\n")
  }
} else {
  throw new Error(`${url} answered ${found.status}`)
}
