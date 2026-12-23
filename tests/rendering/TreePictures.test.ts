import { Graphics, type Container, type Mesh, type MeshGeometry, type Sprite, type Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId, type BiomeId } from '../../src/config';
import { lerpColor } from '../../src/core/Color';
import { SeededRandom } from '../../src/core/SeededRandom';
import { TreeRenderer } from '../../src/rendering/TreeRenderer';
import { TreeStack } from '../../src/rendering/TreeStack';
import { BiomeManager } from '../../src/world/BiomeManager';
import { generateChunk } from '../../src/world/EndlessWorld';
import { generateTree } from '../../src/world/TreeGenerator';
import { contrastRatio, multiplyColor } from '../helpers/contrast';
import { picture, pictureSource } from '../helpers/pictures';

function make(species: ArchetypeId, ready: Record<string, Texture> = {}) {
  const config = createConfig();
  config.world.archetype = species;
  const tree = generateTree(config.world);
  const biomes = new BiomeManager(config.biomes);
  const paletteAt = (altitude: number) => biomes.sample(altitude).palette;
  const bandsAt = (altitude: number) => biomes.sample(altitude).bands;
  const source = pictureSource(config.assets, ready);
  const renderer = new TreeRenderer(config.render, { source, bandsAt });
  const draw = () => renderer.draw(tree, paletteAt, config.world.ground);
  draw();
  const layer = <T extends Container = Graphics>(label: string) => renderer.view.getChildByLabel(label) as T;
  const sprites = (label: string) => layer<Container>(label).children as Sprite[];
  return { config, tree, biomes, paletteAt, bandsAt, source, renderer, draw, layer, sprites };
}

/** Everything a Graphics draws: each shape's path, colour, opacity and width. */
function drawing(g: Graphics): unknown[][] {
  return g.context.instructions.map((i) => {
    const { style, path } = i.data as { style: { color: number; alpha: number; width?: number }; path: { instructions: { action: string }[] } };
    // Pixi notes where the pen was left; a move right before a closed shape draws nothing.
    const shapes = path.instructions.filter((p, k, all) => !(p.action === 'moveTo' && CLOSED.has(all[k + 1]?.action ?? '')));
    return [i.action, style.color, style.alpha, style.width, JSON.stringify(shapes)];
  });
}

const CLOSED = new Set(['poly', 'circle', 'ellipse', 'rect']);

const SPECIES: ArchetypeId[] = ['banyan', 'spiralFir', 'windHollow'];

describe('a tree without pictures', () => {
  it.each(SPECIES)('is drawn exactly as if there were no picture slots: %s', (species) => {
    const { config, tree, paletteAt, renderer } = make(species);
    const plain = new TreeRenderer(config.render);
    plain.draw(tree, paletteAt, config.world.ground);
    for (const child of plain.view.children) {
      expect(child).toBeInstanceOf(Graphics);
      expect(drawing(renderer.view.getChildByLabel(child.label) as Graphics), child.label).toEqual(drawing(child as Graphics));
    }
    for (const label of ['canopy-pictures', 'root-pictures', 'trunk-pictures', 'hollow-pictures']) {
      expect((renderer.view.getChildByLabel(label) as Container).children, label).toEqual([]);
    }
  });

  it.each(SPECIES)('is drawn the same in procedural mode, however many pictures there are: %s', (species) => {
    const { config, tree, paletteAt, renderer, draw } = make(species, { [`${species}.trunk`]: picture(), [`${species}.canopy`]: picture(), 'banyan.aerialRoot': picture(), 'windHollow.hollow': picture() });
    config.assets.renderMode = 'procedural';
    draw();
    const plain = new TreeRenderer(config.render);
    plain.draw(tree, paletteAt, config.world.ground);
    for (const child of plain.view.children) expect(drawing(renderer.view.getChildByLabel(child.label) as Graphics), child.label).toEqual(drawing(child as Graphics));
  });
});

describe('the order of the layers', () => {
  it('keeps every picture behind the surfaces to stand on, and those behind the anchors', () => {
    const labels = make('banyan').renderer.view.children.map((c) => c.label);
    const at = (label: string) => {
      expect(labels).toContain(label);
      return labels.indexOf(label);
    };
    for (const behind of ['canopy-pictures', 'root-pictures']) expect(at(behind), behind).toBeLessThan(at('branches'));
    for (const behind of ['trunk-pictures', 'hollow-pictures']) expect(at(behind), behind).toBeLessThan(at('crossbars'));
    expect(at('anchors')).toBe(labels.length - 1);
    // The bark lies between the trunk's colour and its shading.
    expect(at('trunk-pictures')).toBe(at('trunk') + 1);
    expect(at('trunk-shade')).toBe(at('trunk') + 2);
  });
});

describe('the bark picture', () => {
  const meshes = (m: ReturnType<typeof make>) => m.layer<Container>('trunk-pictures').children as Mesh<MeshGeometry>[];

  it.each(SPECIES)('covers exactly the trunk, repeating at its own scale: %s', (species) => {
    const bark = picture(200, 100);
    const m = make(species, { [`${species}.trunk`]: bark });
    const [mesh, ...more] = meshes(m);
    expect(more).toEqual([]);
    expect(mesh!.texture).toBe(bark);
    const { positions, uvs } = mesh!.geometry;
    expect(positions.length).toBe(m.tree.trunk.length * 4);
    const tile = m.config.assets.tree.trunkTile[species];
    m.tree.trunk.forEach((p, k) => {
      expect([...positions.slice(k * 4, k * 4 + 4)]).toEqual([p.x - p.halfWidth, p.y, p.x + p.halfWidth, p.y].map(Math.fround));
      expect(uvs[k * 4 + 2]! - uvs[k * 4]!).toBeCloseTo((2 * p.halfWidth) / tile, 4); // no stretching where the trunk is wide
      expect((uvs[k * 4]! + uvs[k * 4 + 2]!) / 2).toBeCloseTo(0.5, 4); // it follows the trunk's sway
      expect(uvs[k * 4 + 1]).toBeCloseTo(p.y / (tile / 2), 2); // picture 200 x 100: half as tall as wide
    });
    expect(bark.source.addressMode).toBe('repeat');
  });

  it('only darkens the trunk under it, and takes the place of the drawn bark lines', () => {
    const m = make('banyan', { 'banyan.trunk': picture() });
    expect(meshes(m)[0]!.blendMode).toBe('multiply');
    const barkLines = (g: Graphics) => g.context.instructions.filter((i) => i.action === 'stroke');
    expect(barkLines(m.layer('trunk'))).toEqual([]);
    expect(barkLines(m.layer('trunk-shade'))).toEqual([]);
    expect(m.layer('trunk-shade').context.instructions.length).toBeGreaterThan(0); // still round: the shading stays, on top
  });

  it("fades into a biome's own bark at that biome's edges", () => {
    const usual = picture();
    const own = picture();
    const m = make('banyan', { 'banyan.trunk': usual, 'banyan.trunk.mistSpruce': own });
    const { groundY } = m.tree;
    /** The share of each picture at an altitude. */
    const shares = (altitude: number) => {
      const out = new Map<Texture, number>();
      for (const mesh of meshes(m)) {
        const ys = [...mesh.geometry.positions].filter((_, i) => i % 2 === 1).map((y) => groundY - y);
        if (altitude >= Math.min(...ys) && altitude < Math.max(...ys)) out.set(mesh.texture, (out.get(mesh.texture) ?? 0) + mesh.alpha);
      }
      return out;
    };
    const mist = m.config.biomes.biomes[2]!.fromAltitude;
    expect([...shares(1000)]).toEqual([[usual, 1]]);
    expect([...shares(mist + 1200)]).toEqual([[own, 1]]);
    for (let altitude = mist - 600; altitude < mist + 600; altitude += 30) {
      const total = [...shares(altitude).values()].reduce((a, b) => a + b, 0);
      expect(total, `at ${altitude}`).toBeCloseTo(1, 2);
    }
    expect(shares(mist).get(own)).toBeCloseTo(0.5, 0);
  });
});

describe('the canopy picture', () => {
  it('takes the place of each clump, in the colour that clump would have had', () => {
    const leaves = picture(100, 80);
    const m = make('banyan', { 'banyan.canopy': leaves });
    const { canopy } = m.tree.decor;
    expect(canopy.length).toBeGreaterThan(0);
    expect(m.layer('canopy').context.instructions).toEqual([]);
    const sprites = m.sprites('canopy-pictures');
    expect(sprites.length).toBe(canopy.length);
    const inOrder = [...canopy.filter((c) => c.layer === 0), ...canopy.filter((c) => c.layer === 1)]; // far ones first
    sprites.forEach((sprite, k) => {
      const c = inOrder[k]!;
      expect(sprite.texture).toBe(leaves);
      const { left, right, top, bottom } = sprite.getBounds();
      expect([(left + right) / 2, (top + bottom) / 2].map(Math.round)).toEqual([c.x, c.y].map(Math.round));
      expect(right - left).toBeCloseTo(2 * c.radius * m.config.assets.tree.canopyScale, 4);
      expect((bottom - top) / (right - left)).toBeCloseTo(0.8, 6); // never squashed
    });
    const drawn = make('banyan').layer('canopy').context.instructions.map((i) => (i.data as { style: { color: number } }).style.color);
    expect(sprites.map((s) => s.tint)).toEqual(drawn);
  });

  it('is a needle tier on a spiral fir, standing on the base of the drawn one', () => {
    const m = make('spiralFir', { 'spiralFir.canopy': picture() });
    const { tiers } = m.tree.decor;
    const scale = m.config.assets.tree.tierScale;
    expect(tiers.length).toBeGreaterThan(0);
    expect(m.layer('canopy').context.instructions).toEqual([]);
    m.sprites('canopy-pictures').forEach((sprite, k) => {
      const t = tiers[k]!;
      const { left, right, top, bottom } = sprite.getBounds();
      expect((left + right) / 2).toBeCloseTo(t.x, 4);
      expect(bottom).toBeCloseTo(t.y, 4);
      expect(right - left).toBeCloseTo(2 * t.halfWidth * scale, 4);
      expect(bottom - top).toBeCloseTo(t.height * scale, 4);
    });
  });

  it('keeps its own colours at tint 0', () => {
    const m = make('banyan', { 'banyan.canopy': picture() });
    m.config.assets.tree.canopyTint = 0;
    m.draw();
    expect(new Set(m.sprites('canopy-pictures').map((s) => s.tint))).toEqual(new Set([0xffffff]));
  });
});

describe('the aerial root picture', () => {
  it('hangs from under its branch down to where the drawn root ends', () => {
    const m = make('banyan', { 'banyan.aerialRoot': picture(32, 128) });
    const { roots } = m.tree.decor;
    expect(roots.length).toBeGreaterThan(0);
    expect(m.layer('aerial-roots').context.instructions).toEqual([]);
    m.sprites('root-pictures').forEach((sprite, k) => {
      const r = roots[k]!;
      const { left, right, top, bottom } = sprite.getBounds();
      expect((left + right) / 2).toBeCloseTo(r.x, 4);
      expect(right - left).toBeCloseTo(m.config.assets.tree.rootWidth, 4);
      expect(top).toBeLessThan(r.y); // its top is hidden behind the branch
      expect(bottom).toBeCloseTo(r.y + r.length, 4);
    });
  });
});

describe('the hollow picture', () => {
  it('fills the opening and leaves the glow and the rising air on it', () => {
    const m = make('windHollow', { 'windHollow.hollow': picture(32, 64) });
    const { hollows } = m.tree.decor;
    const scale = m.config.assets.tree.hollowScale;
    expect(m.sprites('hollow-pictures').length).toBe(hollows.length);
    m.sprites('hollow-pictures').forEach((sprite, k) => {
      const h = hollows[k]!;
      const { left, right, top, bottom } = sprite.getBounds();
      expect((left + right) / 2).toBeCloseTo(h.x, 4);
      expect((top + bottom) / 2).toBeCloseTo(h.y, 4);
      expect(right - left).toBeCloseTo(2 * h.rx * scale, 4);
      expect(bottom - top).toBeCloseTo(2 * h.ry * scale, 4);
    });
    const actions = m.layer('hollows').context.instructions.map((i) => i.action);
    expect(new Set(actions)).toEqual(new Set(['stroke'])); // no dark fill over the picture
    expect(actions.length).toBe(hollows.length * 2); // the rim's glow and the airflow streaks
  });
});

describe('a picture for another species', () => {
  it('is not used', () => {
    const m = make('spiralFir', { 'banyan.trunk': picture(), 'banyan.canopy': picture() });
    expect(m.sprites('trunk-pictures')).toEqual([]);
    expect(m.sprites('canopy-pictures')).toEqual([]);
    expect(m.layer('canopy').context.instructions.length).toBeGreaterThan(0);
  });
});

describe('the surfaces to stand on, over pictures', () => {
  it('get a dark outline and a light top edge while pictures are in use, and keep their shape', () => {
    const m = make('banyan', { 'rootSwamp.far': picture() }); // a background picture is enough
    const plain = make('banyan');
    for (const label of ['branches', 'crossbars']) {
      const fills = (g: Graphics) => drawing(g).filter(([action]) => action === 'fill');
      expect(fills(m.layer(label)), label).toEqual(fills(plain.layer(label)));
      const strokes = m.layer(label).context.instructions.filter((i) => i.action === 'stroke');
      expect(plain.layer(label).context.instructions.some((i) => i.action === 'stroke')).toBe(false);
      expect(strokes.length, label).toBeGreaterThan(0);
    }
  });

  it.each(SPECIES)('stand out at 3:1 or better against any background picture: %s', (species) => {
    const m = make(species, { 'rootSwamp.far': picture() });
    const { foreground, background } = m.config.assets;
    const level = Math.round(background.brightness * 255);
    const dim = (level << 16) | (level << 8) | level;
    const rng = new SeededRandom(11);
    const pictures = [0xffffff, 0x000000, 0xff0000, 0x00ff00, 0x0000ff, 0xffff00, ...Array.from({ length: 300 }, () => Math.floor(rng.range(0, 0x1000000)))];
    const style = (i: { data: unknown }) => (i.data as { style: { color: number; alpha: number } }).style;
    const strokes = m.layer('branches').context.instructions.filter((i) => i.action === 'stroke').map(style);
    const limbs = m.tree.branches.filter((b) => b.kind !== 'crossbar');
    expect(strokes.filter((s) => Math.abs(s.alpha - foreground.edgeAlpha) < 1e-9).length).toBe(limbs.length);
    for (const altitude of [800, 3300, 5700, 8400]) {
      const palette = m.paletteAt(altitude);
      const near = limbs.reduce((a, b) => (Math.abs(b.altitude - altitude) < Math.abs(a.altitude - altitude) ? b : a));
      const at = limbs.indexOf(near);
      const edge = strokes.filter((s) => Math.abs(s.alpha - foreground.edgeAlpha) < 1e-9)[at]!;
      const outline = strokes.filter((s) => Math.abs(s.alpha - foreground.outlineAlpha) < 1e-9)[at]!;
      for (const color of pictures) {
        const behind = lerpColor(multiplyColor(color, dim), palette.background, background.haze);
        const best = Math.max(...[edge, outline].map((s) => contrastRatio(lerpColor(behind, s.color, s.alpha), behind)));
        expect(best, `#${color.toString(16)} at ${altitude}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('redrawing and recycling', () => {
  const ALL = () => ({ 'banyan.trunk': picture(), 'banyan.canopy': picture(), 'banyan.aerialRoot': picture() });

  it('replaces the pictures instead of piling them up, and frees the old bark mesh', () => {
    const m = make('banyan', ALL());
    const counts = () => ['trunk-pictures', 'canopy-pictures', 'root-pictures'].map((label) => m.sprites(label).length);
    const before = counts();
    const mesh = m.sprites('trunk-pictures')[0] as unknown as Mesh<MeshGeometry>;
    const { geometry } = mesh;
    m.draw();
    expect(counts()).toEqual(before);
    expect(mesh.destroyed).toBe(true);
    expect(geometry.buffers).toBeNull();
  });

  it('goes back to drawing when a picture is gone', () => {
    const m = make('banyan', ALL());
    m.source.ready = {};
    m.draw();
    expect(m.sprites('canopy-pictures')).toEqual([]);
    expect(m.layer('canopy').context.instructions.length).toBeGreaterThan(0);
  });

  it('leaves the pictures themselves alone when a chunk is recycled: other chunks use them', () => {
    const config = createConfig();
    const ready = ALL();
    const biomes = new BiomeManager(config.biomes);
    const stack = new TreeStack(config.render, { source: pictureSource(config.assets, ready), bandsAt: (altitude) => biomes.sample(altitude).bands });
    const paletteAt = (altitude: number) => biomes.sample(altitude).palette;
    const first = generateChunk(config.world, 0, null);
    const chunks = [{ index: 0, tree: first }, { index: 1, tree: generateChunk(config.world, 1, first) }];
    stack.sync(chunks, paletteAt, config.world.ground);
    const banyan = stack.view.children[0] as Container;
    expect((banyan.getChildByLabel('canopy-pictures') as Container).children.length).toBeGreaterThan(0);
    stack.sync(chunks.slice(1), paletteAt, config.world.ground);
    expect(banyan.destroyed).toBe(true);
    for (const texture of Object.values(ready)) {
      expect(texture.destroyed).toBe(false);
      expect(texture.source.destroyed).toBe(false);
    }
  });
});

describe('biome ids', () => {
  it('in the palette of the game are the ones pictures are named after', () => {
    const { biomes } = make('banyan');
    const ids = [800, 3300, 5700, 8400].map((altitude) => biomes.sample(altitude).bands[0]!.id as BiomeId);
    expect(ids).toEqual(Object.keys(createConfig().assets.biomes));
  });
});
