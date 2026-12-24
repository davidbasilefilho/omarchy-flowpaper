# Development

Install [mise](https://mise.jdx.dev), then:

```sh
mise install               # Bun, hk and npm, at the versions of mise.lock
bun install                # dependencies, and the git hooks
bun run dev install nord   # run from the source
mise run verify            # type-check, lint, format check and tests
mise run build             # compile to dist/omarchy-flowpaper
```

The checks are Bun's own: `bun check`, `bun lint` and `bun fmt`. A pre-commit hook runs them on what you commit. Everything exported needs a JSDoc comment.

## Where things are

| Path               | What it does                                                  |
| ------------------ | ------------------------------------------------------------- |
| `src/scenes.ts`    | The seven styles: shapes and how they move                    |
| `src/themes.ts`    | The colors of each theme, on top of Omarchy's `colors.toml`   |
| `src/raster.ts`    | Paints shapes with shadows and light                          |
| `src/worker.ts`    | Paints frames in a thread; `src/pool.ts` shares the work      |
| `src/encode/`      | AV1, VP9, the MP4 file and the still image                    |
| `src/wallpaper.ts` | Makes the still, the transition and the loop of one wallpaper |
| `src/omarchy.ts`   | Omarchy's folders                                             |

To add a theme, add its design to `src/themes.ts`. To add a style, add it to `src/scenes.ts`. Then run `mise run sheet`, look at `docs/wallpapers.webp` and commit it.

The compiled program paints fastest when the inner loops get numbers and typed arrays. An object passed to them makes it about twice as slow, and running from the source does not show it.

## Branches and versions

Pull requests go to `dev`, and `dev` goes to `main`. Both merge by squash, so a pull request title is a [Conventional Commit](https://www.conventionalcommits.org).

Branches are named `release/<version>/<type>/<change>`, and the one that sets the version is `release/<version>/version`. Versions stay at `0.Y.Z`. The version on `dev` must be higher than the one on `main`: `mise run bump:minor` or `mise run bump:patch` sets it.

## Publishing

| Push to | Workflow     | npm tag  | GitHub                         |
| ------- | ------------ | -------- | ------------------------------ |
| `dev`   | `dev.yml`    | `dev`    | Prerelease with the date in it |
| `main`  | `stable.yml` | `latest` | Release                        |

npm trusts the two workflows by file name and environment (`npm-dev` and `npm-stable`), so no token is stored. If you rename one, add it again with `npm trust github`.

### Reconcile

After a release, `reconcile.yml` merges `main` back into `dev`, which keeps the next release free of conflicts. It pushes as a GitHub App, because `dev` takes no other push. To set it up:

1. Create or reuse a GitHub App with write access to contents and workflows, and install it on this repository.
2. Add its `APP_CLIENT_ID` and `APP_PRIVATE_KEY` as secrets of the `reconcile` environment.
3. Add the App to the bypass list of the `dev` ruleset.

Until then, the workflow fails after each release and says so.
