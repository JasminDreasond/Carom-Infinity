# `src/drm/` — the licence gate

Ricochet Infinity is not sold by its own studio anymore: the official Reflexive
channels are gone, and this project treats the game as abandonware — a
description, not a legal status (see the [legal notice](README.md#legal-notice)).
It exists so
the game stays playable, not so it becomes a mirror of whatever a store is still
handing out. Some of the shops that sold it keep a try-before-you-buy build
behind the same download, and a trial is not a copy of the game — it is the
first hour of it. A dump made from one is a dump of a demo.

This folder recognises those shops and refuses to build from a copy that was
never activated. **Every other distribution builds without a question.** The
retail CD, a folder a player assembled themselves — nothing here detects them,
so nothing here restricts them.

> **Before changing anything here, read [`README.md`](README.md).** This folder
> only takes glitch fixes; new stores are added by the project owner.

```text
                 ┌──────────────────────────────────────────┐
  the machine ───▶│  install()  — what is installed here?     │──▶ nothing ──▶ build
  (registry)      └───────────────────┬──────────────────────┘
                                      │ one or more shops
                                      ▼
                  ┌──────────────────────────────────────────┐
                  │  is any of them paid for?                 │──▶ no ──────▶ stop
                  └───────────────────┬──────────────────────┘
                                      │ yes
                                      ▼
                  ┌──────────────────────────────────────────┐
                  │  detect()  — which one owns the folder?   │──▶ build
                  └──────────────────────────────────────────┘
```

The files are never the verdict: they say _which_ game this is, and the
registry says whether it was paid for. A text file in the game folder is a text
file the player can edit; the registry is not.

The order is the whole design, and it is the opposite of the obvious one.
Asking the folder first means a player who deletes `bfgstate.xml` — or copies
the game somewhere else — is a stranger, and a stranger builds. Asking the
machine first means the only way to be a stranger is to not have the shop
installed at all.

For the same reason the check **fails closed**: a shop installed on this
machine with nothing bought is refused even when the folder looks like it
belongs to nobody. Hiding a file changes what the build says, never what it
does.

And a shop that _was_ installed still counts. An uninstall leaves the per-user
key behind and the machine-wide one keeps its persistence data, so "install the
shop, install the trial, uninstall the shop" is not a way back to a machine
that never saw it. The only way to be a stranger is to have never installed it.

The gate runs in `runBuild()` **before** anything is read, so a copy that is not
allowed to build never reaches `extracted/` or `dump/`.

## The rules

- **Nothing is executed.** No file in the game folder is run, imported or
  inspected as code. The whole layer is `readdir`, `stat` and `readFile` — and
  on Linux it reads the Wine registry as a file instead of asking for one.
- **Nothing is stored.** A key is read, compared and dropped: it is not logged,
  hashed, cached or sent anywhere. A report names the _place_ a key was found
  (`HKCU\…\License`), never the key.
- **A doubt is not a pass.** Only positive evidence of a purchase activates a
  copy. An unreadable receipt, a missing key, a `reg` that times out — all of
  them leave the copy unactivated, and the error says what was looked for.
- **The gate never writes.** There is no code path here that creates, modifies
  or deletes a file, and none that opens a registry key for writing.
- **The browser is folder-only.** When `inspectLicense()` runs with
  `folderOnly: true` (the browser build), it never calls `service.install()`
  or touches the machine: only `service.detect()` over the selected game folder
  is allowed to draw conclusions. Big Fish Games uses the
  `detectBrowserInstallation()` validator there: a valid `bfgstate.xml` plus
  real game data and independent markers, never a single copied file or folder
  name.
- **Windows and Linux only.** Those are the platforms the project ships for, and
  the only ones `PLATFORMS` inspects: `reg query` on Windows, a Wine prefix
  everywhere else. Anywhere else the build is not gated at all.

## Adding a shop

A shop is a folder with an `index.js` that exports the `Service` shape from
[`index.js`](index.js):

```js
export const myShop = {
  id: 'my-shop', // the folder name
  name: 'My Shop', // how the report calls it
  store: 'https://…', // where the player can buy it

  /**
   * What the machine has, read from outside the game folder.
   *
   * @returns {{ installed: boolean; activated: boolean; evidence: string[] }}
   */
  install(installation) {
    return { installed: false, activated: false, evidence: [] };
  },

  /** @returns {string[]} What makes this folder recognisable. */
  detect(installation) {
    return installation.find(/^myshop\.dat$/i);
  },
};
```

`install()` is the one that decides, and it must read from outside the game
folder — the registry, an activation service, a file in the user's home. It
answers two questions: is this shop on this machine at all, and is anything it
installed paid for. `detect()` only names the shop in the report.

### The limits of a store folder

A folder may do exactly one thing — say whether a copy was paid for — and the
[four limits](../../src/drm/README.md#the-four-limits) are part of the review:

1. **A licence check, and nothing else.** No telemetry, no update check, no
   news, no advert, no "install our client" nudge.
2. **Only after the shop is known to be installed.** `install()` reads the
   machine first; a folder that reaches the network before knowing the shop is
   there has already broken this.
3. **Only the licence that shop issued**, for the shop's own product.
4. **Only the shop's own official API** — one host, for that one question.

A folder that needs one of them relaxed does not get it. See
[what a store may put in its folder](README.md#what-a-store-may-put-in-its-folder)
for the policy these come from.

Then:

1. Add it to `SERVICES` in [`index.js`](index.js).
2. Add a case to [`test/drm.mjs`](../../test/drm.mjs). The test builds its own
   shop, so it never names a real one: what it proves is the rule, not the
   store that happens to be in it.

The `Installation` helper ([`installation.js`](installation.js)) caches the
folder listing and is case-insensitive, because the same game folder is
`Program Files` on one machine and `program files` on the next.

## Services

| Folder                               | Detected by                             | Activated by                                                          |
| :----------------------------------- | :-------------------------------------- | :-------------------------------------------------------------------- |
| [`big-fish-games/`](big-fish-games/) | `bfgstate.xml` and the `.bfg` launchers | the per-game key the Game Manager writes in the registry, and only it |

The shop counts as installed when **either** the client key or one of the game
keys is there: removing the game from the manager uninstalls nothing, and a
machine that once had the shop is still a machine the shop was installed on.

That includes the keys an uninstall forgets. The per-user key is never removed,
the machine-wide one keeps its persistence data, and a 32-bit manager on a
64-bit Windows writes under `WOW6432Node` — all three are checked, so
uninstalling the shop does not turn a machine that had it into a machine that
never did. The only way to be a stranger is to have never installed it.

The state file next to the executable is a text file in a folder the player
owns, so it is read for **the product id and nothing else**: it says which game
this is, the registry says whether it was paid for. A copy whose state file was
edited to say "purchased" is a copy the registry has never heard of.

## Wine: building a Windows copy from Linux

The Windows copy is usually installed inside a Wine prefix (Lutris, Bottles,
`WINEPREFIX`) and dumped from Linux, where there is no `reg.exe` to ask. There
does not need to be one: a prefix is a folder and its registry is two text
files, so [`wine.js`](wine.js) reads `user.reg` (`HKCU`) and `system.reg`
(`HKLM`) directly.

```text
~/Games/big-fish-games-app/
  drive_c/Program Files/Ricochet - Infinity/   ← the game
  user.reg                                     ← HKEY_CURRENT_USER
  system.reg                                   ← HKEY_LOCAL_MACHINE
```

The prefix is the folder above `drive_c`, which means the game folder alone is
enough to find it; `WINEPREFIX` is the fallback, for a copy that was moved out
of its prefix. Nothing is executed: the file is opened read-only, and a prefix
that cannot be read is a prefix with no keys in it.

## Testing

```sh
node test/drm.mjs      # the whole gate, in a throw-away folder
```

The test registers a shop of its own and drives the gate through it — unknown
copy, trial, purchase, first match wins — so it runs everywhere and no fixture
of a real store ships with the project.

## What the build prints

The gate runs before the banner, so `inspectLicense()` returns a `steps` array
(one entry per thing it asked, in order) and `runBuild()` prints it through
`reportLicense()` — but only when a shop was actually recognised:

```text
Licence
  • platform linux
  ✔ Big Fish Games: installed
  ✔ Big Fish Games: activated
  ✔ build allowed
```

A copy no shop claims prints a single line instead, and none of the steps:

```text
ℹ No licence check found.
```

The steps of a check that found nothing are a list of the shops this gate knows
for free, and the common case is the one that has nothing to say.

That is the whole budget. A step names the shop and what it concluded — never a
key, a path or a file. The check is not a hint anyone gets for free, and a log
line that names the file it looked for is a map of the check.

`assertLicensed()` follows the same rule: the error says the copy is not
activated and what to do about it, and nothing about why it knows.
