/**
 * Typed access to the JSON configs in this folder.
 *
 * The JSON files are the single source of truth for every tunable number and colour.
 * `createConfig()` returns a deep, mutable copy so the DevPanel can tweak values at
 * runtime without touching the imported modules; "Export config JSON" in the panel
 * prints the tuned values so they can be pasted back into the files.
 */
import physicsJson from './physics.config.json';
import worldJson from './world.config.json';
import biomesJson from './biomes.config.json';
import renderJson from './render.config.json';
import abilitiesJson from './abilities.config.json';
import weatherJson from './weather.config.json';
import audioJson from './audio.config.json';
import assetsJson from './assets.config.json';
import survivalJson from './survival.config.json';
import hazardsJson from './hazards.config.json';
import buffsJson from './buffs.config.json';
import touchJson from './touch.config.json';

export type PhysicsConfig = typeof physicsJson;
export type LoopConfig = PhysicsConfig['loop'];
export type InputConfig = PhysicsConfig['input'];
export type PlayerConfig = PhysicsConfig['player'];
export type SwingConfig = PhysicsConfig['swing'];
export type GrappleConfig = PhysicsConfig['grapple'];
export type RopeConfig = PhysicsConfig['rope'];
export type WindConfig = PhysicsConfig['wind'];

export type AbilitiesConfig = typeof abilitiesJson;
export type GlideConfig = AbilitiesConfig['glide'];
export type DashConfig = AbilitiesConfig['dash'];
export type EnergyConfig = AbilitiesConfig['energy'];
export type FeelConfig = AbilitiesConfig['feel'];
export type UiConfig = RenderConfig['ui'];

export type WorldConfig = typeof worldJson;
/** Tree archetypes (world.config.json `archetypes`); all share the same keys. */
export type ArchetypeId = keyof WorldConfig['archetypes'];
export type ArchetypeConfig = WorldConfig['archetypes'][ArchetypeId];
export type TrunkConfig = ArchetypeConfig['trunk'];
export type BranchConfig = ArchetypeConfig['branches'];
export type DecorConfig = ArchetypeConfig['decor'];
export type TerrainConfig = ArchetypeConfig['terrain'];
export type GroundConfig = WorldConfig['ground'];
export type CameraConfig = WorldConfig['camera'];
export type SpecialAnchorsConfig = WorldConfig['specialAnchors'];
export type EndlessConfig = WorldConfig['endless'];
export type TideConfig = EndlessConfig['tide'];

export type BiomesConfig = typeof biomesJson;
export type BiomeConfig = BiomesConfig['biomes'][number];
export type BiomePalette = BiomeConfig['palette'];

export type RenderConfig = typeof renderJson;
export type WeatherConfig = typeof weatherJson;
export type AudioSettings = typeof audioJson;
export type JuiceConfig = RenderConfig['juice'];

export type SurvivalConfig = typeof survivalJson;
export type StaminaConfig = SurvivalConfig['stamina'];
export type KillPlaneConfig = SurvivalConfig['killPlane'];
export type StreamsConfig = SurvivalConfig['streams'];
export type DifficultyConfig = SurvivalConfig['difficulty'];
export type HazardsConfig = typeof hazardsJson;
export type HazardKind = keyof HazardsConfig['species']['banyan'];
export type BuffsConfig = typeof buffsJson;
export type BuffId = keyof BuffsConfig['kinds'];

export type TouchConfig = typeof touchJson;

type AssetsJson = typeof assetsJson;
/** Biomes with picture slots (assets.config.json); the same ids as biomes.config.json. */
export type BiomeId = keyof AssetsJson['biomes'];
/** Picture layers of a biome, and picture parts of a tree species. */
export type BiomeLayer = keyof AssetsJson['specs']['biomes'];
export type SpeciesPart = keyof AssetsJson['specs']['species'];
/** What Aoi, the climber, can be seen doing; each is a row of frames. */
export type CharacterClip = keyof AssetsJson['character']['clips'];
export type CharacterConfig = AssetsConfig['character'];
/** What a picture should be like; `seamless`: x (left-right), xy (all four sides) or none. */
export type PictureSpec = AssetsJson['specs']['biomes']['far'];
export interface AssetsConfig extends Omit<AssetsJson, 'biomes' | 'species'> {
  /** Paths under `public/assets/` without the file type; null: this one is always drawn. */
  biomes: Record<BiomeId, Record<BiomeLayer, string | null>>;
  species: Record<ArchetypeId, Record<SpeciesPart, string | null> & { byBiome: Partial<Record<BiomeId, Partial<Record<SpeciesPart, string>>>> }>;
}

export interface GameConfig {
  physics: PhysicsConfig;
  world: WorldConfig;
  biomes: BiomesConfig;
  render: RenderConfig;
  abilities: AbilitiesConfig;
  weather: WeatherConfig;
  audio: AudioSettings;
  assets: AssetsConfig;
  survival: SurvivalConfig;
  hazards: HazardsConfig;
  buffs: BuffsConfig;
  touch: TouchConfig;
}

/** Which JSON file each top-level GameConfig key comes from (used by "Export config JSON"). */
export const CONFIG_FILES: Record<keyof GameConfig, string> = {
  physics: 'src/config/physics.config.json',
  world: 'src/config/world.config.json',
  biomes: 'src/config/biomes.config.json',
  render: 'src/config/render.config.json',
  abilities: 'src/config/abilities.config.json',
  weather: 'src/config/weather.config.json',
  audio: 'src/config/audio.config.json',
  assets: 'src/config/assets.config.json',
  survival: 'src/config/survival.config.json',
  hazards: 'src/config/hazards.config.json',
  buffs: 'src/config/buffs.config.json',
  touch: 'src/config/touch.config.json',
};

export function createConfig(): GameConfig {
  return structuredClone({
    physics: physicsJson,
    world: worldJson,
    biomes: biomesJson,
    render: renderJson,
    abilities: abilitiesJson,
    weather: weatherJson,
    audio: audioJson,
    assets: assetsJson,
    survival: survivalJson,
    hazards: hazardsJson,
    buffs: buffsJson,
    touch: touchJson,
  });
}

/** Palette of the biome that contains `altitude` (the highest `fromAltitude` not above it). */
export function biomeAt(biomes: BiomesConfig, altitude: number): BiomeConfig {
  const sorted = [...biomes.biomes].sort((a, b) => a.fromAltitude - b.fromAltitude);
  let current = sorted[0];
  if (!current) throw new Error('biomes.config.json must define at least one biome');
  for (const biome of sorted) {
    if (biome.fromAltitude <= altitude) current = biome;
  }
  return current;
}
