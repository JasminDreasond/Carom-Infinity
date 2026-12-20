# `src/drm/` — contribution policy

This folder decides whether the copy of the game the build is reading was paid
for.

**Read this file before opening a pull request that touches anything here.**

- [Why this folder exists](#why-this-folder-exists)
- [Legal notice](#legal-notice)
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

The official Reflexive channels are gone. The studio behind the game does not
exist as it did, its store is offline, and there is no first party left to sell
Ricochet Infinity, patch it or keep it running on a modern machine. That is the
sense in which this project treats the game as abandonware, and it exists so
the game stays playable — **not** so it turns into a mirror of whatever a store
is still handing out.

The shops are a different story, and the difference is the whole point: some of
them still sell the game, and some of them keep a try-before-you-buy build
behind the same download. A trial is not a copy of the game: it is the first
hour of it. A dump made from one is a dump of a demo, with the levels cut
short, and "the trial is free" is not a good reason for the project to become a
download source for it.

So: no first party to ask, but a shop with a product on the shelf. This folder
is what keeps the second from being confused with the first.

That is the whole point of the gate: it is a lock on the door of the project,
not a judgement about the player.

## Legal notice

This folder is a **licence check**, not a copy protection, and the difference is
the whole point:

- **It does not touch the store's DRM.** Nothing here talks to an activation
  server, decrypts a file, patches a binary, emulates a licence server or
  stands in for one. There is no key generator, no bypass and no emulator in
  this repository, and there is no plan for one.
- **It only reads what is already on the player's machine.** The records the
  gate looks at are the ones the shop itself wrote when the game was installed:
  plain files and registry keys in the player's own profile. They are opened
  read-only, compared, and dropped. Nothing is modified, and nothing leaves the
  machine.
- **It runs where the game already is.** The check is part of the build, on the
  player's computer, over the player's own copy. There is no server on this
  side, because there is nothing to serve.

In other words: this project does not pick a lock, it declines to work when the
door was never opened. The goal is to keep a store's free trial from becoming
the project's download source — not to interfere with how that store sells,
licenses or protects its software.

### What this notice is not

This section explains how the project understands its own behaviour. It is
**not legal advice**, it does not create a lawyer–client relationship, and it is
not a promise that a court or a store will agree with it.

- **"Abandonware" is not a legal status.** It is shorthand for "the rights
  holder is no longer selling the game and its official channels are gone". It
  grants no licence and is not a defence. The only licence this project can
  grant is the one in [`LICENSE`](../../LICENSE), and it covers this source
  code only — never the game or its assets.
- **This folder is not a warranty of legality.** It is a good-faith attempt to
  keep the project on the right side of the stores that still sell the game. If
  a rights holder disagrees, [the folder goes](#when-the-shop-stops-selling-the-game).
- **Nothing here adds a restriction to the AGPL-3.0.** The rules below are what
  this project chooses to do and to accept; they are project policy, not
  additional terms on the source code, and they do not limit any right the
  AGPL-3.0 already grants.
- **The names and marks belong to their owners.** "Big Fish Games" and any
  other store name are used only to identify the shop whose records are being
  read; their use here is nominative and implies no affiliation or endorsement.
  See [`NOTICE.md`](../../NOTICE.md).

### Who wrote the folder decides what it may do

There are exactly two kinds of folder in `src/drm/`, and the difference is not
cosmetic:

| Written by                      | What it may do                                                 |
| :------------------------------ | :------------------------------------------------------------- |
| This project                    | Read public data that is already on the machine. Nothing else. |
| The company that owns the store | The same, plus talking to the store's own servers.             |

**A folder this project wrote is a read-only view of public data.** It reads,
it compares, it returns a boolean. It opens no connection, changes no file of
the shop, takes no decision on the shop's behalf and stands for nothing the
shop would say. A folder is a `readFile` with an opinion, and that is the
ceiling for everything maintained here: the project does not speak for a
company, so it does not talk to a company's servers.

**A folder the company wrote is the company's own business.** When the store
itself sends the pull request described in
[Claiming a store folder](#claiming-a-store-folder), its folder may also reach
the store's own API — checking a licence against the account that owns it, for
instance. That is a right the company has over its own service, and a decision
it is entitled to make. It is not a right this project takes for itself, and
not something a folder becomes by accident: it takes the pull request, the
claim inside the folder, and the company's name on the commit.

There is no third state. Until that pull request lands, a folder is the project
reading public records on the player's own machine, and nothing else.

For the same reason, a store is only added to this folder by the repository owner 
or a shop owner. The folder is created unilaterally and does not imply that the
store has endorsed, approved, or taken part in it. A store obtains the rights to 
its folder by claiming it, through a pull request from the store itself. Until a
folder is claimed, it is maintained by the repository owner alone. A folder that
a store does not want here is removed as soon as the store asks. See
[Claiming a store folder](#claiming-a-store-folder).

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

- **From the community: glitch fixes only.** A crash, a wrong path, a receipt
  that is read the wrong way — that is a glitch fix.
- **This project may add a shop's folder, and it stops at public readers.** It
  can recognise the shop and read what the shop already left on the machine.
  Calling the shop's servers is not the project's call to make, so it does not
  happen in a folder written here.
- **The shop may add its own folder, and it may go further.** A pull request
  from the company that owns the store can wire the folder to the store's own
  API. That is the only way a folder gets there, and the only way one is
  allowed to leave the machine.

The last two are the same rule from two sides: whoever writes the folder
answers for it. See
[who wrote the folder decides what it may do](#who-wrote-the-folder-decides-what-it-may-do).

## Claiming a store folder

If a company sends an official pull request to add the DRM of its own store, or
to edit the DRM that belongs to it, this project will treat that folder as
theirs and will not merge changes to it without the company's word.

That is a **project policy, not a copyright restriction**. The AGPL-3.0 already
lets anyone fork this repository and change any folder; nothing in this
document takes that back. What the policy means is narrower and only binds the
maintainer: a pull request touching a claimed folder is not merged without the
company that claimed it.

When a company takes control of the folder that belongs to it, the commit must
include a `README.md` **inside that subfolder** stating the claim: who is
maintaining it, and how to reach them. From that commit on, the maintainer
defers to the folder as described above.

That pull request is also the only thing that changes what the folder **is**.
Before it, the folder is the read-only view of public data described in the
[legal notice](#who-wrote-the-folder-decides-what-it-may-do). After it, it is
maintained by the company, under the company's name, and the company may make
it talk to its own servers — with the company accountable for what it says.
There is no third state, and nothing in this repository moves a folder from one
to the other except that commit.

## What a store may put in its folder

A store folder does **one thing**: it answers whether the copy the build is
reading was paid for. Everything below follows from that sentence.

### The four limits

1. **It checks a licence, and nothing else.** A folder that does anything
   else — telemetry, an update check, a news feed, an advert, "anonymous usage
   statistics", a nudge to install the shop's client — is out of scope and
   will be asked to remove it.
2. **It only runs once the shop is proven to be on the machine.** The order is
   not a suggestion: `install()` reads the machine first, and a folder that
   talks to a server before knowing the shop is installed has already broken
   this rule.
3. **It only validates the licence that shop issued.** Not a licence from
   another store, not a hardware fingerprint, not an account elsewhere. The
   answer is about the shop's own product and nothing else.
4. **It only talks to the shop's own official API.** One host, the shop's own,
   for the one request that answers the question above. No third-party
   analytics, no CDN of convenience, no redirect to somewhere else.

### What the folder is given

A store folder is **restricted to open-source scripts**, and those scripts may
only talk to the DRM API of this project — the object exported by the folder
(`id`, `name`, `store`, `install()`, `detect()`) and the helpers it is given
(`Installation`, `readRegistryValue`, `hasRegistryKey`, `listRegistryKeys`).

It may not reach into anything else: no changes to the build, the CLI, the
tests, the dependencies, the licence gate in `index.js`, or the rest of the
project. A store folder that needs something the API does not offer is a
conversation about the API, not a patch around it.

### When a folder breaks a limit

The limits above are what makes the exception in the
[legal notice](#who-wrote-the-folder-decides-what-it-may-do) defensible, so
they are not negotiable in a review. A folder that needs limit 2, 3 or 4
relaxed does not get it; a folder that is found in violation is reverted to the
last version that respected them, and the company is told why. Failing that, the
folder goes, and the gate keeps working with one shop fewer.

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

This is a request, not a condition of the licence: the AGPL-3.0 lets you fork
this repository and remove the gate, and this document does not — and cannot —
take that right away. What it can do is be clear about what this project is.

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
