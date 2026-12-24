import { TextureSource, type Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { TreeStack } from '../../src/rendering/TreeStack';
import { BiomeManager } from '../../src/world/BiomeManager';
import { generateChunk } from '../../src/world/EndlessWorld';
import type { TreeData } from '../../src/world/TreeGenerator';

function setup(n: number) {
  const config = createConfig();
  const trees: TreeData[] = [];
  for (let k = 0; k < n; k++) trees.push(generateChunk(config.world, k, trees[k - 1] ?? null));
  const biomes = new BiomeManager(config.biomes);
  const paletteAt = (altitude: number) => biomes.sample(altitude).palette;
  return { config, chunks: trees.map((tree, index) => ({ index, tree })), paletteAt, stack: new TreeStack(config.render) };
}

const grounds = (stack: TreeStack) =>
  stack.view.children.map((c) => ((c as unknown as { getChildByLabel(l: string): Graphics }).getChildByLabel('ground')).bounds.width > 0);

describe('TreeStack', () => {
  it('draws each chunk once, bottom first, with the swamp only under chunk 0', () => {
    const { config, chunks, paletteAt, stack } = setup(3);
    stack.sync(chunks.slice(0, 2), paletteAt, config.world.ground);
    expect(stack.indices).toEqual([0, 1]);
    expect(grounds(stack)).toEqual([true, false]);
    const first = stack.view.children[0];
    stack.sync(chunks, paletteAt, config.world.ground);
    expect(stack.indices).toEqual([0, 1, 2]);
    expect(stack.view.children[0]).toBe(first); // kept, not redrawn
  });

  it('makes no texture when a new species arrives in the middle of a climb: that would drop frames', () => {
    const { config, chunks, paletteAt, stack } = setup(3);
    expect(new Set(chunks.map((c) => c.tree.archetype)).size).toBeGreaterThan(1);
    Object.assign(config.render.treeDecor, { needleShade: 0.9, leafSoftness: 0.7 }); // looks no other test has made yet
    const made = () => new TextureSource().uid; // each new source takes the next number
    stack.redraw(chunks.slice(0, 1), paletteAt, config.world.ground);
    const before = made();
    stack.sync(chunks, paletteAt, config.world.ground);
    expect(made() - before - 1).toBe(0);
  });

  it('destroys a recycled chunk', () => {
    const { config, chunks, paletteAt, stack } = setup(3);
    stack.sync(chunks, paletteAt, config.world.ground);
    const dropped = stack.view.children[0]!;
    stack.sync(chunks.slice(1), paletteAt, config.world.ground);
    expect(stack.indices).toEqual([1, 2]);
    expect(dropped.destroyed).toBe(true);
  });

  it('redraw replaces a chunk with a new tree under the same index (classic regenerate)', () => {
    const { config, chunks, paletteAt, stack } = setup(1);
    stack.sync(chunks, paletteAt, config.world.ground);
    const other = { index: 0, tree: generateChunk({ ...config.world, seed: 99 }, 0, null) };
    stack.redraw([other], paletteAt, config.world.ground);
    expect(stack.indices).toEqual([0]);
    expect(stack.treeOf(0)).toBe(other.tree);
  });

  it('hands zoom, hidden anchors and anchor visibility to every chunk, also ones drawn later', () => {
    const { config, chunks, paletteAt, stack } = setup(2);
    stack.sync(chunks.slice(0, 1), paletteAt, config.world.ground);
    const anchorWidth = (i: number) => (stack.view.children[i] as unknown as { getChildByLabel(l: string): Graphics }).getChildByLabel('anchors').bounds.width;
    const near = anchorWidth(0);
    stack.setZoom(0.15); // anchors keep a minimum screen size: drawn bigger
    expect(anchorWidth(0)).toBeGreaterThan(near);
    stack.setHiddenAnchors(new Set(chunks[1]!.tree.anchors.map((a) => a.id)));
    stack.showAnchors = false;
    stack.sync(chunks, paletteAt, config.world.ground); // chunk 1 arrives after all three were set
    const anchorLayer = (i: number) => (stack.view.children[i] as unknown as { getChildByLabel(l: string): Graphics }).getChildByLabel('anchors');
    expect(anchorLayer(1).visible).toBe(false);
    stack.showAnchors = true;
    expect(anchorLayer(0).visible).toBe(true);
    expect(anchorLayer(1).bounds.width).toBe(0); // all of chunk 1's anchors hidden
    expect(anchorLayer(0).bounds.width).toBeGreaterThan(0);
  });
});
