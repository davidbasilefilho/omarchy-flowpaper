# Development

Install [mise](https://mise.jdx.dev), then:

```sh
mise install               # Bun, hk and npm, at the versions of mise.lock
bun install                # dependencies, and the git hooks
bun run dev list           # run the program from the source
mise run verify            # type-check, lint, format check and tests
mise run build             # compile to dist/omarchy-flowpaper
```

The checks are Bun's own: `bun check`, `bun lint` and `bun fmt`. A pre-commit hook runs them on what you commit. Before you push, also run the tests of what you changed, for example `bun test tests/encode.test.ts`. The pull request runs all of them. Everything exported needs a JSDoc comment.

## Where things are

Everything is painted on the person's computer, by the code in `src/paint/`. CI paints no wallpaper: it only tests the code and publishes the program. The colors of the themes that a person made are arranged by `arrange` in `themes.ts` instead of by hand.

| Path                     | What it does                                                |
| ------------------------ | ----------------------------------------------------------- |
| `src/cli.ts`             | The commands                                                |
| `src/painting.ts`        | Paints the themes, and chooses what encodes them            |
| `src/cache.ts`           | Keeps what was painted there                                |
| `src/layout.ts`          | Keeps the style when the theme changes                      |
| `src/hardware.ts`        | What the graphics card plays, the screens and the processor |
| `src/omarchy.ts`         | Omarchy's folders, and the person's own themes              |
| `src/paint/catalog.ts`   | The names of the themes, styles and files                   |
| `src/paint/scenes.ts`    | The eleven styles: shapes and how they move                 |
| `src/paint/themes.ts`    | The colors of each theme, on top of Omarchy's `colors.toml` |
| `src/paint/raster.ts`    | Paints shapes with shadows and light                        |
| `src/paint/pixels.ts`    | Turns painted colors into the pixels of a still or a video  |
| `src/paint/worker.ts`    | Paints in a thread; `pool.ts` shares the work               |
| `src/paint/encode/`      | AV1, VP9, the MP4 file and the still image                  |
| `src/paint/wallpaper.ts` | Makes the still, the opening and the loop of one wallpaper  |

To add a theme, add its name to `catalog.ts` and its design to `themes.ts`. To add a style, add its name to `catalog.ts` and its shapes to `scenes.ts`. Every style moves the same way, so a shape is only the points its edge follows and the side it lies on. Then run `mise run sheet`, look at `docs/wallpapers.webp` and commit it.

## Painting

`bun scripts/paint.ts nord painted curves` paints one wallpaper on the processor into the folder `painted`, in both video formats. It needs SVT-AV1 4 and libvpx 1.17, which Arch Linux has. Without a style it paints all eleven.

`install` paints the missing stills first and then starts itself again with `--wait`, as a unit of systemd, which makes the videos. `mise run update` and the compiled program do the same.

Three encoders make AV1, all called through `bun:ffi`: `vaapi.ts` on the graphics card, `av1.ts` (SVT-AV1) on the processor, and `nvenc.ts` on an NVIDIA card, only with `--nvenc`. `painting.ts` tries the card first and goes on with the processor when it fails. `nvenc.ts` has only run against a stand-in for the library that checked each struct with NVIDIA's header. Whoever has such a card: please say how it looks.

The quality was chosen by comparing the decoded video with the painted pictures. Flat colors show blocks and trembling that a film would hide, so look at a result with its contrast raised before you change the preset or the quality.

For HDR, `style` leaves the colors as bright as the theme has them, `scenes.ts` adds light along the edges, and `pixels.ts` writes BT.2020 with the PQ curve, with white at 203 cd/m². The player moves white to where the person has it. `owe status` reports that as `hdr_white`, which is also how the program knows that the player shows HDR.

The program has the version of its painter built in, a name made from the content of `src/paint/`. The cache is kept under that name, so an update paints again only when that code has changed. In `bun run dev install` it is the `src/paint/` you have committed, so commit a change there before you try it, or delete the cache.

Versions up to 0.1.1 download their wallpapers from the releases named `wallpapers-…`. Never delete those. No new ones are made.

## Branches and versions

Pull requests go to `dev`, and `dev` goes to `main`. Both merge by squash, so a pull request title is a [Conventional Commit](https://www.conventionalcommits.org). The [`check-pull-request`](https://github.com/davidbasilefilho/worker-app/blob/main/docs/check-pull-request.md) action of Worker App checks the title, and that only `dev` goes to `main`.

Branches are named `release/<version>/<type>/<change>`, and the one that sets the version is `release/<version>/version`. Versions stay at `0.Y.Z`. The version on `dev` must be higher than the one on `main`: `mise run bump:minor` or `mise run bump:patch` sets it.

After a release, run `mise run update` on the computer it was made on. It installs the published version for every theme, with what its screen needs.

## Publishing

| Push to | Workflow     | npm tag  | GitHub                         |
| ------- | ------------ | -------- | ------------------------------ |
| `dev`   | `dev.yml`    | `dev`    | Prerelease with the date in it |
| `main`  | `stable.yml` | `latest` | Release                        |

npm trusts the two workflows by file name and environment (`npm-dev` and `npm-stable`), so no token is stored. If you rename one, add it again with `npm trust github`.

After npm has the package, the [`release`](https://github.com/davidbasilefilho/worker-app/blob/main/docs/release.md) action of Worker App makes the tag and the GitHub release, with the package in it.

### Reconcile

After a release, `reconcile.yml` merges `main` back into `dev` with the [`squash-reconcile`](https://github.com/davidbasilefilho/worker-app/blob/main/docs/squash-reconcile.md) action of Worker App, which keeps the next release free of conflicts. After a push to `dev`, it also updates the open pull requests that hold work already squashed.

It pushes as a GitHub App, `worker-app-code`, because `dev` takes no other push. The App's credentials are in the `reconcile` environment, which only `main` and `dev` can use, and the App is on the bypass list of the `dev` ruleset. The [setup guide](https://github.com/davidbasilefilho/worker-app/blob/main/docs/setup.md) has every step.

### Settings

The merge settings and the rulesets are in `.github/settings.json`. After a push to `main`, and once a week, `settings.yml` compares them with GitHub through the [`apply-settings`](https://github.com/davidbasilefilho/worker-app/blob/main/docs/apply-settings.md) action of Worker App and shows each difference in the summary of the run. Nothing changes until the run is approved in the `settings` environment. Change the file, not the settings on GitHub.

The tag of a release, also of the old `wallpapers-…` ones, can be created but not moved or deleted.
