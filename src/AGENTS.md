# `src/` — the six layers

The source is a pipeline. A file that ships with the game is read **once**, by
the builder, and every layer after that only ever sees the JSON the builder
wrote. Nothing skips a step, and no layer reaches back to the one before it.

```text
  game installation
        │  data.dat + the loose files
        ▼
  ┌─────────────────┐   decodes, normalises, writes dump/ + r-dump.dat
  │  src/builders/  │   and is the reference for src/types/
  └─────────────────┘
        │
        ▼
  dump/  (or r-dump.dat)
        │
        ▼
  ┌─────────────────┐   models the documents as classes with behaviour
  │   src/data/     │   (no I/O, no rendering, no network)
  └─────────────────┘
        │
        ▼
  ┌─────────────────┐   loads a dump and hands out the model
  │    src/api/     │   (Dump, Game, Profile, SaveGame, …)
  └─────────────────┘
        │
        ▼
  ┌─────────────────┐   draws the state on a <canvas>
  │  src/canvas/    │   (one folder per engine: vanilla, …)
  └─────────────────┘
        │
        ▼
  ┌─────────────────┐   owns the DOM, the input and the UI screens
  │   src/web/      │   (browser tab, Tauri window)
  └─────────────────┘
        │
        ▼
  index.html + vite + src-tauri/    the sixth layer: the shell that ships it
```

## The six layers

| #   | Folder                                       | Question it answers                                        | Reads                        | Writes                          |
| --- | :------------------------------------------- | :--------------------------------------------------------- | :--------------------------- | :------------------------------ |
| 1   | `src/builders/`                              | What does the game ship, and what does it mean?            | `data.dat` + the game folder | `dump/`, `r-dump.dat`           |
| 2   | `src/data/`                                  | What does this document mean, as an object with behaviour? | `dump/data/` JSON            | nothing (a view over the tree)  |
| 3   | `src/api/`                                   | How do I load a game and play it?                          | `dump/` or `r-dump.dat`      | nothing (the caller owns state) |
| 4   | `src/canvas/`                                | How is the state drawn?                                    | the `src/api/` model         | pixels on a canvas              |
| 5   | `src/web/`                                   | How does it run in a browser or a desktop window?          | `#api/`, `#canvas/`          | the DOM, the input, the screens |
| 6   | `index.html`, `vite.config.ts`, `src-tauri/` | How is it built and shipped?                               | everything above             | `dist/`, the desktop bundle     |

### 1. `src/builders/` — the original files

The **only** layer that knows a binary format. It finds the installation,
unpacks `data.dat`, verifies every extracted file against the digest
allow-list, decodes each document and writes the JSON tree under `dump/`
(and `r-dump.dat` in production). It also writes `dump/hash.json`, which is
what the tests and the runtime use to know that a dump is complete.

This layer is also the **reference for [`src/types/`](types/AGENTS.md)**: every
document a builder writes has an interface there, and the build fails when the
two disagree.

- Entry point: [`src/builders/index.js`](builders/index.js).
- Guide: [`src/builders/AGENTS.md`](builders/AGENTS.md).
- May import: `node:*`, `#utils/`, `#drm/` and its own modules.
- Must **not** import `src/data/` or `src/api/`.

### 2. `src/data/` — the game model

The same object graph as `dump/data/`, with behaviour: a `LevelPack` has
rounds, a round has bricks, a brick has a plug-in tree, a power-up has a kind.
Every class is a **view** over the parsed tree — mutating a brick mutates the
level, and `toJSON()` hands the tree back unchanged.

There is **no I/O** here: the caller parses the file, this layer answers
questions about it. That is what lets the same code run in the builder, in the
CLI, in a test and in a browser.

- Guide: [`src/data/AGENTS.md`](data/AGENTS.md).
- May import: `src/builders/utils/` (the codecs) and `node:*`.
- Must **not** import `src/api/` or the network.

### 3. `src/api/` — the game, in memory

The loader. Point it at a `dump/` folder or an `r-dump.dat` archive and it
gives back a `Game` that hands out the `src/data/` model: level packs,
profiles, ships, the catalog, a headless `Simulation`, and so on. It is the
only layer that knows about files, archives and the save file.

- Entry point: [`src/api/index.js`](api/index.js).
- Guide: [`src/api/AGENTS.md`](api/AGENTS.md).
- May import: `src/data/`, pure `#builders/utils/` codecs and `node:*`.
- Must **not** be imported by `src/data/` or `src/builders/`.

### 4. `src/canvas/` — the renderer

The state is not the picture. This folder is reserved for the canvas renderer:
when it lands, each subfolder is a complete engine behind the same contract
(see [`vanilla/`](canvas/vanilla/AGENTS.md), plain
`CanvasRenderingContext2D`) and the shell picks one without changing the game.
Today it contains only the guides; the current UI in `src/web/` is DOM/CSS.

- Guide: [`src/canvas/AGENTS.md`](canvas/AGENTS.md).
- May import: `src/data/`, `src/utils/`.
- Must **not** import `src/api/`, `src/builders/` or `src/web/`, and never
  touches `document`, `fetch` or the file system.

### 5. `src/web/` — the browser shell

The only layer that knows a browser exists: it boots, owns the `<canvas>`, the
input and the DOM/CSS screens (loading, main menu, ship/ball pickers, first-run
prompt and Options), and loads a `Game` from `src/api/`. The same code runs in
a tab and in a Tauri window.

- Entry point: [`src/web/main.ts`](web/main.ts).
- Guide: [`src/web/AGENTS.md`](web/AGENTS.md).
- May import: `src/api/`, `src/canvas/`, `src/data/`, `src/utils/`.
- Must **not** be imported by anything: it is the top of the graph.

### 6. `index.html`, Vite and Tauri — the shell

Not a folder of `src/`, on purpose: nothing here is application code. Vite
serves the tab and bundles the app (`vite.config.ts`), Tauri wraps the same
bundle in a desktop window (`src-tauri/`), and `index.html` is the document
both of them load. A new platform is a new wrapper around layer 5 — never a
`if (isTauri)` inside the layers below.

## Supporting folders

| Path         | Responsibility                                                                      |
| :----------- | :---------------------------------------------------------------------------------- |
| `src/drm/`   | Licence gate: refuses to dump a copy a known shop never had activated.              |
| `src/types/` | Ambient `.d.ts` interfaces for everything the builders write. Global, not imported. |
| `src/utils/` | Small shared helpers, including the console (`logger.js`).                          |

## Golden rules

- **Original values below, adaptation in the client.** `src/data/`,
  `src/types/` and `src/api/` always keep the original numbers, strings, paths
  and identifiers from the dump. Anything that adapts those values to the
  modern environment (CSS, percentages, canvas coordinates, labels, formatting)
  lives in `src/web/` or `src/canvas/`. This is mandatory: never push client
  adaptation down into the data model or the API.
- **Dependencies point down, never up.** `builders → data → api → canvas → web`
  is the only allowed direction, and the shell wraps the whole thing. A new
  import that goes the other way is a design bug, not a shortcut.
- **Import through the aliases.** `#api/`, `#builders/`, `#canvas/`, `#data/`,
  `#types/`, `#utils/` and `#web/` are the folders of this directory
  (`package.json#imports`), so a file says `'#data/Ship.js'` and never
  `'../data/Ship.js'`. The specifier always ends in `.js`, even from the `.ts`
  files of `src/web/`: `#web/main.js` is `src/web/main.ts`.
- **TypeScript only in `src/web/`.** Every other layer is `.js` with JSDoc
  types; the new layer is the one exception because it is the only one that
  talks to the DOM and to Tauri.
- **One source of truth per layer.** The builder is the only place that parses
  a binary; `src/data/` is the only place that knows what a document _means_;
  `src/api/` is the only place that touches the disk or the save file;
  `src/web/` is the only place that touches the DOM, and `src/canvas/` is
  reserved to be the only place that draws when the canvas renderer lands.
- **Keep `src/types/` in step with the builders.** The build type-checks its
  own output; a document without an interface fails the suite.
- **No vague types.** Never add `any` or `Record<string, any>` to game data:
  use the ambient interface from [`src/types/`](types/AGENTS.md), an open
  `ReflexiveObject` / `ReflexiveValue`, or a union/generic/template literal
  type when a value has more than one valid shape. If you change a document
  shape, update `src/types/` in the same change.
- **`src/types/` is only for original game files.** API options, UI state,
  cache entries and helper types belong in the file that owns them, with JSDoc
  (`@typedef`, `@template`, unions) and no `any`.
- **Every layer is tested against the real dump.** `test/dump.mjs` (with
  `test/lib/classes.mjs`) runs the model over `dump/`; `test/api.mjs` (with
  `test/lib/api.mjs`) runs the API over the same dump and requires every
  export of `src/data/` to be consumed, reached through a return value, or
  documented as out of scope.
- **Editing a layer means editing its tests in the same change.** See the
  golden rule in the root [`AGENTS.md`](../AGENTS.md). While iterating, run
  `npm test -- --no-pass` to print only the failures and the skips; the full
  report is thousands of lines, and the flag is the fastest way to see what a
  change actually broke.
