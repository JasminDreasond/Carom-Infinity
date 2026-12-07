# `src/types/` — ambient type declarations

Global `.d.ts` files that describe the shapes produced by the builders. They are
**not** imported: `tsconfig.json` includes `src`, so every `interface` here is
global and picked up by `tsc --noEmit` and by editors.

## Files

| File               | Describes                                                                 |
| :----------------- | :------------------------------------------------------------------------ |
| `reflexive.d.ts`   | `ReflexiveObject`, `ReflexiveValue`, `ReflexiveDocument` — the base tree. |
| `level.d.ts`       | `LevelPack`, `LevelPackSummary`, `Quest`, `QuestAndLevelsResult`.         |
| `sprite.d.ts`      | `SpriteEntry` (frame/sequence).                                           |
| `background.d.ts`  | `Background`.                                                             |
| `brick-style.d.ts` | `BrickStyle`.                                                             |
| `powerup.d.ts`     | `PowerUp`.                                                                |
| `ship.d.ts`        | `Ship`.                                                                   |
| `misc.d.ts`        | `MiscManifest`.                                                           |

## Conventions

- **Ambient, not modules.** Do not add `export {}`; these are global types.
- **Raw trees win.** Most builders return `ReflexiveObject` unchanged, so the
  per-format types are usually `type X = ReflexiveObject`. Only add explicit
  fields when the builder actually reshapes the data.
- **Reference the base.** Start a file with
  `/// <reference path="./reflexive.d.ts" />` when you use `ReflexiveObject`.
- **Keep in sync with the builder.** If `src/builders/json/<x>.js` changes the
  shape it returns, update the matching `*.d.ts` in the same commit.

## Checking

```sh
npx tsc --noEmit -p tsconfig.json
```

There is no emit step for the source; the types exist only for the editor and
CI. `tsconfig.json` only includes `src`, so `test/` is **not** type-checked —
only `src/` must be clean. Errors coming from `node_modules/tiny-essentials` are
pre-existing and can be ignored.
