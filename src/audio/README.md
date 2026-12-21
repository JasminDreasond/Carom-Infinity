# `src/audio/` — the sounds of the client

The audio the **client** plays, as opposed to the audio of the game: the game
sound effects and music come from the dump (`assets/sounds/` and
`assets/music/`, read through `Game#audio()`), and are never committed here.

A file in this folder is imported by a module in `src/web/` and Vite takes care
of the URL, so a sound is a normal `import` and a missing one is a build error
instead of a 404 in the console.

| File                                 | Where it plays                        |
| :----------------------------------- | :------------------------------------ |
| `344687__korground__error-sound.wav` | the panel a client with no game shows |

## Adding one

1. Drop the file here, with the name it was published under (see below).
2. Import it where it is used: `import sound from '../../audio/<file>'`.
3. Play it through `src/web/ui/sound.ts`, which is what knows the volume and
   what to do when the browser refuses to play before a click.

## Credits

- error sound by KorGround -- https://freesound.org/s/344687/ -- License: Attribution 3.0
