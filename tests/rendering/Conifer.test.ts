import { Texture, type Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { conifer, coniferTips, CONIFER_HEIGHT, CONIFER_WIDTHS, needlesOf, shapeFor } from '../../src/rendering/Conifer';
import { TreeRenderer } from '../../src/rendering/TreeRenderer';
import { BiomeManager } from '../../src/world/BiomeManager';
import { generateTree } from '../../src/world/TreeGenerator';

const SHAPES = CONIFER_WIDTHS.map((_, i) => i);

/** Opacity and lightness (0 to 1) of each pixel. */
function pixels(texture: Texture) {
  const { width, height } = texture.source;
  const data = texture.source.resource as Uint8Array;
  const at = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return { alpha: data[i + 3]! / 255, tone: data[i + 3]! ? data[i]! / data[i + 3]! : 0, channels: [...data.slice(i, i + 4)] };
  };
  return { width, height, at };
}

describe('one tier of a fir', () => {
  it.each(SHAPES)('spreads from a peak to a wide foot, inside its texture (shape %i)', (shape) => {
    const width = CONIFER_WIDTHS[shape]!;
    const needles = needlesOf(shape);
    const reach = (from: number, to: number) => Math.max(...needles.filter((n) => n.y1 >= from * CONIFER_HEIGHT && n.y1 < to * CONIFER_HEIGHT).map((n) => Math.abs(n.x1 - width / 2)));
    expect(reach(0.7, 1)).toBeGreaterThan(reach(0, 0.3) * 1.8);
    for (const { x0, y0, x1, y1 } of needles) {
      for (const x of [x0, x1]) expect(x > 0 && x < width).toBe(true);
      for (const y of [y0, y1]) expect(y > 0 && y < CONIFER_HEIGHT).toBe(true);
    }
    expect(needlesOf(shape)).toEqual(needles); // the same every time
  });

  it.each(SHAPES)('has light tips over dark hollows, and gaps toward its rim (shape %i)', (shape) => {
    const { width, height, at } = pixels(conifer(shape, 0.2, 0.5));
    const tones: number[] = [];
    let [rim, heart, rimCount, heartCount] = [0, 0, 0, 0];
    for (let y = Math.round(height * 0.55); y < height * 0.85; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const { alpha, tone } = at(x, y);
        const out = Math.abs(x / width - 0.5) * 2;
        if (out > 0.7) [rim, rimCount] = [rim + alpha, rimCount + 1];
        else if (out < 0.3) [heart, heartCount] = [heart + alpha, heartCount + 1];
        if (alpha > 0.6) tones.push(tone);
      }
    }
    tones.sort((a, b) => a - b);
    const share = (p: number) => tones[Math.floor(p * (tones.length - 1))]!;
    expect(share(0.9) - share(0.1)).toBeGreaterThan(0.2); // not one flat tone
    expect(heart / heartCount).toBeGreaterThan(0.75);
    expect(rim / rimCount).toBeLessThan((heart / heartCount) * 0.7);
  });

  it('is transparent all round, and no pixel is brighter than its opacity allows', () => {
    const { width, height, at } = pixels(conifer(0, 0.2, 0.5));
    for (let x = 0; x < width; x++) expect(at(x, 0).alpha + at(x, height - 1).alpha).toBe(0);
    for (let y = 0; y < height; y++) expect(at(0, y).alpha + at(width - 1, y).alpha).toBe(0);
    for (let y = 0; y < height; y += 7) for (let x = 0; x < width; x += 7) expect(Math.max(...at(x, y).channels)).toBe(at(x, y).channels[3]);
  });

  it('is flat only without shade, and drawn once for each look', () => {
    const { width, height, at } = pixels(conifer(1, 0.2, 0));
    for (let y = 0; y < height; y += 5) for (let x = 0; x < width; x += 5) if (at(x, y).alpha > 0.05) expect(at(x, y).tone).toBeGreaterThan(0.94);
    expect(conifer(1, 0.2, 0.5)).toBe(conifer(1, 0.21, 0.51));
    expect(conifer(1, 0.2, 0.5)).not.toBe(conifer(2, 0.2, 0.5));
    expect(conifer(1, 0.2, 0.5)).not.toBe(conifer(1, 0.2, 0.9));
  });

  it.each(SHAPES)('has a second texture with only the lit ends of its needles (shape %i)', (shape) => {
    const [body, tips] = [pixels(conifer(shape, 0.2, 0.5)), pixels(coniferTips(shape, 0.2))];
    expect([tips.width, tips.height]).toEqual([body.width, body.height]);
    let [lit, all] = [0, 0];
    for (let y = 0; y < body.height; y += 3) {
      for (let x = 0; x < body.width; x += 3) {
        const [needle, tip] = [body.at(x, y).alpha, tips.at(x, y).alpha];
        expect(tip).toBeLessThanOrEqual(needle + 0.01); // no light where there is no needle
        [lit, all] = [lit + tip, all + needle];
      }
    }
    expect(lit).toBeGreaterThan(all * 0.03);
    expect(lit).toBeLessThan(all * 0.35);
    expect(coniferTips(shape, 0.2)).toBe(coniferTips(shape, 0.21));
  });

  it('is chosen by how wide the tier is for its height', () => {
    const ratio = (shape: number) => CONIFER_WIDTHS[shape]! / CONIFER_HEIGHT;
    for (const shape of SHAPES) expect(shapeFor(ratio(shape))).toBe(shape);
    expect(shapeFor(50)).toBe(0);
    expect(shapeFor(0.01)).toBe(SHAPES.length - 1);
  });
});

describe('the crown of a spiral fir', () => {
  it('is one needle texture per tier and no flat colour, reaching as far as the tier', () => {
    const config = createConfig();
    config.world.archetype = 'spiralFir';
    const tree = generateTree(config.world);
    const biomes = new BiomeManager(config.biomes);
    const renderer = new TreeRenderer(config.render);
    renderer.draw(tree, (altitude) => biomes.sample(altitude).palette, config.world.ground);
    const crown = renderer.view.getChildByLabel('canopy') as Graphics;
    const textures = crown.context.instructions.map((i) => (i.data as { style: { texture: Texture } }).style.texture);
    expect(textures).toHaveLength(tree.decor.tiers.length);
    expect(textures).not.toContain(Texture.WHITE);
    // Its boughs end where the tier does; past that the texture is only its clear margin.
    const margin = Math.max(...tree.decor.tiers.map((t) => t.halfWidth)) * 0.12;
    const [left, right] = [Math.min(...tree.decor.tiers.map((t) => t.x - t.halfWidth)), Math.max(...tree.decor.tiers.map((t) => t.x + t.halfWidth))];
    expect(crown.bounds.minX).toBeLessThanOrEqual(left);
    expect(crown.bounds.minX).toBeGreaterThan(left - margin);
    expect(crown.bounds.maxX).toBeGreaterThanOrEqual(right);
    expect(crown.bounds.maxX).toBeLessThan(right + margin);
  });
});
