import { Graphics, type Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId, type GameConfig } from '../../src/config';
import { parseHex } from '../../src/core/Color';
import { CollisionSystem } from '../../src/physics/CollisionSystem';
import { TreeRenderer } from '../../src/rendering/TreeRenderer';
import { BiomeManager } from '../../src/world/BiomeManager';
import { generateTree } from '../../src/world/TreeGenerator';
import { picture, pictureSource } from '../helpers/pictures';

const SPECIES: ArchetypeId[] = ['banyan', 'spiralFir', 'windHollow'];

/** Every picture a species has a slot for, in the sizes the specs ask for. */
function allPictures(config: GameConfig, species: ArchetypeId) {
  const { canopy, aerialRoot, hollow, trunk } = config.assets.specs.species;
  return {
    [`${species}.trunk`]: picture(trunk.width, trunk.height),
    [`${species}.canopy`]: picture(canopy.width, canopy.height),
    [`${species}.aerialRoot`]: picture(aerialRoot.width, aerialRoot.height),
    [`${species}.hollow`]: picture(hollow.width, hollow.height),
  };
}

function make(species: ArchetypeId, options: { ground?: boolean; mutate?: (c: GameConfig) => void } = {}) {
  const config = createConfig();
  config.world.archetype = species;
  config.assets.renderMode = 'wireframe';
  options.mutate?.(config);
  const tree = generateTree(config.world);
  const biomes = new BiomeManager(config.biomes);
  const source = pictureSource(config.assets, allPictures(config, species));
  const renderer = new TreeRenderer(config.render, { source, bandsAt: (altitude) => biomes.sample(altitude).bands });
  const draw = () => renderer.draw(tree, (altitude) => biomes.sample(altitude).palette, config.world.ground, options);
  draw();
  const wire = renderer.view.getChildByLabel('wireframe') as Graphics;
  /** The path steps drawn in one of the wireframe colours. */
  const steps = (color: 'collision' | 'shape' | 'picture') =>
    wire.context.instructions
      .map((i) => i as unknown as { action: string; data: { style: { color: number }; path: { instructions: { action: string; data: number[] }[] } } })
      .filter((i) => i.data.style.color === parseHex(config.assets.wireframe[color]))
      .flatMap((i) => i.data.path.instructions);
  return { config, tree, renderer, draw, wire, steps };
}

describe('wireframe mode', () => {
  it.each(SPECIES)('draws outlines only, and the anchors as ever: %s', (species) => {
    const { renderer, wire } = make(species);
    expect(new Set(wire.context.instructions.map((i) => i.action))).toEqual(new Set(['stroke']));
    for (const child of renderer.view.children) {
      if (child.label === 'wireframe') continue;
      const empty = child instanceof Graphics ? child.context.instructions.length === 0 : (child as Container).children.length === 0;
      expect(empty, child.label).toBe(child.label !== 'anchors');
    }
  });

  it.each(SPECIES)('marks the very surfaces the climber stands on: %s', (species) => {
    const { config, tree, steps } = make(species);
    const collision = new CollisionSystem(tree, config.world.ground);
    const lines: { x: number; y: number }[][] = [];
    for (const { action, data } of steps('collision')) {
      const at = { x: data[0]!, y: data[1]! };
      if (action === 'moveTo') lines.push([at]);
      else lines[lines.length - 1]!.push(at);
    }
    const drawn = lines.filter((line) => line.length > 1); // Pixi also notes where the pen was left
    expect(drawn.length).toBe(tree.branches.length + 1); // and the swamp
    tree.branches.forEach((b, k) => {
      expect(drawn[k]!.length).toBe(b.points.length);
      for (const p of drawn[k]!) expect(collision.surfaceY(b.id, p.x)).toBeCloseTo(p.y, 6);
    });
    const { halfWidth } = config.world.ground;
    expect(drawn[tree.branches.length]).toEqual([{ x: -halfWidth, y: tree.groundY }, { x: halfWidth, y: tree.groundY }]);
  });

  it('has no swamp line on a chunk without ground', () => {
    const { tree, steps } = make('banyan', { ground: false });
    expect(steps('collision').filter((s) => s.action === 'moveTo' && s.data[0] === -createConfig().world.ground.halfWidth)).toEqual([]);
    expect(tree.branches.length).toBeGreaterThan(0);
  });

  it.each(SPECIES)('boxes every picture just where hybrid mode puts it: %s', (species) => {
    const { config, renderer, draw, steps } = make(species);
    const boxes = steps('picture').filter((s) => s.action === 'rect').map((s) => s.data.slice(0, 4).map((v) => v.toFixed(3)).join(' '));
    config.assets.renderMode = 'hybrid';
    draw();
    const placed = ['canopy-pictures', 'root-pictures', 'hollow-pictures'].flatMap((label) =>
      (renderer.view.getChildByLabel(label) as Container).children.map((sprite) => {
        const { left, top, width, height } = sprite.getBounds();
        return [left, top, width, height].map((v) => v.toFixed(3)).join(' ');
      }),
    );
    expect(placed.length).toBeGreaterThan(0);
    expect([...boxes].sort()).toEqual([...placed].sort());
  });

  it('shows how often the bark repeats', () => {
    const { config, tree, steps } = make('spiralFir');
    const { width, height } = config.assets.specs.species.trunk;
    const tileH = (config.assets.tree.trunkTile.spiralFir * height) / width;
    const across = steps('picture').filter((s) => s.action === 'lineTo');
    expect(across.length).toBe(Math.floor(tree.trunk[tree.trunk.length - 1]!.altitude / tileH) + 1);
    for (const { data } of across) expect(Math.abs((data[1]! / tileH) % 1)).toBeCloseTo(0, 6);
  });

  it('boxes nothing for parts a species has no picture slot for, but does for one biome\'s own', () => {
    const none = make('banyan', { mutate: (c) => Object.assign(c.assets.species.banyan, { trunk: null, canopy: null, aerialRoot: null }) });
    expect(none.steps('picture')).toEqual([]);
    const one = make('banyan', {
      mutate: (c) => {
        Object.assign(c.assets.species.banyan, { trunk: null, canopy: null, aerialRoot: null });
        c.assets.species.banyan.byBiome = { cloudSummit: { canopy: 'species/banyan/canopy-cloud-summit' } };
      },
    });
    expect(one.steps('picture').filter((s) => s.action === 'rect').length).toBeGreaterThan(0);
  });
});

describe('switching the render mode', () => {
  it.each(SPECIES)('there and back leaves nothing behind: %s', (species) => {
    const { config, renderer, draw, wire } = make(species);
    const count = () =>
      renderer.view.children.map((c) => [c.label, c instanceof Graphics ? c.context.instructions.length : (c as Container).children.length]);
    config.assets.renderMode = 'procedural';
    draw();
    const procedural = count();
    expect(wire.context.instructions).toEqual([]);
    config.assets.renderMode = 'hybrid';
    draw();
    const hybrid = count();
    expect(hybrid).not.toEqual(procedural);
    for (const mode of ['wireframe', 'hybrid', 'procedural', 'hybrid']) {
      config.assets.renderMode = mode;
      draw();
    }
    expect(count()).toEqual(hybrid);
    config.assets.renderMode = 'procedural';
    draw();
    expect(count()).toEqual(procedural);
  });
});
