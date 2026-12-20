# `src/drm/` — contribution policy

This folder decides whether the copy of the game the build is reading was paid
for.

**Read this file before opening a pull request that touches anything here.**

- [Why this folder exists](#why-this-folder-exists)
- [What this folder is](#what-this-folder-is)
- [Who can change what](#who-can-change-what)
- [Claiming a store folder](#claiming-a-store-folder)
- [What a store may put in its folder](#what-a-store-may-put-in-its-folder)
- [Changing the DRM API](#changing-the-drm-api)
- [Technical guide](#technical-guide)

## Why this folder exists

Ricochet Infinity is not sold anymore. This project treats it as abandonware,
and it exists so the game stays playable — **not** so it turns into a mirror of
whatever a store is still handing out.

Some of the shops that sold the game keep a try-before-you-buy build behind the
same download. A trial is not a copy of the game: it is the first hour of it. A
dump made from one is a dump of a demo, with the levels cut short, and "the
trial is free" is not a good reason for the project to become a download source
for it.

That is the whole point of the gate: it is a lock on the door of the project,
not a judgement about the player.

## What this folder is

A list of shops, one folder each, and a gate the build runs before it reads a
single file:

| Path                  | What it is                                                      |
| :-------------------- | :-------------------------------------------------------------- |
| `index.js`            | The gate: `inspectLicense()`, `assertLicensed()`, `SERVICES`.   |
| `installation.js`     | Read-only view of a game folder.                                |
| `windows-registry.js` | `reg query` on Windows, the `.reg` files of a prefix elsewhere. |
| `wine.js`             | The registry of a Wine prefix, read as a file.                  |
| `<service-name>/`     | One shop: how to recognise it and how to read its receipt.      |

## Who can change what

- **A pull request against this folder is accepted for glitch fixes only.** A
  crash, a wrong path, a receipt that is read the wrong way — that is a glitch
  fix.
- **Only the project owner (or shop owner) adds a new store.** A new folder under `src/drm/` is
  not a contribution this project accepts from the community, however complete
  the pull request is.
- **The company that owns a store is the exception**, and only for its own
  folder — see below.

## Claiming a store folder

If a company sends an official pull request to add the DRM of its own store, or
to edit the DRM that belongs to it, that company has every right to restrict
other users from changing that subfolder.

When a company takes control of the folder that belongs to it, the commit must
include a `README.md` **inside that subfolder** stating the claim: who is
maintaining it, and how to reach them. From that commit on, the folder is
theirs.

## What a store may put in its folder

A store folder is **restricted to open-source scripts**, and those scripts may
only talk to the DRM API of this project — the object exported by the folder
(`id`, `name`, `store`, `detect()`, `check()`) and the helpers it is given
(`Installation`, `readRegistryValue`).

It may not reach into anything else: no changes to the build, the CLI, the
tests, the dependencies, the licence gate in `index.js`, or the rest of the
project. A store folder that needs something the API does not offer is a
conversation about the API, not a patch around it.

## Changing the DRM API

If a store wants to improve the DRM API itself — the shape of `Service`, the
helpers, the way a report is built — it is welcome to, under the same rules as
everybody else:

1. Open a **separate** pull request.
2. Do not include changes to your own store folder in it.
3. It is reviewed like any other community contribution.

Keeping the two apart is what makes the claim above work: the folder a store
owns stays small and reviewable, and the shared code stays under the rules of
the project.

## Technical guide

[`AGENTS.md`](AGENTS.md) explains how a service is written, what the gate may
and may not do, and how to run the tests.
