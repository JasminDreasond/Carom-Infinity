/// <reference path="./reflexive.d.ts" />

/**
 * The `data/` folder each document builder writes to, mapped to the interface
 * that describes one entry of it.
 *
 * Every builder in `src/builders/json/documents.js` emits the same envelope
 * ({@link ReflexiveDocument}), so the per-format interfaces below only narrow
 * `data`. Keeping the mapping in one place means a new document type is a
 * one-line change here plus the interface itself.
 */
interface DocumentTypeMap {
  /** `.ParticleSystem.txt` — `data/particle_systems/`. */
  particle_systems: ParticleSystem;
  /** `.foo` — `data/overlays/`. */
  overlays: FrameOverlay;
  /** `.PGen` — `data/particles/`. */
  particles: ParticleGenerator;
  /** `.JWindowSkin` — `data/window_skins/`. */
  window_skins: WindowSkin;
  /** `.Achievement.txt` — `data/achievements/`. */
  achievements: Achievement;
  /** `.Animation.txt` — `data/mascot_animations/`. */
  mascot_animations: MascotAnimation;
  /** `.Audio.txt` — `data/audio_groups/`. */
  audio_groups: AudioGroup;
  /** `.GameType.txt` — `data/game_types/`. */
  game_types: GameType;
  /** `.Tutorial.txt` — `data/tutorials/`. */
  tutorials: Tutorial;
  /** `.ShipControlMethod.txt` — `data/ship_controls/`. */
  ship_controls: ShipControl;
  /** `.Object.txt` — `data/ui_options/`. */
  ui_options: ReflexiveObject;
  /** `CStandAloneFrame` `.txt` — `data/textures/`. */
  textures: Texture;
  /** `.modinfo` / `.modDB` — `data/modules/`. */
  modules: ModuleInfo;
}

/**
 * The name of a `data/` folder that holds {@link ReflexiveDocument} entries.
 */
type DocumentTypeName = keyof DocumentTypeMap;
