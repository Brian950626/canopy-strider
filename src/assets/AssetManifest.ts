/**
 * Every picture the game can use, read from assets.config.json. All of them are optional: the
 * game draws itself, and a picture only takes over its slot once its file is in `public/assets/`
 * and has loaded (AssetLoader).
 *
 * - To add a picture: put the file in `public/assets/` under the path its slot has in the config
 *   (webp, avif, png or jpg). `public/assets/README.md` lists them all with their sizes.
 * - To give a species its own look in one biome: name the parts under its `byBiome`, e.g.
 *   `"byBiome": { "cloudSummit": { "trunk": "species/banyan/trunk-cloud-summit" } }`.
 * - Never `import` a picture file: while it is missing, that breaks the build.
 */
import type { Texture } from 'pixi.js';
import type { ArchetypeId, AssetsConfig, BiomeLayer, CharacterClip, PictureSpec, SpeciesPart } from '../config';

/**
 * procedural: everything drawn by the game; hybrid: pictures where there are any, the rest
 * drawn; wireframe: outlines only, to check the shapes that count.
 */
export type RenderMode = 'procedural' | 'hybrid' | 'wireframe';

export interface PictureSlot {
  id: string;
  /** Path under `public/assets/`, without the file type. */
  path: string;
  spec: PictureSpec;
}

/** Path under `public/assets/` -> a version that changes with the file (plugins/assetFiles.ts). */
export type AssetFiles = Readonly<Record<string, string>>;

/** File types Pixi loads as a picture, in the order they are looked for. */
const TYPES = ['webp', 'avif', 'png', 'jpg', 'jpeg'];

export function biomeSlot(biome: string, layer: BiomeLayer): string {
  return `${biome}.${layer}`;
}

/** The slot of a species' part, or of how it looks in one biome. */
export function speciesSlot(species: ArchetypeId, part: SpeciesPart, biome?: string): string {
  return biome === undefined ? `${species}.${part}` : `${species}.${part}.${biome}`;
}

/** The slot of one frame of Aoi's, `frame` counted from 0 (its file from 1). */
export function characterSlot(clip: CharacterClip, frame: number): string {
  return `aoi.${clip}.${frame + 1}`;
}

export function manifestOf(config: AssetsConfig): PictureSlot[] {
  const slots: PictureSlot[] = [];
  const add = (id: string, path: string | null | undefined, spec: PictureSpec) => {
    if (path) slots.push({ id, path, spec });
  };
  const layers = Object.keys(config.specs.biomes) as BiomeLayer[];
  const parts = Object.keys(config.specs.species) as SpeciesPart[];
  for (const [biome, pictures] of Object.entries(config.biomes)) {
    for (const layer of layers) add(biomeSlot(biome, layer), pictures[layer], config.specs.biomes[layer]);
  }
  for (const species of Object.keys(config.species) as ArchetypeId[]) {
    const pictures = config.species[species];
    for (const part of parts) add(speciesSlot(species, part), pictures[part], config.specs.species[part]);
    for (const [biome, own] of Object.entries(pictures.byBiome)) {
      for (const part of parts) add(speciesSlot(species, part, biome), own[part], config.specs.species[part]);
    }
  }
  for (const clip of Object.keys(config.character.clips) as CharacterClip[]) {
    config.character.clips[clip].frames.forEach((path, frame) => add(characterSlot(clip, frame), path, config.specs.character[clip]));
  }
  return slots;
}

/** A species' part as it looks in `biome`: that biome's own picture, else the usual one, else null. */
export function speciesPicture(source: { texture(id: string): Texture | null }, species: ArchetypeId, part: SpeciesPart, biome: string): Texture | null {
  return source.texture(speciesSlot(species, part, biome)) ?? source.texture(speciesSlot(species, part));
}

/** The file that is there for `path`, whatever its type; null when there is none. */
export function fileFor(path: string, files: AssetFiles): string | null {
  let best: string | null = null;
  let bestRank = TYPES.length;
  for (const file of Object.keys(files)) {
    if (!file.startsWith(`${path}.`)) continue;
    const rank = TYPES.indexOf(file.slice(path.length + 1).toLowerCase());
    if (rank < 0 || rank >= bestRank) continue;
    best = file;
    bestRank = rank;
  }
  return best;
}

export function urlOf(file: string, version: string): string {
  return `${import.meta.env.BASE_URL}assets/${encodeURI(file)}?v=${version}`;
}

/** The config's render mode; anything misspelt counts as hybrid. */
export function renderModeOf(config: { readonly renderMode: string }): RenderMode {
  return config.renderMode === 'procedural' || config.renderMode === 'wireframe' ? config.renderMode : 'hybrid';
}
