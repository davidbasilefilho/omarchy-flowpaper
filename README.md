# omarchy-flowpaper

Animated wallpapers for every [Omarchy](https://omarchy.org) theme. Eleven styles in the colors of each of the 24 themes, and in the colors of any theme you made yourself.

![The eleven styles, one per column, in the 24 themes, one per row](docs/wallpapers.webp)

Each wallpaper opens with a transition when you pick it, like the ones Omarchy ships, and then moves slowly in a loop with no visible cut. When you change the theme, the style stays: if you were using `curves`, the new theme opens with `curves` in its own colors.

## Install

You need Omarchy on an x64 computer.

```sh
npx omarchy-flowpaper install
```

`bunx omarchy-flowpaper install` does the same. It paints the wallpapers of the theme you are using on your computer, for the size and the rate of your screen, and nothing is downloaded but the colors of the theme. First come the still pictures, in a few seconds, so you can pick one in Omarchy's background menu at once. The videos follow in the background. If yours does not move yet, pick it again later. The wallpapers you already have stay until the new ones are ready.

If you have neither, download the package from the [latest release](https://github.com/davidbasilefilho/omarchy-flowpaper/releases/latest), extract it and run `package/dist/omarchy-flowpaper`.

## Use

```sh
npx omarchy-flowpaper install --all                      # every installed theme
npx omarchy-flowpaper install nord --style folds,curves  # some styles of one theme
npx omarchy-flowpaper install --wait                     # paint in the terminal and show the progress
npx omarchy-flowpaper remove --all                       # delete everything it installed
npx omarchy-flowpaper list                               # the themes and the styles
npx omarchy-flowpaper --help                             # every option
```

The files go to `~/.config/omarchy/backgrounds/<theme>/`, with names that start with `flowpaper-`. `remove` deletes only those. Each wallpaper takes about 3 to 10 MB on a 1080p screen.

The styles are `bloom`, `canopy`, `canyon`, `curves`, `folds`, `petals`, `ribbon`, `river`, `slopes`, `wave` and `weave`.

To update, run `npx omarchy-flowpaper@latest install --all`.

### Your own themes

The command is the same for a theme that you made, installed or changed. Its wallpapers get their colors from the theme's `colors.toml`. Add `--style` to paint only the ones you want.

### On your computer

Painting uses up to half of your processor and gives way to everything else you run. The videos are encoded by your graphics card if it can encode AV1, and otherwise by the processor, which looks as good and takes longer. That needs the package `svt-av1`, which Omarchy has. If the card fails, the processor takes over by itself. Each wallpaper is painted once and kept in `~/.cache/omarchy-flowpaper/`.

The opening has one picture for each time your screen refreshes, so it moves as smoothly as the rest of your desktop. If you change your screen, run `install` again.

This was tested on an AMD card. Intel cards use the same way (VA-API), but nobody has tried one yet.

**NVIDIA, experimental:** `--nvenc` encodes on an NVIDIA card. It was never tested on one, so it is off unless you ask for it, and without it an NVIDIA computer uses the processor. If a wallpaper looks wrong, run `install` again without `--nvenc`.

### HDR

If your screen is in HDR mode, `install` paints the wallpapers for it. They have the full colors of the theme, stronger than an ordinary screen can show, and light along the edges. White is as bright as you set it for your windows in Hyprland (`sdr_max_luminance`), and nothing is brighter than your screen (`max_luminance`). If you turn HDR on or off, run `install` again.

This needs a graphics card that plays AV1, and a version of [OWE](https://github.com/omacom/owe), which plays Omarchy's wallpapers, that shows HDR. Omarchy does not have one yet. Until then you get the same wallpapers as on any other screen.

### AV1 or VP9

The videos come in two formats, AV1 and VP9. AV1 looks a little better. The program checks whether your graphics card plays AV1. If it does, you get AV1, and if not, VP9. To choose yourself, add `--codec av1` or `--codec vp9`.

## How it works

The wallpapers are painted by code, in TypeScript on [Bun](https://bun.com), and encoded by your graphics card, SVT-AV1 or libvpx. All of it happens on your computer.

To keep the style when the theme changes, `install` adds a small systemd unit, `omarchy-flowpaper-layout.path`, to your user. `remove --all` takes it away.

To work on it, see [docs/development.md](docs/development.md).

## License

[Apache 2.0](LICENSE)
