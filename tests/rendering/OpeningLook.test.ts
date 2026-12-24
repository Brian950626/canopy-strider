/**
 * How the parts of the picture sit together, worked out from what is really painted at a point:
 * a trunk without hard steps, one look for everything to stand on, and a background that stays back.
 */
import { Container, type Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId } from '../../src/config';
import { lerpColor } from '../../src/core/Color';
import { ParallaxBackground } from '../../src/rendering/ParallaxBackground';
import { TreeRenderer } from '../../src/rendering/TreeRenderer';
import { BiomeManager } from '../../src/world/BiomeManager';
import { generateTree } from '../../src/world/TreeGenerator';
import { contrastRatio } from '../helpers/contrast';
import { hex, layersAt, paintAt, paintRow, rgb, step, type Rgb } from '../helpers/paint';
import { picture, pictureSource } from '../helpers/pictures';

const ALTITUDES = { rootSwamp: 150, amberFalls: 3300, mistSpruce: 5700, cloudSummit: 8400 };
const IDS = Object.keys(ALTITUDES) as (keyof typeof ALTITUDES)[];

function make(species: ArchetypeId = 'banyan') {
  const config = createConfig();
  config.world.archetype = species;
  const tree = generateTree(config.world);
  const biomes = new BiomeManager(config.biomes);
  const paletteAt = (altitude: number) => biomes.sample(altitude).palette;
  const source = pictureSource(config.assets, { 'rootSwamp.far': picture() });
  const renderer = new TreeRenderer(config.render, { source, bandsAt: (altitude) => biomes.sample(altitude).bands });
  renderer.draw(tree, paletteAt, config.world.ground);
  const layer = (label: string) => renderer.view.getChildByLabel(label) as Graphics;
  return { config, tree, biomes, paletteAt, layer };
}

/** The trunk between two samples at an altitude: its middle and half width there. */
function trunkAt({ tree }: ReturnType<typeof make>, altitude: number) {
  const k = tree.trunk.findIndex((p) => p.altitude > altitude);
  const [a, b] = [tree.trunk[k - 1]!, tree.trunk[k]!];
  const t = (altitude - a.altitude) / (b.altitude - a.altitude);
  return { x: a.x + (b.x - a.x) * t, y: tree.groundY - altitude, half: a.halfWidth + (b.halfWidth - a.halfWidth) * t };
}

/** The trunk's colour at an altitude, at `u` (-1 left edge to 1 right edge); `bark`: the brightness of a bark picture there. */
function trunkRow(m: ReturnType<typeof make>, altitude: number): (u: number, bark?: number) => Rgb {
  const { x, y, half } = trunkAt(m, altitude);
  const [base, shade] = [paintRow(m.layer('trunk'), y), paintRow(m.layer('trunk-shade'), y)];
  return (u, bark = 1) => shade(x + u * half, base(x + u * half, [0, 0, 0]).map((v) => v * bark) as Rgb);
}

describe('the trunk', () => {
  it.each(IDS)('is round without a hard step anywhere across it: %s', (biome) => {
    for (const species of ['banyan', 'spiralFir', 'windHollow'] as const) {
      const colorAt = trunkRow(make(species), ALTITUDES[biome] + 7);
      let previous: Rgb | null = null;
      for (let u = -0.998; u < 1; u += 0.004) {
        const color = colorAt(u);
        if (previous) expect(step(color, previous), `${species} at ${u.toFixed(3)}`).toBeLessThan(5);
        previous = color;
      }
    }
  });

  it('keeps the light on its left and the dark on its right', () => {
    const colorAt = trunkRow(make(), 150);
    const [left, middle, right] = [-0.5, 0.1, 0.95].map((u) => colorAt(u));
    expect(left![0]).toBeGreaterThan(middle![0]);
    expect(middle![0]).toBeGreaterThan(right![0] + 8);
  });

  it('shows the grain of a bark picture right across, under the light and in the dark', () => {
    const colorAt = trunkRow(make(), 150);
    for (const u of [-0.95, -0.5, 0, 0.5, 0.95]) {
      const [groove, ridge] = [0.5, 1].map((bark) => colorAt(u, bark)[0]);
      expect(ridge! / groove!, `at ${u}`).toBeGreaterThan(1.8); // twice as bright in the picture
    }
  });
});

describe('the ground', () => {
  const at = (m: ReturnType<typeof make>, depth: number, x = -2500): Rgb => paintAt(m.layer('ground'), x, m.tree.groundY + depth, [0, 0, 0]);

  it('fades from its tread down into the mud without a hard step', () => {
    const m = make();
    for (let depth = 5; depth < m.config.world.ground.depth - 1; depth++) {
      expect(step(at(m, depth), at(m, depth - 1)), `${depth} px down`).toBeLessThan(6);
    }
  });

  it('shares the bark\'s warmth: no longer a green block', () => {
    const m = make();
    const { swampWater } = m.paletteAt(0);
    const green = ([r, g]: Rgb) => g / r;
    for (const depth of [6, 60, 200]) expect(green(at(m, depth)), `${depth} px down`).toBeLessThan(1.35);
    expect(green(rgb(swampWater))).toBeGreaterThan(2);
  });

  it('is not one flat colour from side to side: soft lenses of silt lie in it', () => {
    const m = make();
    const { halfWidth } = m.config.world.ground;
    for (const depth of [50, 110, 180]) {
      const colorAt = paintRow(m.layer('ground'), m.tree.groundY + depth);
      const seen = new Set<number>();
      let previous: Rgb | null = null;
      for (let x = -halfWidth + 1; x < halfWidth; x += 4) {
        const color = colorAt(x, [0, 0, 0]);
        if (previous) expect(step(color, previous), `${depth} px down at ${x}`).toBeLessThan(6);
        seen.add(hex(color));
        previous = color;
      }
      expect(seen.size, `${depth} px down`).toBeGreaterThan(8);
    }
  });

  it('is darker where the trunk stands in it, fading out to both sides', () => {
    const m = make();
    const { x, half } = trunkAt(m, 1);
    const light = (dx: number) => at(m, 30, x + dx).reduce((a, b) => a + b, 0);
    expect(light(0)).toBeLessThan(light(half * 3) * 0.9);
    let previous: Rgb | null = null;
    for (let dx = 0; dx < half * 3; dx += 4) {
      const color = at(m, 30, x + dx);
      if (previous) expect(step(color, previous), `${dx} px from the trunk`).toBeLessThan(5);
      previous = color;
    }
  });

  it('has a tread as easy to see as a branch: the same line, 3:1 against the ground and what is behind', () => {
    const m = make();
    const { foreground } = m.config.assets;
    const lines = m.layer('ground').context.instructions.filter((i) => i.action === 'stroke').map((i) => (i.data as { style: { color: number; width: number; alpha: number } }).style);
    const tread = lines.at(-1)!;
    expect(tread.width).toBe(foreground.edgeWidth);
    expect(tread.alpha).toBe(1);
    const palette = m.paletteAt(0);
    for (const other of [hex(at(m, 40)), palette.background, palette.nearSilhouette]) expect(contrastRatio(tread.color, other)).toBeGreaterThan(3);
  });
});

describe('the branches', () => {
  it('turn from light to dark without a line along their middle', () => {
    const m = make();
    const limb = m.tree.branches.find((b) => b.kind !== 'crossbar')!;
    const k = Math.floor(limb.points.length / 2);
    const p = limb.points[k]!;
    const half = limb.widths[k]! / 2;
    let previous: Rgb | null = null;
    for (let v = -0.85; v < 0.85; v += 0.02) {
      const color = paintAt(m.layer('branches'), p.x, p.y + v * half, [0, 0, 0]);
      if (previous) expect(step(color, previous), `at ${v.toFixed(2)}`).toBeLessThan(6);
      previous = color;
    }
  });

  it.each(IDS)('are edged in the light tone of the bark they grow from, not in white: %s', (biome) => {
    const m = make();
    const palette = m.paletteAt(ALTITUDES[biome]);
    const limbs = m.tree.branches.filter((b) => b.kind !== 'crossbar');
    const at = limbs.reduce((best, b, i) => (Math.abs(b.altitude - ALTITUDES[biome]) < Math.abs(limbs[best]!.altitude - ALTITUDES[biome]) ? i : best), 0);
    const edges = m.layer('branches').context.instructions
      .filter((i) => i.action === 'stroke')
      .map((i) => (i.data as { style: { color: number; alpha: number } }).style)
      .filter((s) => s.alpha === m.config.assets.foreground.edgeAlpha);
    const own = m.paletteAt(limbs[at]!.altitude);
    expect(edges[at]!.color).toBe(lerpColor(own.trunkHighlight, 0xffffff, m.config.assets.foreground.edgeLight));
    expect(contrastRatio(edges[at]!.color, 0xffffff)).toBeGreaterThan(1.15);
    expect(contrastRatio(edges[at]!.color, palette.branch)).toBeGreaterThan(3);
  });
});

describe('the background', () => {
  function backdrop(biome: keyof typeof ALTITUDES, ready = {}) {
    const config = createConfig();
    const sample = new BiomeManager(config.biomes).sample(ALTITUDES[biome]);
    const bg = new ParallaxBackground(config.render, 3, pictureSource(config.assets, ready));
    bg.render(1280, 720, 0, ALTITUDES[biome], sample, 0);
    const layers = (bg.view.getChildByLabel('silhouettes') as Container).children.filter((c) => c.label.startsWith('silhouette-layer'));
    const tiles = layers.map((l) => (l as Container).children[0] as Graphics);
    return { config, bg, tiles, palette: sample.palette };
  }
  /** Strongest channel less the weakest, over the strongest: 0 is grey. */
  const saturation = (color: number) => {
    const c = rgb(color);
    return (Math.max(...c) - Math.min(...c)) / Math.max(...c);
  };

  it('lets some of what is behind each silhouette through, so that a painted gap between two has no frame', () => {
    const { config, tiles } = backdrop('rootSwamp');
    const { opacity } = config.render.parallax;
    expect(opacity).toBeLessThan(0.9);
    for (const { context } of tiles) {
      const coverAt = paintRow({ context, blendMode: 'normal' }, 1);
      const { minX, maxX } = context.bounds;
      const covers = Array.from({ length: Math.ceil((maxX - minX) / 3) }, (_, i) => coverAt(minX + i * 3, [0, 0, 0])[0] / 255);
      expect(covers.some((c) => Math.abs(c - opacity) < 0.005)).toBe(true); // well inside a single trunk
    }
  });

  it('gets greyer, and closer to the sky, than the colours it is made from', () => {
    const { tiles, palette } = backdrop('rootSwamp');
    const tints = tiles.map((t) => t.tint);
    expect(saturation(tints.at(-1)!)).toBeLessThan(saturation(palette.nearSilhouette) * 0.7);
    expect(saturation(tints[0]!)).toBeLessThan(saturation(palette.farSilhouette) * 0.7);
    for (const tint of tints) {
      const [r, , b] = rgb(tint);
      expect(b).toBeGreaterThan(r); // cool, against the warm bark
    }
  });

  it.each(IDS)('has less contrast in itself than the branches have against it: %s', (biome) => {
    const { config, tiles, palette } = backdrop(biome);
    const tints = [...tiles.map((t) => t.tint), palette.background];
    const own = Math.max(...tints.flatMap((a) => tints.map((b) => contrastRatio(a, b))));
    expect(own).toBeLessThan(2);
    const edge = lerpColor(palette.trunkHighlight, 0xffffff, config.assets.foreground.edgeLight);
    for (const tint of tints) expect(contrastRatio(edge, tint)).toBeGreaterThan(own * 2);
  });

  it('has silhouettes with soft edges, that take up more of them the farther away they are', () => {
    const { config, tiles } = backdrop('rootSwamp');
    const solid = config.render.parallax.opacity * 0.98;
    /** The share of what a layer covers, along its top, where it is not solid yet. */
    const soft = tiles.map((tile) => {
      const { minX, maxX } = tile.context.bounds;
      const coverAt = paintRow({ context: tile.context, blendMode: 'normal' }, 1);
      let [covered, faded, previous] = [0, 0, 0];
      for (let x = minX - 2; x <= maxX; x += 1) {
        const cover = coverAt(x, [0, 0, 0])[0] / 255;
        expect(Math.abs(cover - previous), `at ${x}`).toBeLessThan(0.2);
        if (cover > 0.004) covered++;
        if (cover > 0.004 && cover < solid) faded++;
        previous = cover;
      }
      return faded / covered;
    });
    expect(soft.at(-1)).toBeGreaterThan(0.25);
    expect(soft[0]!).toBeGreaterThan(soft.at(-1)!);
  });

  it('costs no more to paint than its shapes: soft edges are not built up from copies', () => {
    const { config, tiles } = backdrop('rootSwamp');
    const { treesPerTile, foliageClumps } = config.render.parallax;
    const shapes = ({ context }: Graphics) =>
      context.instructions.flatMap((i) => (i.data as { path: { instructions: { action: string }[] } }).path.instructions).filter((s) => s.action === 'rect').length;
    for (const tile of tiles) expect(shapes(tile)).toBe(treesPerTile * (1 + foliageClumps));
    const m = make();
    expect(shapes(m.layer('canopy'))).toBe(m.tree.decor.canopy.length * (1 + config.render.treeDecor.canopyPuffs));
    const { x } = trunkAt(m, 1);
    expect(layersAt(m.layer('ground'), x, m.tree.groundY + 30)).toBeLessThan(6);
  });

  const shaftsOf = (bg: ParallaxBackground) => ((bg.view.getChildByLabel('god-rays') as Container).children as Graphics[]).filter((g) => g.visible);

  it('moves its light shafts without drawing them again: they sway in every frame', () => {
    const { config, bg } = backdrop('rootSwamp');
    const sample = new BiomeManager(config.biomes).sample(ALTITUDES.rootSwamp);
    const render = (time: number, h = 720) => bg.render(1280, h, 0, ALTITUDES.rootSwamp, sample, time);
    expect(shaftsOf(bg)).toHaveLength(config.render.rays.count);
    const { context } = shaftsOf(bg)[0]!;
    for (const shaft of shaftsOf(bg)) expect(shaft.context).toBe(context);
    let redrawn = 0;
    context.on('update', () => redrawn++);
    const before = shaftsOf(bg).map((g) => g.x);
    for (let i = 1; i <= 60; i++) render(i / 60);
    expect(redrawn).toBe(0);
    expect(shaftsOf(bg).map((g) => g.x)).not.toEqual(before);
    render(1, 1080); // taller: they have to reach the new bottom
    expect(context.bounds.maxY).toBe(1080);
    config.render.rays.count = 2;
    render(1);
    expect(shaftsOf(bg)).toHaveLength(2);
  });

  it('never lets a silhouette pop in or out at the edge of the screen', () => {
    const { config, bg, tiles } = backdrop('rootSwamp');
    const { tileWidth, tileHeight } = config.render.parallax;
    const sample = new BiomeManager(config.biomes).sample(ALTITUDES.rootSwamp);
    const missing: string[] = [];
    for (let k = 0; k < 80; k++) {
      const [x, altitude] = [k * 1733 - 60000, k * 911];
      bg.render(1280, 720, x, altitude, sample, 0);
      tiles.forEach(({ context, parent }, layer) => {
        const drawn = (parent!.children as Graphics[]).filter((g) => g.visible && g.context === context);
        const at = new Set(drawn.map((g) => `${Math.round(g.x)},${Math.round(g.y)}`));
        const shapes = context.instructions.flatMap((i) => (i.data as { path: { instructions: { data: number[] }[] } }).path.instructions.map((s) => s.data));
        for (let i = -3; i <= 3; i++) {
          for (let j = -3; j <= 3; j++) {
            const [ox, oy] = [drawn[0]!.x + i * tileWidth, drawn[0]!.y + j * tileHeight];
            const seen = shapes.some(([sx, sy, w, h]) => ox + sx! < 1280 && ox + sx! + w! > 0 && oy + sy! < 720 && oy + sy! + h! > 0);
            if (seen && !at.has(`${Math.round(ox)},${Math.round(oy)}`)) missing.push(`layer ${layer}, camera ${x}/${altitude}`);
          }
        }
      });
    }
    expect(missing).toEqual([]);
  });

  it('has light shafts that fade out to their sides', () => {
    const { bg } = backdrop('rootSwamp');
    const shafts = shaftsOf(bg).map((g) => ({ x: g.x, alpha: g.alpha, tint: rgb(g.tint), paint: paintRow({ context: g.context, blendMode: 'normal' }, 360) }));
    const lightAt = (x: number, under: Rgb) =>
      shafts.reduce<Rgb>((out, s) => out.map((v, i) => v + (s.paint(x - s.x, [0, 0, 0])[0] / 255) * s.alpha * s.tint[i]!) as Rgb, under);
    let brightest = 0;
    let jump = 0;
    let previous = 0;
    for (let x = 0; x < 1280; x += 2) {
      const [, , light] = lightAt(x, [0, 0, 0]);
      brightest = Math.max(brightest, light);
      jump = Math.max(jump, Math.abs(light - previous));
      previous = light;
    }
    expect(brightest).toBeGreaterThan(3);
    expect(jump).toBeLessThan(brightest * 0.2);
  });

  it('keeps a picture quieter than the silhouettes used to be: under 2.5:1 from its darkest to its lightest', () => {
    const { background } = createConfig().assets;
    const { palette } = backdrop('rootSwamp');
    const level = Math.round(background.brightness * 255);
    const seen = (picture: number) => lerpColor(picture, palette.background, background.haze);
    expect(contrastRatio(seen((level << 16) | (level << 8) | level), seen(0))).toBeLessThan(2.5);
  });
});
