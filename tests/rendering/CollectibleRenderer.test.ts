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
