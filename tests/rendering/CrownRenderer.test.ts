import { Texture, type Container, type Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId, type GameConfig } from '../../src/config';
import { growCrown } from '../../src/rendering/CrownShape';
import { TreeRenderer } from '../../src/rendering/TreeRenderer';
import { TreeStack } from '../../src/rendering/TreeStack';
import { BiomeManager } from '../../src/world/BiomeManager';
import { generateTree } from '../../src/world/TreeGenerator';
import { pictureSource } from '../helpers/pictures';

const SPECIES: ArchetypeId[] = ['banyan', 'spiralFir', 'windHollow'];

function make(species: ArchetypeId, mutate?: (c: GameConfig) => void, pictures = false) {
  const config = createConfig();
  config.world.archetype = species;
  mutate?.(config);
  const tree = generateTree(config.world);
  const biomes = new BiomeManager(config.biomes);
  const paletteAt = (altitude: number) => biomes.sample(altitude).palette;
  const source = pictures ? { source: pictureSource(config.assets), bandsAt: (altitude: number) => biomes.sample(altitude).bands } : null;
  const renderer = new TreeRenderer(config.render, source);
  const draw = (crown?: boolean) => renderer.draw(tree, paletteAt, config.world.ground, { crown });
  const layer = (label: string) => renderer.view.getChildByLabel(label) as Graphics;
  return { config, tree, renderer, draw, layer, paletteAt };
}

const styles = (g: Graphics) => g.context.instructions.filter((i) => i.action === 'fill').map((i) => (i.data as { style: { texture: Texture; color: number; alpha: number } }).style);

describe.each(SPECIES)('drawing the crown of a %s', (species) => {
  it('is drawn only when asked for: a chunk in the middle of an endless tree has none', () => {
    const { tree, draw, layer } = make(species);
    draw();
    expect(layer('crown-back').bounds.width + layer('crown-front').bounds.width).toBe(0);
    expect(layer('trunk').bounds.minY).toBeCloseTo(tree.groundY - tree.height, 3);
    draw(true);
    expect(layer('crown-back').bounds.width).toBeGreaterThan(200);
    expect(layer('crown-front').bounds.width).toBeGreaterThan(100);
    draw();
    expect(layer('crown-back').bounds.width + layer('crown-front').bounds.width).toBe(0);
  });

  it('ends the trunk in its tip instead of a flat cut', () => {
    const { config, tree, draw, layer } = make(species);
    draw(true);
    const { apex } = growCrown(tree, config.render);
    expect(layer('trunk').bounds.minY).toBeCloseTo(apex.y, 3);
  });

  it('is leaves with light and shade from textures, and a lit edge on those in the sun', () => {
    const { config, tree, draw, layer } = make(species);
    draw(true);
    const clumps = growCrown(tree, config.render).clumps;
    for (const [label, before] of [['crown-back', false], ['crown-front', true]] as const) {
      const leaves = styles(layer(label)).filter((s) => s.texture !== Texture.WHITE);
      const here = clumps.filter((c) => c.before === before).length;
      expect(leaves.length).toBeGreaterThan(here * 1.3); // most have a rim as well
      expect(leaves.length).toBeLessThanOrEqual(here * 3 + 1); // and a dark copy behind; at most three rectangles each
      expect(new Set(leaves.map((s) => s.color)).size).toBeGreaterThan(5); // not all one green
    }
  });

  it('leaves the tree\'s own needle tiers out where the crown takes their place: none sticks out beside it', () => {
    for (const seed of [1337, 7, 2024]) {
      const { config, tree, draw, layer } = make(species, (c) => (c.world.seed = seed));
      if (tree.decor.tiers.length === 0) return;
      draw(true);
      const { from } = growCrown(tree, config.render);
      const top = tree.groundY - layer('canopy').bounds.minY;
      expect(top).toBeLessThan(from + 200);
      expect(top).toBeGreaterThan(from - 400); // but no bare trunk under the crown either
      expect(tree.decor.tiers).toEqual(generateTree(config.world).decor.tiers); // only not drawn
    }
  });
});

describe('a crown with settings from the DevPanel', () => {
  it('casts its shadow on the trunk only, never past the tip', () => {
    for (const species of SPECIES) {
      const { config, tree, draw, layer } = make(species, (c) => {
        for (const s of [c.render.crownBanyan, c.render.crownSpiralFir, c.render.crownWindHollow]) s.rise = 40;
      });
      draw(true);
      expect(layer('trunk-grain').bounds.minY).toBeGreaterThanOrEqual(growCrown(tree, config.render).apex.y - 1e-6);
    }
  });

  it('shows its bare boughs when it has no leaves', () => {
    const { draw, layer } = make('banyan', (c) => (c.render.crownBanyan.density = 0));
    draw(true);
    expect(layer('crown-back').bounds.width).toBeGreaterThan(200);
    expect(layer('crown-front').bounds.width).toBe(0);
  });
});

describe('where the crown lies', () => {
  it.each([false, true])('is behind the branches and before the trunk, and under every anchor (pictures %s)', (pictures) => {
    const { renderer } = make('banyan', undefined, pictures);
    const order = renderer.view.children.map((c: Container) => c.label);
    const at = (label: string) => order.indexOf(label);
    expect(at('canopy')).toBeLessThan(at('crown-back'));
    expect(at('crown-back')).toBeLessThan(at('branches'));
    expect(at('trunk-grain')).toBeLessThan(at('crown-front'));
    expect(at('crossbar-top')).toBeLessThan(at('crown-front'));
    expect(at('crown-front')).toBeLessThan(at('anchors'));
  });

  it('is only an outline in the wireframe: the tapered trunk, no leaves', () => {
    const { config, tree, draw, layer } = make('windHollow', (c) => (c.assets.renderMode = 'wireframe'), true);
    draw(true);
    expect(layer('crown-back').bounds.width + layer('crown-front').bounds.width).toBe(0);
    expect(layer('wireframe').bounds.minY).toBeLessThan(growCrown(tree, config.render).apex.y + 5);
  });

  it('belongs to the classic climb: the stack draws it for a chunk that is the top of its tree', () => {
    const { config, tree, paletteAt } = make('banyan');
    const crowned = (crown?: boolean) => {
      const stack = new TreeStack(config.render);
      stack.redraw([{ index: 0, tree, crown }], paletteAt, config.world.ground);
      return ((stack.view.children[0] as Container).getChildByLabel('crown-back') as Graphics).bounds.width > 0;
    };
    expect(crowned(true)).toBe(true);
    expect(crowned()).toBe(false);
  });
});
