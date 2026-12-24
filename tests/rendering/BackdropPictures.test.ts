import type { Container, Texture, TilingSprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig, type BiomeId } from '../../src/config';
import { lerpColor } from '../../src/core/Color';
import { SeededRandom } from '../../src/core/SeededRandom';
import { ParallaxBackground } from '../../src/rendering/ParallaxBackground';
import { BiomeManager } from '../../src/world/BiomeManager';
import type { SpeciesShare } from '../../src/world/EndlessWorld';
import { contrastRatio, multiplyColor } from '../helpers/contrast';
import { picture, pictureSource } from '../helpers/pictures';

const W = 1280;
const H = 720;

function make(ready: Record<string, Texture> = {}) {
  const config = createConfig();
  const pictures = pictureSource(config.assets, ready);
  const bg = new ParallaxBackground(config.render, 3, pictures);
  const biomes = new BiomeManager(config.biomes);
  const at = (label: string) => bg.view.getChildByLabel(label, true) as Container;
  const shown = (label: string) => (at(label).children as TilingSprite[]).filter((s) => s.visible);
  const render = (altitude: number, o: { w?: number; h?: number; x?: number; time?: number; species?: SpeciesShare[] } = {}) =>
    bg.render(o.w ?? W, o.h ?? H, o.x ?? 0, altitude, biomes.sample(altitude), o.time ?? 0, o.species);
  /** Drawn silhouettes still on show: the depth of each layer (0 far to 1 near) and its opacity. */
  const silhouettes = () => at('silhouettes').children.filter((c) => c.label.startsWith('silhouette-layer')).map((c) => (c.visible ? c.alpha : 0));
  return { config, pictures, bg, biomes, at, shown, render, silhouettes };
}

/** Where a tiled picture's top and bottom edges are on the screen. */
function edges(sprite: TilingSprite): { top: number; bottom: number } {
  const top = sprite.y + sprite.tilePosition.y;
  return { top, bottom: top + sprite.texture.height * sprite.tileScale.y };
}

/** Altitudes well inside each biome, and on the edge between the first two. */
const inside: Record<BiomeId, number> = { rootSwamp: 800, amberFalls: 3300, mistSpruce: 5700, cloudSummit: 8400 };
const EDGE = createConfig().biomes.biomes[1]!.fromAltitude;

describe('ParallaxBackground without pictures', () => {
  it('draws all its silhouettes, no picture and no veil, whatever the render mode allows', () => {
    const { render, silhouettes, shown, at } = make();
    render(inside.rootSwamp);
    expect(silhouettes()).toEqual([1, 1, 1, 1, 1]);
    for (const layer of ['far-pictures', 'mid-pictures', 'species-pictures', 'atmosphere-pictures']) expect(shown(layer), layer).toEqual([]);
    expect(at('picture-veil').visible).toBe(false);
  });
});

describe('biome pictures', () => {
  it('stand in for the silhouettes at their depth, and only for those', () => {
    const far = picture();
    const mid = picture();
    const { pictures, render, silhouettes, shown } = make({ 'rootSwamp.far': far });
    render(inside.rootSwamp);
    expect(shown('far-pictures').map((s) => s.texture)).toEqual([far]);
    expect(silhouettes()).toEqual([0, 0, 1, 1, 1]);
    pictures.ready['rootSwamp.mid'] = mid; // arrives later: the background is drawn every frame
    render(inside.rootSwamp);
    expect(shown('mid-pictures').map((s) => s.texture)).toEqual([mid]);
    expect(silhouettes()).toEqual([0, 0, 0, 0, 0]);
    delete pictures.ready['rootSwamp.far'];
    render(inside.rootSwamp);
    expect(shown('far-pictures')).toEqual([]);
    expect(silhouettes()).toEqual([1, 1, 0, 0, 0]);
  });

  it.each([1, 2, 3, 4, 5, 6, 7])('leave none of %i layers of flat silhouettes in front of painted ones', (layers) => {
    const { bg, config, render, silhouettes } = make({ 'rootSwamp.far': picture(), 'rootSwamp.mid': picture() });
    config.render.parallax.layers = layers;
    bg.rebuild();
    render(inside.rootSwamp);
    expect(silhouettes()).toEqual(Array(layers).fill(0));
  });

  it('are ordered by depth, the species theme in front', () => {
    const { bg, at } = make();
    expect(at('silhouettes').children.map((c) => c.label)).toEqual([
      'silhouette-layer-0', 'silhouette-layer-1', 'far-pictures',
      'silhouette-layer-2', 'silhouette-layer-3', 'silhouette-layer-4', 'mid-pictures',
      'species-pictures',
    ]);
    expect(bg.view.children.map((c) => c.label)).toEqual(['sky', 'silhouettes', 'atmosphere-pictures', 'picture-veil', 'god-rays']);
  });

  it('lie in front of a silhouette at their very depth, which would pop out from under them otherwise', () => {
    const { bg, config, at } = make();
    config.render.parallax.layers = 6;
    expect(config.assets.background.far.toDepth).toBe(2 / 5); // where the third of six is
    bg.rebuild();
    const order = at('silhouettes').children.map((c) => c.label);
    expect(order.indexOf('silhouette-layer-2')).toBeLessThan(order.indexOf('far-pictures'));
    expect(order.indexOf('silhouette-layer-3')).toBeGreaterThan(order.indexOf('far-pictures'));
  });

  it('crossfade at a biome edge: into each other, or into the silhouettes where the next has none', () => {
    const { pictures, render, silhouettes, shown } = make({ 'rootSwamp.far': picture(), 'rootSwamp.mid': picture() });
    render(EDGE + 200); // amber falls has no pictures: its share is drawn
    const amber = 0.5 + 200 / createConfig().biomes.blendHeight;
    expect(shown('far-pictures')[0]!.alpha).toBeCloseTo(1 - amber, 9);
    expect(silhouettes().slice(0, 2)).toEqual([1, 1]); // whole, under the fading opaque picture
    expect(silhouettes()[2]).toBeCloseTo(amber, 9);

    pictures.ready['amberFalls.far'] = picture();
    render(EDGE + 200);
    const [lower, upper] = shown('far-pictures');
    expect(lower!.alpha).toBeCloseTo(1, 9); // opaque pictures: the upper one fades in over the lower
    expect(upper!.alpha).toBeCloseTo(amber, 9);
    expect(silhouettes().slice(0, 2)).toEqual([0, 0]);
  });

  it.each([[320, 480], [1280, 720], [1920, 1080], [3440, 1440], [2160, 3840]])('never show their top or bottom edge on a %i x %i screen', (w, h) => {
    const { render, shown } = make(
      Object.fromEntries(Object.keys(inside).flatMap((id) => [[`${id}.far`, picture(2048, 1536)], [`${id}.mid`, picture(300, 90)], [`${id}.atmosphere`, picture(64, 512)]])),
    );
    for (let altitude = 0; altitude <= 10200; altitude += 60) {
      render(altitude, { w, h, x: altitude * 3 });
      for (const layer of ['far-pictures', 'mid-pictures', 'atmosphere-pictures']) {
        for (const sprite of shown(layer)) {
          // Within half of one of its own pixels from an edge, a picture blends into its other end.
          const blend = Math.max(sprite.tileScale.y, 1) / 2;
          const { top, bottom } = edges(sprite);
          expect(top, `${layer} at ${altitude}`).toBeLessThan(-blend);
          expect(bottom, `${layer} at ${altitude}`).toBeGreaterThan(h + blend);
          expect([sprite.width, sprite.height]).toEqual([w, h]);
        }
      }
    }
  });

  it('scroll with the camera by their own factor, the far one slower than the mid one', () => {
    const { config, render, shown } = make({ 'mistSpruce.far': picture(500, 400), 'mistSpruce.mid': picture(500, 400) });
    const { far, mid } = config.assets.background;
    const where = (layer: string, altitude: number, x = 0) => {
      render(altitude, { x });
      return { ...shown(layer)[0]!.tilePosition } as { _x: number; _y: number };
    };
    for (const [layer, factor] of [['far-pictures', far.factor], ['mid-pictures', mid.factor]] as const) {
      expect(where(layer, inside.mistSpruce + 100)._y - where(layer, inside.mistSpruce)._y, layer).toBeCloseTo(100 * factor, 6);
      expect(where(layer, inside.mistSpruce, 100)._x - where(layer, inside.mistSpruce)._x, layer).toBeCloseTo(-100 * factor, 6);
    }
    expect(far.factor).toBeLessThan(mid.factor);
  });
});

describe('the seam of a far picture, where its right side meets its left', () => {
  const covers = (m: ReturnType<typeof make>) => ((m.at('seam-covers')?.children ?? []) as Container[]).filter((c) => c.visible);

  it.each([[1280, 720], [1920, 1080], [3440, 1440]])('is always behind a trunk on a %i x %i screen', (w, h) => {
    const m = make({ 'rootSwamp.far': picture(2048, 1536) });
    let seen = 0;
    for (let x = -9000; x <= 9000; x += 450) {
      m.render(inside.rootSwamp, { w, h, x });
      const [far] = m.shown('far-pictures');
      const period = far!.texture.width * far!.tileScale.x;
      const seams = Array.from({ length: 9 }, (_, k) => far!.tilePosition.x + (k - 4) * period).filter((s) => s >= 0 && s <= w);
      for (const seam of seams) {
        seen++;
        const cover = covers(m).find((c) => Math.abs(c.x - seam) < 1e-6);
        expect(cover, `seam at ${seam}, camera at ${x}`).toBeDefined();
        const { left, right, top, bottom } = cover!.getBounds();
        expect(right - left).toBeGreaterThanOrEqual(m.config.assets.background.seamCover);
        expect(top <= 0 && bottom >= h).toBe(true);
      }
    }
    expect(seen).toBeGreaterThan(10);
  });

  it('needs no trunk without a picture, nor with the slider at 0', () => {
    const m = make({ 'rootSwamp.far': picture(2048, 1536) });
    m.render(inside.rootSwamp, { w: 3440 });
    expect(covers(m).length).toBeGreaterThan(0);
    m.config.assets.background.seamCover = 0;
    m.render(inside.rootSwamp, { w: 3440 });
    expect(covers(m)).toEqual([]);
    m.config.assets.background.seamCover = 120;
    delete m.pictures.ready['rootSwamp.far'];
    m.render(inside.rootSwamp, { w: 3440 });
    expect(covers(m)).toEqual([]);
  });

  it('stays covered when a mid picture takes the place of the silhouettes: the trunk stands between the two', () => {
    const m = make({ 'rootSwamp.far': picture(2048, 1536), 'rootSwamp.mid': picture() });
    m.render(inside.rootSwamp, { w: 3440 });
    expect(covers(m).length).toBeGreaterThan(0);
    for (let node: Container | null = covers(m)[0]!; node; node = node.parent) expect(node.visible && node.alpha === 1, node.label).toBe(true);
    const order = m.at('silhouettes').children.map((c) => c.label);
    expect(order.indexOf('seam-covers')).toBe(order.indexOf('far-pictures') + 1);
    expect(order.indexOf('mid-pictures')).toBeGreaterThan(order.indexOf('seam-covers'));
    m.bg.rebuild(9); // a slider moved
    m.render(inside.rootSwamp, { w: 3440 });
    expect(m.at('silhouettes').children.map((c) => c.label)).toEqual(order);
  });

  it('gets a trunk that fades with its picture at a biome edge', () => {
    const m = make({ 'rootSwamp.far': picture(2048, 1536) });
    m.render(EDGE + 200, { w: 3440 });
    const share = m.shown('far-pictures')[0]!.alpha;
    expect(share).toBeLessThan(1);
    for (const cover of covers(m)) expect(cover.alpha).toBeCloseTo(share, 9);
    expect(covers(m).length).toBeGreaterThan(0);
  });
});

describe('the atmosphere picture', () => {
  it('covers the screen in front of the background layers and drifts on its own', () => {
    const { config, render, shown } = make({ 'rootSwamp.atmosphere': picture(400, 200) });
    render(inside.rootSwamp, { time: 0 });
    const [mist] = shown('atmosphere-pictures');
    expect(mist!.alpha).toBeCloseTo(config.assets.background.atmosphere.alpha, 9);
    const x = mist!.tilePosition.x;
    render(inside.rootSwamp, { time: 2 });
    expect(mist!.tilePosition.x - x).toBeCloseTo(2 * config.assets.background.atmosphere.driftSpeed, 6);
  });
});

describe('the species picture', () => {
  it('lies over the drawn background in its biome colours, tiled both ways, by the share of its species', () => {
    const { config, biomes, render, shown, silhouettes } = make({ 'banyan.far': picture(100, 200), 'spiralFir.far': picture(100, 200) });
    render(inside.amberFalls, { species: [{ id: 'banyan', weight: 0.25 }, { id: 'spiralFir', weight: 0.75 }] });
    const [banyan, fir] = shown('species-pictures');
    const { alpha, tile } = config.assets.background.species;
    expect(banyan!.alpha).toBeCloseTo(0.25 * alpha, 9);
    expect(fir!.alpha).toBeCloseTo(0.75 * alpha, 9);
    expect(banyan!.tileScale.x).toBeCloseTo(tile / 100, 9);
    expect(banyan!.tileScale.y).toBe(banyan!.tileScale.x);
    expect(silhouettes()).toEqual([1, 1, 1, 1, 1]);
    const { nearSilhouette, background } = biomes.sample(inside.amberFalls).palette;
    // Light grey in the picture turns into about the colour of the silhouettes at its depth.
    expect(contrastRatio(banyan!.tint, nearSilhouette)).toBeLessThan(1.5);
    expect(contrastRatio(banyan!.tint, background)).toBeLessThan(1.5);
  });

  it("uses the biome's own version where a species has one", () => {
    const own = picture();
    const { render, shown } = make({ 'banyan.far': picture(), 'banyan.far.cloudSummit': own });
    render(inside.cloudSummit, { species: [{ id: 'banyan', weight: 1 }] });
    expect(shown('species-pictures').map((s) => s.texture)).toEqual([own]);
  });
});

describe("a species picture with a biome's own version", () => {
  const species: SpeciesShare[] = [{ id: 'banyan', weight: 1 }];
  const amber = 0.5 + 200 / createConfig().biomes.blendHeight;

  it('fades from the usual one into it at the biome edge', () => {
    const usual = picture();
    const own = picture();
    const { config, render, shown } = make({ 'banyan.far': usual, 'banyan.far.amberFalls': own });
    render(EDGE + 200, { species });
    const { alpha } = config.assets.background.species;
    const shares = new Map(shown('species-pictures').map((s) => [s.texture, s.alpha / alpha]));
    expect(shares.get(usual)).toBeCloseTo(1 - amber, 9);
    expect(shares.get(own)).toBeCloseTo(amber, 9);
  });

  it('stays one whole picture across an edge between biomes that share it', () => {
    const { config, render, shown } = make({ 'banyan.far': picture() });
    render(EDGE + 200, { species });
    expect(shown('species-pictures').map((s) => s.alpha)).toEqual([expect.closeTo(config.assets.background.species.alpha, 9)]);
  });
});

describe('render modes', () => {
  const ALL = { 'rootSwamp.far': picture(), 'rootSwamp.mid': picture(), 'rootSwamp.atmosphere': picture(), 'banyan.far': picture() };
  const species: SpeciesShare[] = [{ id: 'banyan', weight: 1 }];

  it('procedural puts every silhouette back and hides every picture at once', () => {
    const { config, render, silhouettes, shown, at } = make(ALL);
    render(inside.rootSwamp, { species });
    expect(silhouettes()).toEqual([0, 0, 0, 0, 0]);
    config.assets.renderMode = 'procedural';
    render(inside.rootSwamp, { species });
    expect(silhouettes()).toEqual([1, 1, 1, 1, 1]);
    for (const layer of ['far-pictures', 'mid-pictures', 'species-pictures', 'atmosphere-pictures']) expect(shown(layer), layer).toEqual([]);
    expect(at('picture-veil').visible).toBe(false);
    expect(at('god-rays').visible).toBe(true);
  });

  it('wireframe leaves only the flat sky behind the outlines', () => {
    const { bg, config, render } = make(ALL);
    config.assets.renderMode = 'wireframe';
    render(inside.rootSwamp, { species });
    const inView = bg.view.children.filter((c) => c.visible && (c.label === 'sky' || c.children.some((child) => child.visible)));
    expect(inView.map((c) => c.label)).toEqual(['sky']);
    expect(bg.view.getChildByLabel('god-rays')!.visible).toBe(false);
  });
});

describe('readability over any picture', () => {
  it.each(Object.keys(inside) as BiomeId[])('keeps the anchors at 3:1 or better in %s, even over plain white', (biome) => {
    const { config, biomes, render, shown, at } = make({ [`${biome}.far`]: picture(), [`${biome}.mid`]: picture(), [`${biome}.atmosphere`]: picture() });
    render(inside[biome]);
    const palette = biomes.sample(inside[biome]).palette;
    const veil = at('picture-veil');
    expect(veil.visible).toBe(true);
    const rng = new SeededRandom(7);
    const colors = [0xffffff, 0x000000, 0xff0000, 0x00ff00, 0x0000ff, 0xffff00, ...Array.from({ length: 200 }, () => Math.floor(rng.range(0, 0x1000000)))];
    for (const color of colors) {
      // What such a picture looks like on screen: tinted, then under the veil.
      const behind = lerpColor(multiplyColor(color, shown('far-pictures')[0]!.tint), palette.background, veil.alpha);
      const anchor = lerpColor(behind, palette.anchor, config.render.anchor.alpha);
      expect(contrastRatio(anchor, behind), `#${color.toString(16)}`).toBeGreaterThanOrEqual(3);
    }
    for (const layer of ['mid-pictures', 'atmosphere-pictures']) expect(shown(layer)[0]!.tint, layer).toBe(shown('far-pictures')[0]!.tint);
  });

  it('fades the veil with the pictures', () => {
    const { config, render, at } = make({ 'rootSwamp.far': picture() });
    render(EDGE);
    expect(at('picture-veil').alpha).toBeCloseTo(config.assets.background.haze * 0.5, 9);
  });
});
