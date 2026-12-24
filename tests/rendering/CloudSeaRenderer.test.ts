import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import type { Container, Mesh } from 'pixi.js';
import { CloudSeaRenderer, cloudSeaSurface, seaBanks, seaCover } from '../../src/rendering/CloudSeaRenderer';
import { BiomeManager } from '../../src/world/BiomeManager';
import { rgb, step } from '../helpers/paint';

const style = () => createConfig().render.cloudSea;

describe('cloudSeaSurface', () => {
  it('rolls within waveHeight of the floor and moves with time', () => {
    const s = style();
    for (let x = -2000; x <= 2000; x += 37) {
      const y = cloudSeaSurface(x, -5000, 1.2, s);
      expect(Math.abs(y - -5000)).toBeLessThanOrEqual(s.waveHeight + 1e-9);
    }
    expect(cloudSeaSurface(100, -5000, 0, s)).not.toBeCloseTo(cloudSeaSurface(100, -5000, 0.7, s), 3);
  });

  it('is flat for a zero wave length or height from the DevPanel', () => {
    const s = { ...style(), waveLength: 0 };
    expect(cloudSeaSurface(55, -100, 1, s)).toBe(-100);
  });
});

describe('CloudSeaRenderer', () => {
  it('draws nothing while there is no cloud floor, and fills down to the view bottom when there is', () => {
    const view = new CloudSeaRenderer(style());
    const rect = { left: -800, right: 800, top: -6000, bottom: -4000 };
    view.render(null, rect, 0);
    expect(view.view.getLocalBounds().height).toBe(0);
    view.render(-4500, rect, 0);
    const b = view.view.getLocalBounds();
    expect(b.maxY).toBeGreaterThanOrEqual(rect.bottom - 1);
    expect(b.minY).toBeLessThan(-4400);
  });

  it('draws nothing when the floor is below the view', () => {
    const view = new CloudSeaRenderer(style());
    view.render(-1000, { left: -800, right: 800, top: -6000, bottom: -4000 }, 0);
    expect(view.view.getLocalBounds().height).toBe(0);
  });
});

describe('the foot of the trunk in the clouds', () => {
  const s = style();
  const FLOOR = -5000;

  it('is out of sight where the trunk is cut, wherever the waves are', () => {
    for (let time = 0; time < 30; time += 0.7) {
      for (let x = -1500; x <= 1500; x += 61) expect(seaCover(x, FLOOR, FLOOR, time, s), `x ${x}, ${time} s`).toBeGreaterThan(0.98);
    }
  });

  it('fades out over a long way instead of ending at a line', () => {
    const reach = seaBanks(s)[0]!.rise;
    expect(reach).toBeGreaterThan(150);
    let previous = seaCover(0, FLOOR - reach - 60, FLOOR, 3, s);
    expect(previous).toBe(0);
    for (let y = FLOOR - reach - 60; y <= FLOOR + 40; y += 2) {
      const cover = seaCover(0, y, FLOOR, 3, s);
      expect(cover).toBeGreaterThanOrEqual(previous);
      expect(cover - previous, `at ${y - FLOOR}`).toBeLessThan(0.05);
      previous = cover;
    }
  });

  it('takes the colour of the bark there: never the white block it used to be', () => {
    const { biomes } = createConfig();
    for (const altitude of [150, 3300, 5700, 8400]) {
      const palette = new BiomeManager(biomes).sample(altitude).palette;
      const view = new CloudSeaRenderer(s);
      view.render(FLOOR, { left: -800, right: 800, top: -6000, bottom: -4000 }, 0, palette);
      const near = ((view.view.getChildByLabel('cloud-banks') as Container).children as Mesh[]).at(-1)!;
      expect(near.alpha).toBeGreaterThan(0.98);
      expect(step(rgb(near.tint), rgb(palette.trunkShade)), `at ${altitude}`).toBeLessThan(40);
      expect(Math.max(...rgb(near.tint))).toBeLessThan(120);
    }
  });

  it('keeps its meshes from frame to frame, and frees them when the clouds are gone', () => {
    const view = new CloudSeaRenderer(s);
    const rect = { left: -800, right: 800, top: -6000, bottom: -4000 };
    const banks = view.view.getChildByLabel('cloud-banks') as Container;
    view.render(FLOOR, rect, 0);
    const first = [...banks.children];
    view.render(FLOOR, { ...rect, left: -700, right: 900 }, 0.5);
    expect([...banks.children]).toEqual(first);
    view.render(null, rect, 1);
    expect(banks.children.length).toBe(0);
    expect(first.every((m) => m.destroyed)).toBe(true);
  });
});
