# omarchy-flowpaper

Animated wallpapers for every [Omarchy](https://omarchy.org) theme. Seven styles in the colors of each of the 24 themes, 168 in all, painted on your own computer.

![All 168 wallpapers, one theme per row and one style per column](docs/wallpapers.webp)

Each wallpaper opens with a transition when you pick it, like the ones Omarchy ships, and then moves slowly in a loop with no visible cut.

## Install

You need Omarchy on an x64 computer. The video encoders, SVT-AV1 and libvpx, are already there: they come with ffmpeg.

```sh
npm install -g omarchy-flowpaper
```

Then paint the wallpapers of the theme you are using, and pick one in Omarchy's background menu:

```sh
omarchy-flowpaper install
```

A wallpaper takes about 20 seconds on a computer with 16 threads and about 1.5 MB of disk. All of them take about an hour.

If you have no npm, download the package from the [latest release](https://github.com/davidbasilefilho/omarchy-flowpaper/releases/latest), extract it and run `package/dist/omarchy-flowpaper`.

## Use

```sh
omarchy-flowpaper install --all                      # every installed theme
omarchy-flowpaper install nord --style bloom,curves  # some styles of one theme
omarchy-flowpaper remove --all                       # delete everything it made
omarchy-flowpaper list                               # the themes and the styles
omarchy-flowpaper --help                             # every option
```

The files go to `~/.config/omarchy/backgrounds/<theme>/`, with names that start with `flowpaper-`. `remove` deletes only those.

The styles are `bloom`, `curves`, `dunes`, `orbits`, `ribbons`, `shell` and `silk`. Themes you made or installed yourself have no wallpapers yet.

### AV1 or VP9

The videos are 2560×1440 at 60 frames per second, so your graphics card should decode them. The program asks it, and uses 10-bit AV1 when it can and VP9 when it cannot. Choose one yourself with `--codec`.

## How it works

It is TypeScript on [Bun](https://bun.com), compiled ahead of time to one executable. It paints every frame on the processor, then hands them to SVT-AV1 or libvpx through `bun:ffi`. It never runs ffmpeg.

To work on it, see [docs/development.md](docs/development.md).

## License

[Apache 2.0](LICENSE)
