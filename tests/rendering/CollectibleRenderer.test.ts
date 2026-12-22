import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { CollectibleRenderer } from '../../src/rendering/CollectibleRenderer';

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

describe('CollectibleRenderer sparks without a summit', () => {
  it('still draws a pickup burst when there is no summit beacon', () => {
    const { view } = make();
    view.burst(10, -20);
    view.render([], () => false, null, 0.1);
    expect((view.view.getChildByLabel('seed-bursts') as Graphics | null)?.bounds.width ?? view.view.getLocalBounds().width).toBeGreaterThan(0);
  });
});
