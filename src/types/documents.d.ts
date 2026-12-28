/// <reference path="./reflexive.d.ts" />

/**
 * The `data/` folder each document builder writes to, mapped to the envelope
 * written for one entry of it.
 *
 * Every builder in `src/builders/json/documents.js` emits the same envelope
 * ({@link ReflexiveDocument}), with the per-format interface narrowing `data`.
 * Keeping the mapping in one place means a new document type is a one-line
 * change here plus the interface itself.
 */
interface DocumentTypeMap {
  /** `.font.txt` — `data/fonts/`. */
  fonts: ReflexiveDocument;
  /** `.ParticleSystem.txt` — `data/particle_systems/`. */
  particle_systems: ReflexiveDocument<ParticleSystem>;
  /** `.foo` — `data/overlays/`. */
  overlays: ReflexiveDocument<FrameOverlay>;
  /** `.PGen` — `data/particles/`. */
  particles: ReflexiveDocument<ParticleGenerator>;
  /** `.JWindowSkin` — `data/window_skins/`. */
  window_skins: ReflexiveDocument<WindowSkin>;
  /** `.Achievement.txt` — `data/achievements/`. */
  achievements: ReflexiveDocument<Achievement>;
  /** `.Animation.txt` — `data/mascot_animations/`. */
  mascot_animations: ReflexiveDocument<MascotAnimation>;
  /** `.Audio.txt` — `data/audio_groups/`. */
  audio_groups: ReflexiveDocument<AudioGroup>;
  /** `.GameType.txt` — `data/game_types/`. */
  game_types: ReflexiveDocument<GameType>;
  /** `.Tutorial.txt` — `data/tutorials/`. */
  tutorials: ReflexiveDocument<Tutorial>;
  /** `.ShipControlMethod.txt` — `data/ship_controls/`. */
  ship_controls: ReflexiveDocument<ShipControl>;
  /** `.Object.txt` — `data/ui_options/`. */
  ui_options: ReflexiveDocument<ReflexiveObject>;
  /** `CStandAloneFrame` `.txt` — `data/textures/`. */
  textures: ReflexiveDocument<Texture>;
  /** `.modinfo` / `.modDB` — `data/modules/`. */
  modules: ReflexiveDocument<ModuleInfo>;
}

/**
 * The name of a `data/` folder that holds {@link ReflexiveDocument} entries.
 */
type DocumentTypeName = keyof DocumentTypeMap;
