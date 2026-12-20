import { describe, expect, it } from 'vitest';
import type { Container, Graphics, GraphicsContext } from 'pixi.js';
import { createConfig } from '../../src/config';
import { ParallaxBackground } from '../../src/rendering/ParallaxBackground';
import { BiomeManager } from '../../src/world/BiomeManager';

/** Silhouette tiles in draw order (depth-first, back to front). */
function tiles(root: Container): Graphics[] {
  const out: Graphics[] = [];
  const walk = (node: Container) => {
    for (const child of node.children as Container[]) {
      if (child.children.length > 0) walk(child);
      else if ('context' in child) out.push(child as unknown as Graphics);
    }
  };
  walk(root);
  return out;
}

function make(seed = 3) {
  const config = createConfig();
  const sample = new BiomeManager(config.biomes).sample(0);
  const bg = new ParallaxBackground(config.render, seed);
  const silhouettes = bg.view.getChildByLabel('silhouettes') as Container;
  return { config, sample, bg, silhouettes };
}

describe('ParallaxBackground', () => {
  it('keeps each layer contiguous in draw order after the screen grows', () => {
    const { sample, bg, silhouettes } = make();
    bg.render(1280, 720, 0, 0, sample, 0);
    bg.render(2560, 1440, 0, 0, sample, 0);
    const seen: GraphicsContext[] = [];
    for (const tile of tiles(silhouettes)) {
      const last = seen[seen.length - 1];
      if (tile.context === last) continue;
      expect(seen).not.toContain(tile.context); // a layer came back: it is drawn over a nearer one
      seen.push(tile.context);
    }
    expect(seen.length).toBe(5);
  });

  it('keeps the tile count bounded when the tile size is dragged to almost nothing', () => {
    const { config, sample, bg, silhouettes } = make();
    config.render.parallax.tileWidth = 1;
    config.render.parallax.tileHeight = 1;
    bg.rebuild();
    bg.render(60, 60, 0, 0, sample, 0);
    expect(tiles(silhouettes).length).toBeLessThanOrEqual(5 * 9);
  });

  it('draws different silhouettes after rebuilding with a new seed', () => {
    const { sample, bg, silhouettes } = make(3);
    bg.render(1280, 720, 0, 0, sample, 0);
    const before = tiles(silhouettes)[0]!.context.bounds.x;
    bg.rebuild(99);
    bg.render(1280, 720, 0, 0, sample, 0);
    expect(tiles(silhouettes)[0]!.context.bounds.x).not.toBe(before);
  });
});
