# `vector/` — the logo

The artwork Carom Infinity is shipped with.

## Credits

- **3D letter "C"** — human work by
  [JasminDreasond](https://github.com/JasminDreasond).
- **3D version of the character** — an AI-generated image made with **Google
  Gemini**, derived from an edited image of **"Tiny Wag"**, the official
  representation of JasminDreasond's character and internet identity. It is a
  parody of the original _Ricochet Infinity_ logo.
- **Original 2D artwork** (the non-AI version) — by the artist **Blujetink**.

> Do not feed the artwork to a training set, relicense it or pass it off as
> your own.

## What is here

| File                  | What it is                                                 |
| :-------------------- | :--------------------------------------------------------- |
| `logo-v2.vectorcraft` | The current editable source, in the `.vectorcraft` format. |
| `logo.vectorcraft`    | The previous editable source, kept for reference.          |

The master raster is **not** in this folder: it is always saved as
[`images/logo.png`](../images/logo.png), 1200 × 1200, transparent. Every icon
is rendered from it.

## What is in `images/`

| File       | What it is                                                                   |
| :--------- | :--------------------------------------------------------------------------- |
| `logo.png` | The master raster, 1200 × 1200, transparent. Every icon is rendered from it. |

`images/logo.png` is the only file the build reads. Everything else in the
repository is derived from it and can be regenerated at any time:

```sh
npm run icons
```

## Where it ends up

The command above fans the master out to the two places that need a raster
icon. Both are **generated, never committed** — `images/logo.png` is the only
copy of the raster artwork in the repository, and `.gitignore` enforces it.

### The desktop bundle — `src-tauri/icons/`

Every name `src-tauri/tauri.conf.json` and the Windows/MSIX packagers look
for: `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.png`, the nine
`Square*Logo.png` sizes and `StoreLogo.png`, plus the two containers:

- `icon.ico` — 16, 24, 32, 48, 64, 128 and 256 px.
- `icon.icns` — the `icp4`–`icp6` and `ic07`–`ic14` slots, from 16 to 1024 px.

Both are written by hand in [`scripts/icons.mjs`](../scripts/icons.mjs) and hold
PNG streams, so the only encoder involved is the one `sharp` already ships.

### The website — `src/web/`

The favicons, declared once in
[`scripts/lib/favicons.mjs`](../scripts/lib/favicons.mjs): `favicon.ico` plus
the PNGs from 16 to 512 px, `apple-touch-icon.png` included.

They are not in `src/web/` until the generator runs, which is what `predev` and
`prebuild:vite` are for: a fresh clone gets them the first time it needs them.

The [web app manifest](../src/web/AGENTS.md) that points at them is not a file:
[`scripts/manifest.mjs`](../scripts/manifest.mjs) builds it from `package.json`
and `src-tauri/tauri.conf.json` and serves it from `vite`, so the tab, the
installed window and the desktop bundle can never disagree about what the
application is called.

## Changing the logo

You need [VectorCraft](https://getartcraft.com/) to touch
`logo-v2.vectorcraft`.

1. Replace [`images/logo.png`](../images/logo.png) (keep it square and
   transparent). The raster must always be saved in `images/`, never next to
   the `.vectorcraft` file.
2. Run `npm run icons`.
3. Commit **only** `vector/` and `images/logo.png`.

Nothing below `src-tauri/icons/` or the generated favicons in `src/web/` is
tracked: every icon is a build artefact, and `.gitignore` keeps it that way.
`npm run dev` and `npm run build:vite` run the generator for you when the
output is missing, so a fresh clone just works.

### If the PNG export comes out wrong

Some exporters flatten the transparency, crop the artwork or shift the colours on
the way to PNG. When that happens, export a **PDF 1.7** first and let
[`pdftocairo`](https://poppler.freedesktop.org/) do the rasterising — it ships
with Poppler (`poppler-utils` on Debian and friends, `poppler` on Homebrew):

```sh
pdftocairo -png -transp -r 300 logo.pdf images/logo.png
```

- `-transp` keeps the background transparent. Without it you get a white square
  where the logo should be.
- `-r` is the resolution of the PDF in DPI, not the size in pixels. The
  artboard is 1200 pt, so `-r 72` gives back a 1200 × 1200 PNG; raise it only
  if you want a larger master.
