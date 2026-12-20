# `src/` — the three layers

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
  │    src/api/     │   (Dump, Game, Profile, Simulation, …)
  └─────────────────┘
        │
        ▼
     the game
```

## The three layers

| #   | Folder          | Question it answers                                        | Reads                        | Writes                          |
| --- | :-------------- | :--------------------------------------------------------- | :--------------------------- | :------------------------------ |
| 1   | `src/builders/` | What does the game ship, and what does it mean?            | `data.dat` + the game folder | `dump/`, `r-dump.dat`           |
| 2   | `src/data/`     | What does this document mean, as an object with behaviour? | `dump/data/` JSON            | nothing (a view over the tree)  |
| 3   | `src/api/`      | How do I load a game and play it?                          | `dump/` or `r-dump.dat`      | nothing (the caller owns state) |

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
- May import: `node:*`, its own `utils/`.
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
- May import: `src/data/` and `node:*`.
- Must **not** be imported by `src/data/` or `src/builders/`.

## Supporting folders

| Path         | Responsibility                                                                      |
| :----------- | :---------------------------------------------------------------------------------- |
| `src/types/` | Ambient `.d.ts` interfaces for everything the builders write. Global, not imported. |
| `src/utils/` | Small shared helpers, including the console (`logger.js`).                          |

## Golden rules

- **Dependencies point down, never up.** `builders → data → api` is the only
  allowed direction. A new import that goes the other way is a design bug, not
  a shortcut.
- **Import through the aliases.** `#api/`, `#builders/`, `#data/`, `#types/`
  and `#utils/` are the folders of this directory (`package.json#imports`), so
  a file says `'#data/Ship.js'` and never `'../data/Ship.js'`.
- **One source of truth per layer.** The builder is the only place that parses
  a binary; `src/data/` is the only place that knows what a document _means_;
  `src/api/` is the only place that touches the disk or the save file.
- **Keep `src/types/` in step with the builders.** The build type-checks its
  own output; a document without an interface fails the suite.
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
