<div align="center">

<img src="vector/logo.png" alt="" width="150" height="150" />

# Carom Infinity

**Asset & level extractor for Ricochet Infinity** — it unpacks the game
installation, decodes every proprietary texture and dumps the result as PNGs
plus JSON manifests.

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A5%2020-339933?logo=node.js&logoColor=white)](package.json)
[![Platform](https://img.shields.io/badge/platform-linux%20%7C%20macOS%20%7C%20windows-lightgrey)](docs/build.md)
[![Client](https://img.shields.io/badge/client-vite%20%2B%20tauri-646cff)](docs/web.md)

</div>

By default a production run packs everything into a single standard ZIP archive
(`r-dump.dat`); a development run keeps the `dump/` folder on disk for
inspection.

## ✨ Running it

```sh
npm install
npm run build -- --game "/path/to/Ricochet Infinity"   # writes r-dump.dat
```

`npm run build -- --development` keeps `dump/` on disk instead of packing it.
See the [builder guide](docs/build.md) for every flag.

## 💖 Developer Motivation

This was one of my favorite childhood games, and I spent a lot of time playing it. It was in this game that I discovered one of the first level editors, which was the spark that inspired me in the future to appreciate this type of tool and learn programming during my teenage years.

This is my first, and likely my last, game preservation project I will dedicate myself to as a preservation effort, ensuring the game remains functional across multiple platforms using modern code.

> **This repository contains no game assets.** You must own a legitimately
> obtained copy of Ricochet Infinity. See [NOTICE.md](NOTICE.md).

## 📚 Documentation

| Guide                                  | What is inside                                                                 |
| :------------------------------------- | :----------------------------------------------------------------------------- |
| [Builder](docs/build.md)               | Installation, CLI options, pipeline, JSON shape, validation and output layout. |
| [Web client](docs/web.md)              | Running the game in a browser tab or a Tauri window, and the layers behind it. |
| [Desktop window](docs/desktop.md)      | The Tauri shell, its commands and its Linux audio backend.                     |
| [Configuration](docs/configuration.md) | Every `ricochet.config.json` key, build mode and environment variable.         |
| [Managing mods](docs/mods.md)          | List, extract and repack `.red` mods.                                          |

## 🤝 Community guidelines

Be excellent to each other and to the people who made the game and its mods.
Read [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) before opening an issue, a pull
request or a discussion.

## ⚖️ License & legal

**You must own a legitimately obtained copy of Ricochet Infinity to run a build
against it.** This tool does not include, ship, bundle, download or distribute
any asset from the game — no textures, sprites, sounds, music, fonts, levels or
any other copyrighted material. It only contains code.

Everything this project produces is generated locally, on your machine, from a
game installation **you** already own. Because of that:

- **No copyrighted files are stored in this repository.** If you are looking for
  game assets here, there are none — you have to supply your own copy.
- **Do not commit the generated output.** The `extracted/` and `dump/` folders
  and the production `r-dump.dat` archive contain copyrighted data and are
  git-ignored on purpose.
- **Do not redistribute the generated assets.** They remain the property of their
  respective rights holders (Reflexive Entertainment / the current IP owners).
- This project is unaffiliated with, and not endorsed or supported by, the
  original authors or rights holders of Ricochet Infinity.

Ricochet Infinity is no longer sold by its own studio: the official Reflexive
Entertainment channels are gone, the studio does not exist as it did, and there
is no first party left to sell, patch or support the game. That is the sense in
which this project treats it as **abandonware** — a description of the
situation, **not a legal status**, not a licence and not a defence. Where a
store still sells the game, buy it there.

Use it only with content you are legally allowed to use.

This notice is a good-faith summary for a preservation project, **not legal
advice**, and it comes with **no warranty**: the AGPL-3.0 in
[`LICENSE`](LICENSE) governs, including its disclaimer of warranty and
limitation of liability. Nothing here circumvents a technical protection
measure: the build reads files you already have and only refuses to run on a
copy that was never activated (see [`src/drm/`](src/drm/README.md)).

The [`src/drm/`](src/drm/README.md) folder is a **voluntary, best-effort
courtesy**, not an absolute lock. It recognises a small number of known shops
and can only see what happens to be installed on the machine running the build;
a shop, version or installation method it does not know about is simply not
detected. It is not a copy-protection or DRM system, it does not claim to cover
every distribution, and it is not a promise that anything is or is not on your
system — only the check this project chose to run on itself.

The source code of this project is released under the GNU AGPL-3.0 (see
[`LICENSE`](LICENSE)). That license covers **only the code in this repository**.
It does **not** grant you any rights over Ricochet Infinity or its assets.

- This project contains **zero** files from the original game.
- You must own a legitimately obtained copy of Ricochet Infinity to run a build
  against it.
- Generated assets remain the property of their respective rights holders. You
  are responsible for how you use them; do not redistribute them.
- "Ricochet Infinity" and all related assets are trademarks or copyrights of
  their respective owners. This project is not affiliated with or endorsed by
  them.

### 💡 Credits

> **Note**: This documentation was written by [DeepSeek v4.1 Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash), based on the project structure and descriptions provided by the repository author.  
> If you find any inaccuracies or need improvements, feel free to contribute or open an issue!

---

<div align="center">
<a href="./repo-assets/ai/"><img src="./repo-assets/ai/5ec92aff-7a9d-4b86-bcc3-fe715def537a.png" height="300" /></a>
<br/>
Made with tiny love!
</div>
