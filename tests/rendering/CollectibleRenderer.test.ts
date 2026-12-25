import { Texture, type Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { parseHex } from '../../src/core/Color';
import { CollectibleRenderer } from '../../src/rendering/CollectibleRenderer';
import { paintAt, type Rgb } from '../helpers/paint';

function make() {
  const style = createConfig().render;
  return { view: new CollectibleRenderer(style.seedView, style.summitBeacon), style };
}

describe('CollectibleRenderer bursts', () => {
  it('spawns burstCount sparks that fly out and expire after burstTime', () => {
    const { view, style } = make();
    view.burst(100, -200);
    expect(view.sparks).toHaveLength(style.seedView.burstCount);
    view.step(0.1);
    for (const s of view.sparks) expect(Math.hypot(s.x - 100, s.y + 200)).toBeGreaterThan(0);
    view.step(style.seedView.burstTime);
    expect(view.sparks).toHaveLength(0);
  });

  it('gives the sparks the colour of what was picked up, or the seeds\' own', () => {
    const { view, style } = make();
    view.burst(0, 0);
    expect(new Set(view.sparks.map((s) => s.color))).toEqual(new Set([parseHex(style.seedView.color)]));
    view.reset();
    view.burst(0, 0, '#e8425a');
    expect(new Set(view.sparks.map((s) => s.color))).toEqual(new Set([0xe8425a]));
  });

  it('does not move sparks while time is frozen', () => {
    const { view } = make();
    view.burst(0, 0);
    view.step(0.05);
    const before = view.sparks.map((s) => ({ ...s }));
    view.step(0);
    expect(view.sparks).toEqual(before);
  });

  it('reset() clears every spark', () => {
    const { view } = make();
    view.burst(0, 0);
    view.reset();
    expect(view.sparks).toHaveLength(0);
  });
});

describe('CollectibleRenderer without a summit (endless mode)', () => {
  it('draws the seeds and no summit beacon when there is no summit', () => {
    const { view } = make();
    const spot = { id: 1, x: 40, y: -300, altitude: 300, kind: 'perch' as const, branchId: 0 };
    view.render([spot], () => false, null, 0.5);
    const beacon = view.view.getChildByLabel('summit-beacon') as Graphics;
    expect(beacon.bounds.width).toBe(0);
    view.render([spot], () => false, { x: 0, y: -900 }, 0.5);
    expect(beacon.bounds.width).toBeGreaterThan(0);
  });
});

describe('the light over the summit', () => {
  it('is a soft beam that fades out to its sides and its top, not a flat shape', () => {
    const { view, style } = make();
    view.render([], () => false, { x: 0, y: 0 }, 0);
    const beam = view.view.getChildByLabel('summit-beacon') as Graphics;
    const fills = beam.context.instructions.filter((i) => i.action === 'fill').map((i) => (i.data as { style: { texture: Texture } }).style.texture);
    expect(fills.length).toBeGreaterThan(0);
    expect(fills).not.toContain(Texture.WHITE);
    const dark: Rgb = [0, 0, 0];
    const { width, height } = style.summitBeacon;
    const at = (x: number, up: number) => paintAt(beam, x, -up, dark)[0];
    expect(at(0, height * 0.2)).toBeGreaterThan(20);
    expect(at(0, height * 0.9)).toBeLessThan(at(0, height * 0.2) * 0.4);
    expect(at(width * 0.49, height * 0.2)).toBeLessThan(at(0, height * 0.2) * 0.2);
  });
});

describe('CollectibleRenderer sparks without a summit', () => {
  it('still draws a pickup burst when there is no summit beacon', () => {
    const { view } = make();
    view.burst(10, -20);
    view.render([], () => false, null, 0.1);
    expect((view.view.getChildByLabel('seed-bursts') as Graphics | null)?.bounds.width ?? view.view.getLocalBounds().width).toBeGreaterThan(0);
  });
});
