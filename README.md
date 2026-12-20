# Carom-Infinity

Asset & level extractor for **Ricochet Infinity**: it unpacks the game
installation, decodes every proprietary texture and dumps the result as PNGs
plus JSON manifests. By default a production run packs everything into a single
standard ZIP archive (`r-dump.dat`); a development run keeps the `dump/` folder
on disk for inspection.

## 💖 Developer Motivation

This was one of my favorite childhood games, and I spent a lot of time playing it. It was in this game that I discovered one of the first level editors, which was the spark that inspired me in the future to appreciate this type of tool and learn programming during my teenage years.

This is my first, and likely my last, game preservation project I will dedicate myself to as a preservation effort, ensuring the game remains functional across multiple platforms using modern code.

> **This repository contains no game assets.** You must own an original copy of
> Ricochet Infinity. See [NOTICE.md](NOTICE.md).

## ⚠️ Legal notice — read before you start

**You must own a legitimate, original copy of Ricochet Infinity to use this
project.** This tool does not include, ship, bundle, download or distribute any
asset from the game — no textures, sprites, sounds, music, fonts, levels or any
other copyrighted material. It only contains code.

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

Use it only with content you are legally allowed to use.

## Documentation

| Guide                                  | What is inside                                                                 |
| :------------------------------------- | :----------------------------------------------------------------------------- |
| [Builder](docs/build.md)               | Installation, CLI options, pipeline, JSON shape, validation and output layout. |
| [Web client](docs/web.md)              | Running the game in a browser tab or a Tauri window, and the layers behind it. |
| [Configuration](docs/configuration.md) | Every `ricochet.config.json` key, build mode and environment variable.         |
| [Managing mods](docs/mods.md)          | List, extract and repack `.red` mods.                                          |

## Community guidelines

Be excellent to each other and to the people who made the game and its mods.
Read [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) before opening an issue, a pull
request or a discussion.

## License & legal

The source code of this project is released under the GNU AGPL-3.0 (see
[`LICENSE`](LICENSE)). That license covers **only the code in this repository**.
It does **not** grant you any rights over Ricochet Infinity or its assets.

- This project contains **zero** files from the original game.
- You must own an original copy of Ricochet Infinity to use it.
- Generated assets are for personal use only and must not be distributed.
- Ricochet Infinity and all related assets are trademarks and copyright of their
  respective owners. This project is not affiliated with or endorsed by them.

### 💡 Credits

> **Note**: This documentation was written by [DeepSeek v4.1 Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash), based on the project structure and descriptions provided by the repository author.  
> If you find any inaccuracies or need improvements, feel free to contribute or open an issue!

---

<div align="center">
<a href="./repo-assets/ai/"><img src="./repo-assets/ai/5ec92aff-7a9d-4b86-bcc3-fe715def537a.png" height="300" /></a>
<br/>
Made with tiny love!
</div>
