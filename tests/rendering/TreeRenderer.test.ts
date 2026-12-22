import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId } from '../../src/config';
import { parseHex } from '../../src/core/Color';
import { anchorSize, TreeRenderer, tintPalette, type TreePalette } from '../../src/rendering/TreeRenderer';
import { generateChunk } from '../../src/world/EndlessWorld';
import { BiomeManager } from '../../src/world/BiomeManager';
import { generateTree } from '../../src/world/TreeGenerator';

function drawn(id: ArchetypeId) {
  const config = createConfig();
  config.world.archetype = id;
  const tree = generateTree(config.world);
  const biomes = new BiomeManager(config.biomes);
  const renderer = new TreeRenderer(config.render);
  renderer.draw(tree, (altitude) => biomes.sample(altitude).palette, config.world.ground);
  const width = (label: string) => (renderer.view.getChildByLabel(label) as Graphics).bounds.width;
  return { width };
}

describe('tintPalette', () => {
  const palette = new BiomeManager(createConfig().biomes).sample(0).palette as TreePalette;
  const silver = parseHex('#dde6ea');

  it('leaves the palette alone at 0', () => {
    expect(tintPalette(palette, silver, 0)).toEqual(palette);
  });

  it('turns only the bark and branch colours to the tint at 1', () => {
    const t = tintPalette(palette, silver, 1);
    for (const key of ['trunk', 'trunkShade', 'trunkHighlight', 'bark', 'branch', 'branchShade'] as const) expect(t[key], key).toBe(silver);
    expect(t.anchor).toBe(palette.anchor);
    expect(t.background).toBe(palette.background);
  });
});

describe('anchor size', () => {
  const style = createConfig().render.anchor;

  it('keeps the world size when zoomed in, and a minimum screen size when zoomed far out', () => {
    expect(anchorSize(style, 1)).toEqual({ radius: style.radius, ringRadius: style.ringRadius, ringWidth: style.ringWidth });
    const far = anchorSize(style, 0.15);
    expect(far.radius * 0.15).toBeCloseTo(style.minScreenRadius, 9);
    expect(far.ringRadius * 0.15).toBeCloseTo(style.minScreenRing, 9);
    expect(far.ringWidth * 0.15).toBeCloseTo(style.minScreenRingWidth, 9);
  });

  it('redraws the anchors bigger when the camera zooms out', () => {
    const config = createConfig();
    const tree = generateTree(config.world);
    const biomes = new BiomeManager(config.biomes);
    const renderer = new TreeRenderer(config.render);
    renderer.draw(tree, (altitude) => biomes.sample(altitude).palette, config.world.ground);
    const anchors = renderer.view.getChildByLabel('anchors') as Graphics;
    const near = anchors.bounds.width;
    renderer.setZoom(0.15);
    expect(anchors.bounds.width).toBeGreaterThan(near + 50);
    renderer.setZoom(1);
    expect(anchors.bounds.width).toBeCloseTo(near, 6);
    renderer.setZoom(Number.NaN); // a bad value is ignored, not drawn
    expect(anchors.bounds.width).toBeCloseTo(near, 6);
  });

  it('leaves out the dots of special anchors, which SpecialAnchorRenderer draws instead', () => {
    const config = createConfig();
    const tree = generateTree(config.world);
    const biomes = new BiomeManager(config.biomes);
    const renderer = new TreeRenderer(config.render);
    renderer.draw(tree, (altitude) => biomes.sample(altitude).palette, config.world.ground);
    const anchors = renderer.view.getChildByLabel('anchors') as Graphics;
    const all = anchors.bounds.width;
    renderer.setHiddenAnchors(new Set(tree.anchors.map((a) => a.id)));
    expect(anchors.bounds.width).toBe(0);
    renderer.setHiddenAnchors(new Set());
    expect(anchors.bounds.width).toBeCloseTo(all, 6);
  });

  it('uses a zoom set before the first draw', () => {
    const config = createConfig();
    const tree = generateTree(config.world);
    const biomes = new BiomeManager(config.biomes);
    const paletteAt = (altitude: number) => biomes.sample(altitude).palette;
    const near = new TreeRenderer(config.render);
    near.draw(tree, paletteAt, config.world.ground);
    const far = new TreeRenderer(config.render);
    far.setZoom(0.15);
    far.draw(tree, paletteAt, config.world.ground);
    const width = (r: TreeRenderer) => (r.view.getChildByLabel('anchors') as Graphics).bounds.width;
    expect(width(far)).toBeGreaterThan(width(near) + 50);
  });
});

describe('TreeRenderer endless chunks', () => {
  it('draws the twigs out to tip anchors whose ids are not array indices (a stacked chunk)', () => {
    const config = createConfig();
    config.world.archetype = 'banyan'; // chunk 1 is then a spiral fir, whose tip anchors sit past its tips
    const first = generateChunk(config.world, 0, null);
    const second = generateChunk(config.world, 1, first); // ids offset by CHUNK_ID_STRIDE
    expect(second.archetype).toBe('spiralFir');
    const biomes = new BiomeManager(config.biomes);
    const renderer = new TreeRenderer(config.render);
    renderer.draw(second, (altitude) => biomes.sample(altitude).palette, config.world.ground, { ground: false });
    const twigs = renderer.view.getChildByLabel('twigs') as Graphics;
    expect(twigs.bounds.width).toBeGreaterThan(0);
  });

  it('leaves the swamp out of a chunk drawn without ground', () => {
    const config = createConfig();
    const tree = generateTree(config.world);
    const biomes = new BiomeManager(config.biomes);
    const paletteAt = (altitude: number) => biomes.sample(altitude).palette;
    const renderer = new TreeRenderer(config.render);
    renderer.draw(tree, paletteAt, config.world.ground, { ground: false });
    expect((renderer.view.getChildByLabel('ground') as Graphics).bounds.width).toBe(0);
    renderer.draw(tree, paletteAt, config.world.ground);
    expect((renderer.view.getChildByLabel('ground') as Graphics).bounds.width).toBeGreaterThan(0);
  });
});

describe('TreeRenderer archetype decor', () => {
  it('banyan: canopy clumps and aerial roots, no twigs or hollows', () => {
    const { width } = drawn('banyan');
    expect(width('canopy')).toBeGreaterThan(0);
    expect(width('aerial-roots')).toBeGreaterThan(0);
    expect(width('twigs')).toBe(0);
    expect(width('hollows')).toBe(0);
  });

  it('spiral fir: needle tiers and twigs out to the anchors past its tips, no roots or hollows', () => {
    const { width } = drawn('spiralFir');
    expect(width('canopy')).toBeGreaterThan(0);
    expect(width('twigs')).toBeGreaterThan(0);
    expect(width('aerial-roots')).toBe(0);
    expect(width('hollows')).toBe(0);
  });

  it('draws the crossbars on their own layer in front of the trunk', () => {
    for (const id of ['banyan', 'spiralFir', 'windHollow'] as const) expect(drawn(id).width('crossbars'), id).toBeGreaterThan(0);
  });

  it('wind hollow: glowing hollows only', () => {
    const { width } = drawn('windHollow');
    expect(width('hollows')).toBeGreaterThan(0);
    expect(width('canopy')).toBe(0);
    expect(width('aerial-roots')).toBe(0);
    expect(width('twigs')).toBe(0);
  });
});
