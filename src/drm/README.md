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
- [When the shop stops selling the game](#when-the-shop-stops-selling-the-game)
- [Forks](#forks)
- [Waiting for an answer](#waiting-for-an-answer)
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

## When the shop stops selling the game

A store that has **officially confirmed it no longer sells the game** gives the
DRM registered here every right to be removed in any future update. Not
disabled, not bypassed: deleted, from this repository, by the maintainer.

That is the whole point. This folder exists because a shop is still selling
something, and it stops existing the moment that stops being true. An official
statement from the shop — a page, an e-mail, a support answer, a
discontinuation notice — is all it takes. Open an issue with the link.

Until then, a folder stays, and the rules above apply to it.

## Forks

**A fork that removes this DRM without meeting the requirement above is not a
fork of this project, and the community is asked to treat it that way.**

The requirement is short: the shop has to confirm, officially, that it does not
sell the game anymore. A fork that strips the gate to save itself the wait is
not preserving anything — it is this project with the one part the author
disagreed with taken out. If you want the DRM gone, get the confirmation and
open the issue. If the shop is gone, say so, and the folder goes with it.

The same goes for a fork that keeps the folder and weakens it: a check that
always passes, a service that was never installed, a `return true` behind an
option. That is not a fork either.

## Waiting for an answer

This is a small project with one maintainer, and a pull request here can sit
for a while.

If a week goes by without an answer, **send an e-mail to the address linked to
the GitHub account of the project owner** — the one on the profile that owns
this repository. It is the same person, and the message reaches a real inbox
that is checked far more often than the notification tab.

Please open the pull request or the issue first anyway. A link in an e-mail is
worth ten paragraphs of description.

## Technical guide

[`AGENTS.md`](AGENTS.md) explains how a service is written, what the gate may
and may not do, and how to run the tests.
