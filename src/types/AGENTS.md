# `src/types/` — ambient type declarations

Global `.d.ts` files that describe the shapes produced by the builders. They are
**not** imported: `tsconfig.json` includes `src`, so every `interface` here is
global and picked up by `tsc --noEmit` and by editors.

## Files

| File                   | Describes                                                                 |
| :--------------------- | :------------------------------------------------------------------------ |
| `reflexive.d.ts`       | `ReflexiveObject`, `ReflexiveValue`, `ReflexiveDocument`, `ReflexiveBinaryBlock` — the base tree. |
| `level.d.ts`           | `LevelPack`, `LevelPackSummary`, `Quest`, `QuestAndLevelsResult`.         |
| `sprite.d.ts`          | `SpriteEntry` (frame/sequence).                                           |
| `background.d.ts`      | `Background`.                                                             |
| `brick-style.d.ts`     | `BrickStyle`.                                                             |
| `powerup.d.ts`         | `PowerUp`.                                                                |
| `ship.d.ts`            | `Ship`.                                                                   |
| `misc.d.ts`            | `MiscManifest`, `CreditLine`.                                             |
| `scc.d.ts`             | `SccManifestEntry`, `SccEntry` (the `vssver2.scc` index).                 |
| `asset.d.ts`           | `AssetUrl`, `AudioManifest`, `MovieManifest`, `FontManifest`.             |

### Document formats

Each of these describes the `data` of one `documents.js` builder. They all
extend `ReflexiveObject`, so unknown keys still type-check.

| File                     | Interface          | Source                          |
| :----------------------- | :----------------- | :------------------------------ |
| `achievement.d.ts`       | `Achievement`      | `.Achievement.txt`              |
| `audio-group.d.ts`       | `AudioGroup`       | `.Audio.txt`                    |
| `game-type.d.ts`         | `GameType`         | `.GameType.txt`                 |
| `mascot.d.ts`            | `MascotAnimation`  | `.Animation.txt`                |
| `module.d.ts`            | `ModuleInfo`       | `.modinfo` / `.modDB`           |
| `overlay.d.ts`           | `FrameOverlay`     | `.foo`                          |
| `particle.d.ts`          | `ParticleGenerator`| `.PGen`                         |
| `particle-system.d.ts`   | `ParticleSystem`   | `.ParticleSystem.txt`           |
| `ship-control.d.ts`      | `ShipControl`      | `.ShipControlMethod.txt`        |
| `texture.d.ts`           | `Texture`          | `CStandAloneFrame` `.txt`       |
| `tutorial.d.ts`          | `Tutorial`         | `.Tutorial.txt`                 |
| `window-skin.d.ts`       | `WindowSkin`       | `.JWindowSkin`                  |
| `documents.d.ts`         | `DocumentTypeMap`  | Maps every `data/` folder above to its interface. |

## Conventions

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

## Checking

```sh
npx tsc --noEmit -p tsconfig.json
```

There is no emit step for the source; the types exist only for the editor and
CI. `tsconfig.json` only includes `src`, so `test/` is **not** type-checked —
only `src/` must be clean. Errors coming from `node_modules/tiny-essentials` are
pre-existing and can be ignored.
