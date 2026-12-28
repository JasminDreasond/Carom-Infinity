# `src/types/` — ambient type declarations

Global `.d.ts` files that describe the shapes produced by the builders. They are
**not** imported: `tsconfig.json` includes `src`, so every `interface` here is
global and picked up by `tsc --noEmit` and by editors.

## Scope: original game files only

This folder is the schema of the **original game files** — the documents the
builders decode from the installation (`.RicochetI`, `.Sequence`, `Stats.dat`,
`.PowerUp`, `.foo`, `.PGen`, ...). It is not a general-purpose `types/` folder.

- If a type describes a file the game ships, it belongs here (and in
  `DUMP_TYPES` / `EXPECTED_TYPES` when a builder produces it).
- If a type describes **our** code — API options/results, UI state, cache
  entries, internal helper structures — write it in the file that owns it using
  JSDoc (`@typedef`, `@template`, unions, `import()` types). Follow the same
  rules: no `any`, no `Record<string, any>` for game data, and narrow
  `unknown` at the boundaries.
- Never add a project type here just to share it between layers. Import it from
  the module that owns it (or use `import('#api/...').Type` in JSDoc) so the
  source of truth stays next to the behaviour.

## Rules for agents

- **Check this folder before inventing a type.** If a document already has an
  interface here, use it — in JSDoc (`@param`, `@returns`, `@type`) and in the
  code.
- **No `any` / `Record<string, any>` for game data.** Use the interface in this
  folder, `ReflexiveObject` / `ReflexiveValue` for open Reflexive trees,
  `unknown` for untrusted input, and unions, generics (`@template`) or template
  literal types when a value has more than one valid shape.
- **Project types stay with their code.** If you are about to add something to
  this folder, ask first whether the game file format changed. If the answer is
  no, the type belongs in `src/api/`, `src/data/`, `src/web/` or wherever it is
  consumed.
- **Class names can shadow ambient interfaces.** `Achievement`, `Background`,
  `BrickLayout`, `BrickStyle`, `FrameSelector`, `GameType`, `MusicPicker`,
  `ParticleDefinition`, `ParticleGenerator`, `ParticleSystem`, `PowerUp`,
  `Ship`, `ShipControl` and `Tutorial` are declared both here and as classes in
  `src/data/`. Inside those modules either use `ReflexiveObject` or add/use a
  type alias (for example `BrickLayoutDocument`) instead of falling back to
  `any`.
- **Keep the runtime mirror in sync.** When you add or rename a document, class
  or field, update the matching `*.d.ts` here, `DUMP_TYPES` / `EXPECTED_TYPES`
  in [`src/builders/utils/typecheck.js`](../builders/utils/typecheck.js), the
  runtime schema in [`src/builders/utils/schema.js`](../builders/utils/schema.js)
  when the vocabulary changed, and the tables in this file.
- **Validate before finishing:** `npx tsc --noEmit -p tsconfig.json` and
  `npm test -- --no-pass`.

## Files

| File                    | Describes                                                                                                          |
| :---------------------- | :----------------------------------------------------------------------------------------------------------------- |
| `reflexive.d.ts`        | `ReflexiveObject`, `ReflexiveValue`, `ReflexiveList`, `ReflexiveDocument`, `ReflexiveBinaryBlock` — the base tree. |
| `level.d.ts`            | `LevelPackFile`, `LevelDocument`, `LevelPackSummary`, `Quest`, `QuestPlanet`, `QuestAndLevelsResult`.              |
| `level-brick.d.ts`      | `BrickLayout` (a round), `LevelBrick` (one brick), `DynamicProperties`, `LotteryList`.                             |
| `level-plugin.d.ts`     | `BrickPlugIn` — the behaviour tree every brick carries in `PlugIns`.                                               |
| `level-script.d.ts`     | `ScriptExpression`, `ScriptPosition`, `ScriptAction` and the strategy unions.                                      |
| `level-decoration.d.ts` | `DecorationSet`, `Decoration`, `DecorationShape`, `DecorationGroup`, `Decal`.                                      |
| `sprite.d.ts`           | `SpriteEntry` (frame/sequence).                                                                                    |
| `background.d.ts`       | `Background`.                                                                                                      |
| `brick-style.d.ts`      | `BrickStyle`.                                                                                                      |
| `powerup.d.ts`          | `PowerUp`.                                                                                                         |
| `ship.d.ts`             | `Ship`.                                                                                                            |
| `misc.d.ts`             | `CreditLine` (a line of `Credits.txt`).                                                                            |
| `scc.d.ts`              | `SccManifestEntry`, `SccEntry` (the `vssver2.scc` index).                                                          |
| `asset.d.ts`            | `AssetUrl` (the URL type shared by the asset builders).                                                            |
| `catalog.d.ts`          | `CatalogHeader`, `CatalogHeaderKey`, `CatalogEntry`, `CatalogColumn` (the catalog wire format).                    |
| `texture.d.ts`          | `Texture` (a `CStandAloneFrame` document).                                                                         |
| `overlay.d.ts`          | `FrameOverlay` (`.foo`).                                                                                           |
| `particle.d.ts`         | `ParticleGenerator` (`.PGen`).                                                                                     |
| `particle-system.d.ts`  | `ParticleSystem` (`.ParticleSystem.txt`).                                                                          |
| `window-skin.d.ts`      | `WindowSkin` (`.JWindowSkin`).                                                                                     |
| `audio-group.d.ts`      | `AudioGroup` (`.Audio.txt`).                                                                                       |
| `game-type.d.ts`        | `GameType` (`.GameType.txt`).                                                                                      |
| `tutorial.d.ts`         | `Tutorial` (`.Tutorial.txt`).                                                                                      |
| `ship-control.d.ts`     | `ShipControl` (`.ShipControlMethod.txt`).                                                                          |
| `mascot.d.ts`           | `MascotAnimation` (`.Animation.txt`).                                                                              |
| `module.d.ts`           | `ModuleInfo` (`.modinfo` / `.modDB`).                                                                              |
| `achievement.d.ts`      | `Achievement` (`.Achievement.txt`).                                                                                |
| `stats.d.ts`            | `Stats` (`Stats.dat`).                                                                                             |
| `levelsets.d.ts`        | `Levelsets` (`Levelsets.dat`).                                                                                     |

### Document formats

Each of these describes the `data` of one `documents.js` builder. The builder
wraps it in `ReflexiveDocument<T>` (`ReflexiveDocument<ParticleSystem>`, ...),
which is what `src/builders/utils/typecheck.js` checks. They all extend
`ReflexiveObject`, so unknown keys still type-check.

| File                   | Interface           | Source                                            |
| :--------------------- | :------------------ | :------------------------------------------------ |
| `achievement.d.ts`     | `Achievement`       | `.Achievement.txt`                                |
| `audio-group.d.ts`     | `AudioGroup`        | `.Audio.txt`                                      |
| `game-type.d.ts`       | `GameType`          | `.GameType.txt`                                   |
| `mascot.d.ts`          | `MascotAnimation`   | `.Animation.txt`                                  |
| `module.d.ts`          | `ModuleInfo`        | `.modinfo` / `.modDB`                             |
| `overlay.d.ts`         | `FrameOverlay`      | `.foo`                                            |
| `particle.d.ts`        | `ParticleGenerator` | `.PGen`                                           |
| `particle-system.d.ts` | `ParticleSystem`    | `.ParticleSystem.txt`                             |
| `ship-control.d.ts`    | `ShipControl`       | `.ShipControlMethod.txt`                          |
| `texture.d.ts`         | `Texture`           | `CStandAloneFrame` `.txt`                         |
| `tutorial.d.ts`        | `Tutorial`          | `.Tutorial.txt`                                   |
| `window-skin.d.ts`     | `WindowSkin`        | `.JWindowSkin`                                    |
| `documents.d.ts`       | `DocumentTypeMap`   | Maps every `data/` folder above to its interface. |

## The level format

`data/levels/` is the one folder whose documents are **not** `ReflexiveObject`:
a level is the most structured thing the game ships, so the `level-*.d.ts`
files spell it out. Four ideas are enough to read them.

### 1. `__class__` is a discriminator

Every object in a level names its C++ class in `__class__`. The engine is a
plugin system, so a union keyed on it is the honest model:

```ts
type LevelBrick = BrickNormal | BrickCoin | BrickExploder | ...;
```

The unions are deliberately **open** — a level written by a newer editor build
must still type-check — so a variant only lists the fields it adds on top of
`BrickBase`.

### 2. A list is not an array

`ReflexiveList<T, K>` (in `reflexive.d.ts`) models the serializer:

```text
Bricks
{
    __class__=Array
    Item Count=2      # only when there are two or more items
    Brick { ... }     # one object per item, under the singular key
    Brick { ... }
}
```

A one-item list is inlined as a bare object and has **no** `Item Count`, which
is why every list is typed `T | T[]` and why `Item Count` is optional.

### 3. The board is 800x600

`Brick Position`, `Position`, `Tint` and friends are tuples
(`[number, number]`, `[number, number, number]`), not `number[]`: a position is
always a point, never a list of arbitrary length.

### 4. Fields are optional unless the game always writes them

The serializer skips anything left at its default, so a missing key means
"default", not "absent". Only the handful of fields the editor always writes
are required.

## Conventions

- **Describe the original values.** Types here mirror what the game ships
  (numbers, strings, paths, identifiers). Do not widen them into client-facing
  shapes: adaptation to the modern environment belongs to `src/web/` and
  `src/canvas/`.
- **Ambient, not modules.** Do not add `export {}`; these are global types.
- **Raw trees win.** Most builders return `ReflexiveObject` unchanged, so the
  per-format types are usually `type X = ReflexiveObject`. Only add explicit
  fields when the builder actually reshapes the data.
- **Reference the base.** Start a file with
  `/// <reference path="./reflexive.d.ts" />` when you use `ReflexiveObject`.
- **Keep in sync with the builder.** If `src/builders/json/<x>.js` changes the
  shape it returns, update the matching `*.d.ts` in the same commit.
- **One type per JSON shape.** A builder that writes a URL string, an array or a
  wrapper object gets a named type here, so the shape is documented in one place
  instead of being repeated in the JSDoc of the builder.
- **Never write `**/` inside a doc comment.** It closes the block; write
  `Resources/Environments` instead of a glob.

## How the types are enforced

Three different checks use these files, and they are not the same thing:

1. **`npx tsc --noEmit -p tsconfig.json`** — checks the JSDoc in `src/`.
   `tsconfig.json` only includes `src`, so `test/` is not covered. Errors coming
   from `node_modules/tiny-essentials` are pre-existing and can be ignored.
2. **`npm run build` / `mods check`** — checks the _data_. Every document the
   builders write is imported by a generated `.ts` module and assigned to the
   interface `DUMP_TYPES` maps its folder to
   ([`src/builders/utils/typecheck.js`](../builders/utils/typecheck.js)). A
   folder that is not in `DUMP_TYPES` is silently skipped, so add the mapping
   when you add a builder.
3. **`src/builders/utils/schema.js`** — checks the data at **runtime**, on every
   decode and every encode. See below.

When you add or rename an interface, also update `EXPECTED_TYPES` in
`src/builders/utils/typecheck.js`: it is the list the coverage report uses to
warn about an interface no builder produced.

## The runtime schema

`tsc` has one blind spot here: `resolveJsonModule` widens every JSON string
literal to `string`, so `__class__?: 'CBrickNormal' | 'CBrickCoin'` collapses to
`string` and stops discriminating. A typo in a class name, an `Item Count` that
disagrees with its list and a three-element `Tint` all type-check.

[`schema.js`](../builders/utils/schema.js) closes that gap. It is the runtime
mirror of this folder and the only place that knows the vocabulary of the
format:

```js
import { assertDocument } from './schema.js';

assertDocument('levelPack', tree, { label: 'Choices.RicochetI' });
```

It enforces what the types cannot:

| Rule                           | Example that fails                     |
| :----------------------------- | :------------------------------------- |
| the class vocabulary           | `__class__: 'CBrickNaoExiste'`         |
| `Item Count` matches its list  | `{ "Item Count": 5, Brick: [a, b] }`   |
| fixed-arity numbers are tuples | `"Tint": [1, 2]`                       |
| every brick has a position     | `{ "__class__": "CBrickNormal" }`      |
| a pack declares rounds         | `{ "__class__": "CRoundSetUserMade" }` |

Unknown **keys** are allowed (the game ignores them and a newer editor build may
add more); an unknown **class** is not.

### Nothing bypasses it

[`document.js`](../builders/utils/document.js) is the only module allowed to call
`parseReflexiveObjectText` / `stringifyReflexiveObjectText`. Everything else goes
through `decodeDocument(kind, text)` / `encodeDocument(kind, tree)`, which
validate in both directions, so an invalid document can neither reach a builder
nor be written back. `test/schema.mjs` fails when a new file reaches for the
parser directly:

```js
// test/schema.mjs
const allowed = new Set(['builders/utils/document.js', 'builders/utils/reflexive.js']);
```

The kinds are declared in `DOCUMENT_KINDS` (`levelPack`, `levelRound`,
`brickStyle`, `quest`, `tutorial`, `stats`, `levelsets`, `scc`, `reflexive`).
`reflexive` is the escape hatch for the catch-all
builders: their interface is `ReflexiveObject`, so "an object" is all that is
promised — but it still goes through the same gateway, which is what makes the
rule enforceable.
