import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { CloudSeaRenderer, cloudSeaSurface } from '../../src/rendering/CloudSeaRenderer';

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
