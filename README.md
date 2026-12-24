# omarchy-flowpaper

Animated wallpapers for every [Omarchy](https://omarchy.org) theme. Seven styles in the colors of each of the 24 themes, 168 in all.

![All 168 wallpapers, one theme per row and one style per column](docs/wallpapers.webp)

Each wallpaper opens with a transition when you pick it, like the ones Omarchy ships, and then moves slowly in a loop with no visible cut.

## Install

You need Omarchy on an x64 computer.

```sh
npm install -g omarchy-flowpaper
omarchy-flowpaper install
```

This downloads the seven wallpapers of the theme you are using, about 11 MB. Pick one in Omarchy's background menu.

If you have no npm, download the package from the [latest release](https://github.com/davidbasilefilho/omarchy-flowpaper/releases/latest), extract it and run `package/dist/omarchy-flowpaper`.

## Use

```sh
omarchy-flowpaper install --all                      # every installed theme
omarchy-flowpaper install nord --style bloom,curves  # some styles of one theme
omarchy-flowpaper remove --all                       # delete everything it installed
omarchy-flowpaper list                               # the themes and the styles
omarchy-flowpaper --help                             # every option
```

The files go to `~/.config/omarchy/backgrounds/<theme>/`, with names that start with `flowpaper-`. `remove` deletes only those.

The styles are `bloom`, `curves`, `dunes`, `orbits`, `ribbons`, `shell` and `silk`. Themes you made or installed yourself have no wallpapers.

### AV1 or VP9

The videos are 2560×1440, so your graphics card should decode them. The program asks it, and downloads 10-bit AV1 when it can decode that, and VP9 when it only decodes VP9. Choose one yourself with `--codec`.

## How it works

The wallpapers are painted by code, in TypeScript on [Bun](https://bun.com), and encoded with SVT-AV1 and libvpx. GitHub Actions does that and keeps the files in a [release](https://github.com/davidbasilefilho/omarchy-flowpaper/releases), so your computer only downloads them.

To work on it, see [docs/development.md](docs/development.md).

## License

[Apache 2.0](LICENSE)
