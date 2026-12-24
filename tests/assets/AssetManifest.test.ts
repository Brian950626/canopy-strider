import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { biomeSlot, characterSlot, fileFor, manifestOf, renderModeOf, speciesPicture, speciesSlot, urlOf } from '../../src/assets/AssetManifest';
import { createConfig } from '../../src/config';

const SOURCES = import.meta.glob<string>('../../src/**/*.ts', { eager: true, query: '?raw', import: 'default' });
/** `import x from './a.png'`, `import './a.png'` and `import('./a.png?url')`. */
const PICTURE_IMPORT = /\bimport\b[^;'"]*['"][^'"]*\.(?:png|webp|avif|jpe?g|gif|svg)(?:\?[^'"]*)?['"]/;

describe('manifestOf', () => {
  it('knows every biome and every species of the game, and no other', () => {
    const config = createConfig();
    expect(Object.keys(config.assets.biomes).sort()).toEqual(config.biomes.biomes.map((b) => b.id).sort());
    expect(Object.keys(config.assets.species).sort()).toEqual(Object.keys(config.world.archetypes).sort());
  });

  it('gives every slot an id and a file name of its own, without a file type', () => {
    const slots = manifestOf(createConfig().assets);
    expect(slots.length).toBeGreaterThan(0);
    expect(new Set(slots.map((s) => s.id)).size).toBe(slots.length);
    expect(new Set(slots.map((s) => s.path)).size).toBe(slots.length);
    for (const slot of slots) expect(slot.path).toMatch(/^[a-z0-9-]+(\/[a-z0-9-]+)+$/);
  });

  it('has no slot for a part the species does not have', () => {
    const ids = manifestOf(createConfig().assets).map((s) => s.id);
    expect(ids).toContain(speciesSlot('banyan', 'aerialRoot'));
    expect(ids).not.toContain(speciesSlot('spiralFir', 'aerialRoot'));
  });

  it("has a slot for every frame of every clip of Aoi's", () => {
    const { assets } = createConfig();
    const slots = manifestOf(assets);
    for (const clip of ['idle', 'run', 'swing', 'glide'] as const) {
      const { frames } = assets.character.clips[clip];
      expect(frames.length, clip).toBe(4);
      frames.forEach((path, k) => {
        expect(slots).toContainEqual({ id: characterSlot(clip, k), path, spec: assets.specs.character[clip] });
      });
    }
    expect(characterSlot('run', 0)).toBe('aoi.run.1');
  });

  it('adds a slot when a species looks different in one biome', () => {
    const { assets } = createConfig();
    assets.species.banyan.byBiome = { cloudSummit: { trunk: 'species/banyan/trunk-cloud-summit' } };
    const slot = manifestOf(assets).find((s) => s.id === speciesSlot('banyan', 'trunk', 'cloudSummit'));
    expect(slot).toEqual({ id: 'banyan.trunk.cloudSummit', path: 'species/banyan/trunk-cloud-summit', spec: assets.specs.species.trunk });
  });
});

describe('speciesPicture', () => {
  const own = new Texture();
  const usual = new Texture();
  const source = (pictures: Record<string, Texture>) => ({ texture: (id: string) => pictures[id] ?? null });

  it("is the biome's own picture, else the species' usual one, else none", () => {
    const both = source({ 'banyan.trunk': usual, 'banyan.trunk.cloudSummit': own });
    expect(speciesPicture(both, 'banyan', 'trunk', 'cloudSummit')).toBe(own);
    expect(speciesPicture(both, 'banyan', 'trunk', 'rootSwamp')).toBe(usual);
    expect(speciesPicture(source({}), 'banyan', 'trunk', 'rootSwamp')).toBeNull();
  });
});

describe('fileFor', () => {
  it('finds a picture by its name, whatever its type, webp first', () => {
    const files = { 'a/far.png': '1', 'a/far.webp': '2', 'a/mid.JPG': '3', 'a/farther.png': '4' };
    expect(fileFor('a/far', files)).toBe('a/far.webp');
    expect(fileFor('a/mid', files)).toBe('a/mid.JPG');
    expect(fileFor('a/farthest', files)).toBeNull();
    expect(fileFor('a/f', files)).toBeNull();
  });
});

describe('urlOf', () => {
  it('points into assets/ and changes with the version, so a replaced picture is never a cached one', () => {
    expect(urlOf('biomes/root-swamp/far.webp', 'k3')).toBe('/assets/biomes/root-swamp/far.webp?v=k3');
    expect(urlOf('my trunk.png', '1')).toBe('/assets/my%20trunk.png?v=1');
  });
});

describe('renderModeOf', () => {
  it('reads the three modes, and takes a misspelt one as hybrid', () => {
    for (const mode of ['procedural', 'hybrid', 'wireframe'] as const) expect(renderModeOf({ renderMode: mode })).toBe(mode);
    expect(renderModeOf({ renderMode: 'hybird' })).toBe('hybrid');
  });
});

describe('the sources', () => {
  it('never import a picture file: that breaks the build while it is missing', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50); // they really were read
    expect(Object.keys(SOURCES).filter((path) => PICTURE_IMPORT.test(SOURCES[path]!))).toEqual([]);
  });

  it('ask for biome layers by the ids the manifest gives them', () => {
    expect(manifestOf(createConfig().assets).map((s) => s.id)).toContain(biomeSlot('rootSwamp', 'atmosphere'));
  });
});
