import { Graphics, type Container, type Mesh, type MeshGeometry, type Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId } from '../../src/config';
import { lerpColor } from '../../src/core/Color';
import { bracket, branchOutline, drawBaseShadow, drawGrain, drawMoss, drawTongue, leavesTrunkAt, mossAt, spotAt } from '../../src/rendering/BranchDetail';
import { woodGrain } from '../../src/rendering/NoiseTextures';
import { TreeRenderer } from '../../src/rendering/TreeRenderer';
import { BiomeManager } from '../../src/world/BiomeManager';
import { generateTree, trunkAt, type Branch } from '../../src/world/TreeGenerator';
import { step, rgb } from '../helpers/paint';
import { picture, pictureSource } from '../helpers/pictures';

const SPECIES: ArchetypeId[] = ['banyan', 'spiralFir', 'windHollow'];

function grown(species: ArchetypeId = 'banyan') {
  const config = createConfig();
  config.world.archetype = species;
  const tree = generateTree(config.world);
  const trunk = (y: number) => trunkAt(tree, tree.groundY - y);
  const limbs = tree.branches.filter((b) => b.kind !== 'crossbar');
  return { config, tree, trunk, limbs, s: config.render.branch };
}

/** Every number pair drawn by a Graphics' filled polygons and strokes: where it puts paint. */
function points(g: Graphics): { x: number; y: number }[] {
  return g.context.instructions.flatMap((i) => (i.data as { path: { instructions: { action: string; data: unknown[] }[] } }).path.instructions).flatMap(({ action, data }) => {
    const flat = (action === 'poly' ? data[0] : data) as number[];
    return Array.from({ length: Math.floor(flat.length / 2) }, (_, k) => ({ x: flat[k * 2]!, y: flat[k * 2 + 1]! }));
  });
}

describe('where a limb leaves the trunk', () => {
  it.each(SPECIES)('is on the edge of the trunk: %s', (species) => {
    const { limbs, trunk } = grown(species);
    for (const b of limbs) {
      const at = leavesTrunkAt(b, trunk)!;
      const spot = spotAt(b, at);
      const t = trunk(spot.y);
      expect(Math.abs(b.side * (spot.x - t.x) - t.halfWidth), `branch ${b.id}`).toBeLessThan(6);
    }
  });

  it('is nowhere for a branch that never comes out', () => {
    const { limbs } = grown();
    expect(leavesTrunkAt(limbs[0]!, () => ({ x: 0, halfWidth: 1e6 }))).toBeNull();
  });
});

describe('the collar', () => {
  it('widens a limb only downward, and is back to its own shape after collarReach', () => {
    const { limbs, trunk, s } = grown();
    for (const b of limbs) {
      const { edge } = bracket(b, leavesTrunkAt(b, trunk)!, s)!;
      const { lower } = branchOutline(b);
      const under = (x: number) => {
        for (let i = 2; i < lower.length; i += 2) {
          const [x0, y0, x1, y1] = [lower[i - 2]!, lower[i - 1]!, lower[i]!, lower[i + 1]!];
          if ((x - x0) * (x - x1) <= 0 && x0 !== x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
        }
        return null;
      };
      for (let k = 0; k < edge.length; k += 2) {
        const y = under(edge[k]!);
        if (y !== null) expect(edge[k + 1]!).toBeGreaterThan(y - 1.5);
      }
      const end = under(edge.at(-2)!);
      if (end !== null) expect(Math.abs(edge.at(-1)! - end)).toBeLessThan(2);
    }
  });

  it.each(SPECIES)('paints on the trunk only, never past its edge, however it leans: %s', (species) => {
    const { limbs, trunk, s } = grown(species);
    for (const b of limbs) {
      const g = new Graphics();
      const from = leavesTrunkAt(b, trunk)!;
      drawTongue(g, b, from, trunk, s, 0x664422, 0x332211);
      drawBaseShadow(g, b, from, trunk, s, 0x332211);
      expect(points(g).length).toBeGreaterThan(0);
      for (const p of points(g)) {
        const t = trunk(p.y);
        expect(b.side * (p.x - t.x) - t.halfWidth, `branch ${b.id}`).toBeLessThan(0.01);
      }
    }
  });
});

describe('the wood', () => {
  it('is in the same tone as the trunk: closer to it than the palette\'s own branch colour', () => {
    const { config, tree } = grown();
    const biomes = new BiomeManager(config.biomes);
    const paletteAt = (altitude: number) => biomes.sample(altitude).palette;
    const renderer = new TreeRenderer(config.render);
    renderer.draw(tree, paletteAt, config.world.ground);
    const fills = (renderer.view.getChildByLabel('branches') as Graphics).context.instructions.map((i) => (i.data as { style: { color: number; alpha: number } }).style).filter((f) => f.alpha === 1);
    for (const altitude of [800, 3300, 5700, 8400]) {
      const palette = paletteAt(altitude);
      const wood = lerpColor(palette.branch, palette.trunk, config.render.branch.trunkMix);
      expect(step(rgb(wood), rgb(palette.trunk))).toBeLessThan(step(rgb(palette.branch), rgb(palette.trunk)));
      expect(fills.some((f) => step(rgb(f.color), rgb(wood)) < 6), `at ${altitude}`).toBe(true);
    }
  });

  it('has grain in one piece per segment that carries on from piece to piece', () => {
    const { limbs, s } = grown();
    const b = limbs[0]!;
    const g = new Graphics();
    drawGrain(g, b, branchOutline(b), woodGrain(), s);
    const fills = g.context.instructions.map((i) => (i.data as { style: { matrix: { applyInverse(p: { x: number; y: number }): { x: number; y: number } }; textureSpace: string } }).style);
    expect(fills.length).toBe(b.points.length - 1);
    for (let i = 1; i < fills.length; i++) {
      const [before, after] = [fills[i - 1]!.matrix.applyInverse(b.points[i]!), fills[i]!.matrix.applyInverse(b.points[i]!)];
      expect(after.x).toBeCloseTo(before.x, 3); // the same spot of the texture on both sides of a joint
      expect(after.y).toBeCloseTo(0, 3);
    }
  });
});

describe('moss', () => {
  it('thins out with altitude', () => {
    const { s } = grown();
    const amounts = [0, 2000, 4000, 6000, s.mossTop, s.mossTop * 2].map((a) => mossAt(a, s));
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
    expect(amounts[0]).toBeGreaterThan(amounts.at(-1)! * 3);
  });

  it('starts under the line that shows where to stand', () => {
    const { limbs, trunk, s } = grown();
    const inset = 2;
    let drawn = 0;
    for (const b of limbs.slice(0, 12)) {
      const g = new Graphics();
      drawMoss(g, b, 7, s, { moss: 0x335522, light: 0x88aa55 }, inset, leavesTrunkAt(b, trunk) ?? 0);
      for (const p of points(g)) {
        const nearest = closest(b, p);
        // Along the normal, up from the centre line: no higher than the top edge less the inset.
        expect((p.x - nearest.x) * nearest.nx + (p.y - nearest.y) * nearest.ny).toBeGreaterThan(-nearest.width / 2 + inset - 1);
        drawn++;
      }
    }
    expect(drawn).toBeGreaterThan(50);
  });

  function closest(b: Branch, p: { x: number; y: number }) {
    let best = spotAt(b, 0);
    for (let at = 0; at <= b.points.length - 1; at += 0.02) {
      const s = spotAt(b, at);
      if (Math.hypot(s.x - p.x, s.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y)) best = s;
    }
    return best;
  }
});

describe('pictures of wood', () => {
  function drawn(ready: Record<string, Texture>, species: ArchetypeId = 'banyan') {
    const { config, tree } = grown(species);
    const biomes = new BiomeManager(config.biomes);
    const renderer = new TreeRenderer(config.render, { source: pictureSource(config.assets, ready), bandsAt: (a) => biomes.sample(a).bands });
    renderer.draw(tree, (a) => biomes.sample(a).palette, config.world.ground);
    const meshes = (label: string) => (renderer.view.getChildByLabel(label) as Container).children as Mesh<MeshGeometry>[];
    const grain = (label: string) => (renderer.view.getChildByLabel(label) as Graphics).context.instructions.filter((i) => (i.data as { style: { textureSpace: string } }).style.textureSpace === 'global').length;
    return { tree, renderer, meshes, grain };
  }

  it('lie along every branch in one mesh for the limbs and one for the crossbars, in place of the drawn grain', () => {
    const wood = picture(256, 64);
    const { tree, meshes, grain } = drawn({ 'banyan.branch': wood });
    const count = (bar: boolean) => tree.branches.filter((b) => (b.kind === 'crossbar') === bar).reduce((n, b) => n + b.points.length, 0);
    for (const [label, bar] of [['branch-pictures', false], ['crossbar-pictures', true]] as const) {
      const [mesh, ...more] = meshes(label);
      expect(more).toEqual([]);
      expect(mesh!.texture).toBe(wood);
      expect(mesh!.blendMode).toBe('multiply');
      expect(mesh!.geometry.positions.length).toBe(count(bar) * 4);
    }
    expect(grain('branch-grain') + grain('crossbar-grain')).toBe(0);
    expect(wood.source.addressMode).toBe('repeat');
  });

  it('are the bark of the trunk while the species has no wood of its own, and drawn grain without either', () => {
    const bark = picture();
    expect(drawn({ 'banyan.trunk': bark }).meshes('branch-pictures')[0]!.texture).toBe(bark);
    const without = drawn({ 'spiralFir.branch': picture() }); // another species' does not count
    expect(without.meshes('branch-pictures')).toEqual([]);
    expect(without.grain('branch-grain')).toBeGreaterThan(0);
  });

  it('never cover the top edge, and are freed with the tree', () => {
    const { tree, meshes, renderer } = drawn({ 'banyan.branch': picture(256, 64) });
    const mesh = meshes('branch-pictures')[0]!;
    const b = tree.branches.find((x) => x.kind !== 'crossbar')!;
    const { upper } = branchOutline(b);
    for (let i = 0; i < b.points.length; i++) {
      const [x, y] = [mesh.geometry.positions[i * 4]!, mesh.geometry.positions[i * 4 + 1]!];
      expect(Math.hypot(x - upper[i * 2]!, y - upper[i * 2 + 1]!)).toBeGreaterThan(1);
    }
    renderer.destroy();
    expect(mesh.destroyed).toBe(true);
  });
});
