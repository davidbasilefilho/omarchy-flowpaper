# omarchy-flowpaper

Animated wallpapers for every [Omarchy](https://omarchy.org) theme. Eleven styles in the colors of each of the 24 themes, and in the colors of any theme you made yourself.

![The eleven styles, one per column, in the 24 themes, one per row](docs/wallpapers.webp)

Each wallpaper opens with a transition when you pick it, like the ones Omarchy ships, and then moves slowly in a loop with no visible cut.

## Install

You need Omarchy on an x64 computer.

```sh
npx omarchy-flowpaper install
```

`bunx omarchy-flowpaper install` does the same. It downloads the wallpapers of the theme you are using, about 10 MB. Pick one in Omarchy's background menu.

If you have neither, download the package from the [latest release](https://github.com/davidbasilefilho/omarchy-flowpaper/releases/latest), extract it and run `package/dist/omarchy-flowpaper`.

## Use

```sh
npx omarchy-flowpaper install --all                      # every installed theme
npx omarchy-flowpaper install nord --style folds,curves  # some styles of one theme
npx omarchy-flowpaper remove --all                       # delete everything it installed
npx omarchy-flowpaper list                               # the themes and the styles
npx omarchy-flowpaper --help                             # every option
```

The files go to `~/.config/omarchy/backgrounds/<theme>/`, with names that start with `flowpaper-`. `remove` deletes only those.

The styles are `canyon`, `curves`, `folds`, `petals`, `sails`, `slopes` and `wave`.

### Your own themes

The command is the same for a theme that you made, installed or changed. Its colors exist only on your computer, so the wallpapers are painted there, from the theme's `colors.toml`. That takes a few minutes and keeps the processor busy. Add `--style` to paint only the ones you want.

### AV1 or VP9

The videos come in two formats, AV1 and VP9. AV1 looks a little better. The program checks whether your graphics card plays AV1. If it does, you get AV1, and if not, VP9. To choose yourself, add `--codec av1` or `--codec vp9`.

## How it works

The wallpapers are painted by code, in TypeScript on [Bun](https://bun.com), and encoded with SVT-AV1 and libvpx. GitHub Actions does that and keeps the files in a [release](https://github.com/davidbasilefilho/omarchy-flowpaper/releases), so your computer only downloads them. Only the wallpapers of your own themes are painted on your computer, with the same code.

To work on it, see [docs/development.md](docs/development.md).

## License

[Apache 2.0](LICENSE)
