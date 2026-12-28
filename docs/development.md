# Development

Install [mise](https://mise.jdx.dev), then:

```sh
mise install               # Bun, hk and npm, at the versions of mise.lock
bun install                # dependencies, and the git hooks
bun run dev list           # run the program from the source
mise run verify            # type-check, lint, format check and tests
mise run build             # compile to dist/omarchy-flowpaper
```

The checks are Bun's own: `bun check`, `bun lint` and `bun fmt`. A pre-commit hook runs them on what you commit. Before you push, also run the tests of what you changed, for example `bun test tests/download.test.ts`. The pull request runs all of them. Everything exported needs a JSDoc comment.

## Where things are

The program downloads finished wallpapers. The code that paints them is in `src/paint/`, and runs on GitHub. The program also has it built in, for three things: the openings on screens faster than 60 Hz, everything on screens in HDR mode, and the themes that a person made, whose colors are arranged by `arrange` in `themes.ts` instead of by hand.

| Path                     | What it does                                                |
| ------------------------ | ----------------------------------------------------------- |
| `src/cli.ts`             | The commands                                                |
| `src/download.ts`        | Downloads the wallpapers of a theme                         |
| `src/painting.ts`        | Paints on the person's computer                             |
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

`bun scripts/paint.ts nord painted curves` paints one wallpaper into the folder `painted`, as the archives that the program downloads. It needs SVT-AV1 4 and libvpx 1.17, which Arch Linux has. Without a style it paints all eleven.

HDR is painted only on the person's computer. `style` leaves the colors as bright as the theme has them, `scenes.ts` adds light along the edges, and `pixels.ts` writes BT.2020 with the PQ curve, with white at 203 cd/m². The player moves white to where the person has it. `owe status` reports that as `hdr_white`, which is also how the program knows that the player shows HDR.

On a push to `dev` or `main`, `wallpapers.yml` paints everything, one job per theme, and puts the archives in a release named after the content of `src/paint/`, such as `wallpapers-1a2b3c4d5e6f`. If that release exists, it paints nothing. The program has the name of its release built in, so keep the old ones: earlier versions still download from them.

`bun run dev install` downloads from the release of the `src/paint/` you have committed, so it answers 404 until that release exists.

## Branches and versions

Pull requests go to `dev`, and `dev` goes to `main`. Both merge by squash, so a pull request title is a [Conventional Commit](https://www.conventionalcommits.org). The [`check-pull-request`](https://github.com/davidbasilefilho/worker-app/blob/main/docs/check-pull-request.md) action of Worker App checks the title, and that only `dev` goes to `main`.

Branches are named `release/<version>/<type>/<change>`, and the one that sets the version is `release/<version>/version`. Versions stay at `0.Y.Z`. The version on `dev` must be higher than the one on `main`: `mise run bump:minor` or `mise run bump:patch` sets it.

Every new version updates the wallpapers of all the themes that Omarchy ships, which happens by itself in the release, and those of the computer it was made on. After the release, run `mise run update` there. It installs the published version for every theme, with what its screen needs.

## Publishing

| Push to | Workflow     | npm tag  | GitHub                         |
| ------- | ------------ | -------- | ------------------------------ |
| `dev`   | `dev.yml`    | `dev`    | Prerelease with the date in it |
| `main`  | `stable.yml` | `latest` | Release                        |

npm trusts the two workflows by file name and environment (`npm-dev` and `npm-stable`), so no token is stored. If you rename one, add it again with `npm trust github`.

After npm has the package, the [`release`](https://github.com/davidbasilefilho/worker-app/blob/main/docs/release.md) action of Worker App makes the tag and the GitHub release, with the package in it.

### Reconcile

After a release, `reconcile.yml` merges `main` back into `dev` with the [`squash-reconcile`](https://github.com/davidbasilefilho/worker-app/blob/main/docs/squash-reconcile.md) action of Worker App, which keeps the next release free of conflicts. After a push to `dev`, it also updates the open pull requests that hold work already squashed.

It pushes as a GitHub App, `davidbasilefilho-squash-reconcile`, because `dev` takes no other push. The App's credentials are in the `reconcile` environment, which only `main` and `dev` can use, and the App is on the bypass list of the `dev` ruleset. The [setup guide](https://github.com/davidbasilefilho/worker-app/blob/main/docs/setup.md) has every step.

### Settings

The merge settings and the rulesets are in `.github/settings.json`. After a push to `main`, and once a week, `settings.yml` compares them with GitHub through the [`apply-settings`](https://github.com/davidbasilefilho/worker-app/blob/main/docs/apply-settings.md) action of Worker App and shows each difference in the summary of the run. Nothing changes until the run is approved in the `settings` environment. Change the file, not the settings on GitHub.

A tag of a release, of the program or of the wallpapers, can be created but not moved or deleted.
