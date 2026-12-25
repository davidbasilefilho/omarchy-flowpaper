# omarchy-flowpaper

Animated wallpapers for every [Omarchy](https://omarchy.org) theme. Eleven styles in the colors of each of the 24 themes, and in the colors of any theme you made yourself.

![The eleven styles, one per column, in the 24 themes, one per row](docs/wallpapers.webp)

Each wallpaper opens with a transition when you pick it, like the ones Omarchy ships, and then moves slowly in a loop with no visible cut. When you change the theme, the style stays: if you were using `curves`, the new theme opens with `curves` in its own colors.

## Install

You need Omarchy on an x64 computer.

```sh
npx omarchy-flowpaper install
```

`bunx omarchy-flowpaper install` does the same. It downloads the wallpapers of the theme you are using, about 45 MB. Pick one in Omarchy's background menu.

If you have neither, download the package from the [latest release](https://github.com/davidbasilefilho/omarchy-flowpaper/releases/latest), extract it and run `package/dist/omarchy-flowpaper`.

## Use

```sh
npx omarchy-flowpaper install --all                      # every installed theme
npx omarchy-flowpaper install nord --style folds,curves  # some styles of one theme
npx omarchy-flowpaper remove --all                       # delete everything it installed
npx omarchy-flowpaper list                               # the themes and the styles
npx omarchy-flowpaper --help                             # every option
```

The files go to `~/.config/omarchy/backgrounds/<theme>/`, with names that start with `flowpaper-`. `remove` deletes only those. Each wallpaper takes about 4 MB.

The styles are `bloom`, `canopy`, `canyon`, `curves`, `folds`, `petals`, `ribbon`, `river`, `slopes`, `wave` and `weave`.

To update, run `npx omarchy-flowpaper@latest install --all`.

### Your own themes

The command is the same for a theme that you made, installed or changed. Its colors exist only on your computer, so the wallpapers are painted there, from the theme's `colors.toml`. That takes a few minutes and uses up to half of the processor. Add `--style` to paint only the ones you want.

### Fast screens

The openings you download have 60 pictures per second. If your screen is faster, `install` paints them again on your computer, one for each time the screen refreshes, so they move as smoothly as the rest of your desktop. This needs the package `svt-av1`, which Omarchy has. It happens in the background after the command ends, on up to half of your processor, and gives way to everything else you run. Each opening is painted once and kept in `~/.cache/omarchy-flowpaper/`. Add `--no-paint` to keep the ones you downloaded.

### AV1 or VP9

The videos come in two formats, AV1 and VP9. AV1 looks a little better. The program checks whether your graphics card plays AV1. If it does, you get AV1, and if not, VP9. To choose yourself, add `--codec av1` or `--codec vp9`.

## How it works

The wallpapers are painted by code, in TypeScript on [Bun](https://bun.com), and encoded with SVT-AV1 and libvpx. GitHub Actions does that and keeps the files in a [release](https://github.com/davidbasilefilho/omarchy-flowpaper/releases), so your computer downloads them. The openings for fast screens and the wallpapers of your own themes are painted on your computer, with the same code.

To keep the style when the theme changes, `install` adds a small systemd unit, `omarchy-flowpaper-layout.path`, to your user. `remove --all` takes it away.

To work on it, see [docs/development.md](docs/development.md).

## License

[Apache 2.0](LICENSE)
