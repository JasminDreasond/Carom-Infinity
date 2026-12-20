# Legal notice

**Carom Infinity contains no game assets.**

This repository ships source code only. It does **not** contain, host, mirror or
distribute any file from _Ricochet Infinity_ — no textures, sprites, atlases,
sounds, music, fonts, levels, quests, executables or data archives.

To use this project you must **own a legitimately obtained copy of
Ricochet Infinity**. The build reads that installation from your own machine and
generates a derived asset bundle locally.

- Generated output (`extracted/`, `dump/assets/`) is **copyrighted material**
  and must not be committed, published or redistributed.
- This project is **not affiliated with, endorsed by or supported by** Reflexive
  Entertainment, the current rights holders of Ricochet Infinity, or any of their
  affiliates.
- All trademarks and copyrights are the property of their respective owners.
- The AGPL-3.0 license in [`LICENSE`](LICENSE) applies to the source code only.

This notice is a good-faith summary, **not legal advice**, and it comes with
**no warranty**. The AGPL-3.0 in [`LICENSE`](LICENSE) governs the source code,
including its disclaimer of warranty and limitation of liability. Nothing here
grants rights over the game, and nothing here circumvents a technical protection
measure: the build reads files you already have and only refuses to run on a
copy that was never activated (see [`src/drm/`](src/drm/README.md)).

The [`src/drm/`](src/drm/README.md) check is a **voluntary, best-effort
courtesy**, not an absolute block. It recognises only the shops it knows about,
sees only what is installed on the machine running the build, and does not claim
to cover every distribution or to be an exhaustive list of what is on your
system.
