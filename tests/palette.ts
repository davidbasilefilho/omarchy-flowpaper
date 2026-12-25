const COLORS = {
  accent: "#81a1c1",
  background: "#2e3440",
  dark_background: "#272c36",
  darker_background: "#20242c",
  foreground: "#d8dee9",
  red: "#bf616a",
  orange: "#d08770",
  yellow: "#ebcb8b",
  green: "#a3be8c",
  cyan: "#88c0d0",
  blue: "#81a1c1",
  magenta: "#b48ead",
  brown: "#8f6b5a",
}

/** A theme's `colors.toml`, for tests that run where Omarchy is not installed. */
export const paletteToml = (mode: "dark" | "light" = "dark"): string =>
  Object.entries({ mode, ...COLORS })
    .map(([name, value]) => `${name} = "${value}"`)
    .join("\n")
