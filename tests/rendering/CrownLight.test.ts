import type { Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId } from '../../src/config';
import { parseHex } from '../../src/core/Color';
import { CrownLight } from '../../src/rendering/CrownLight';
import { crownStyle, growCrown } from '../../src/rendering/CrownShape';
import { generateTree } from '../../src/world/TreeGenerator';

const SPECIES: ArchetypeId[] = ['banyan', 'spiralFir', 'windHollow'];

function make(species: ArchetypeId = 'banyan') {
  const config = createConfig();
  config.world.archetype = species;
  const tree = generateTree(config.world);
  const light = new CrownLight(config.render);
  light.setTree(tree);
  const { heart } = growCrown(tree, config.render);
  const view = { left: heart.x - 640, right: heart.x + 640, top: heart.y - 400, bottom: heart.y + 400 };
  const under = (label: string) => [light.back, light.front].map((c) => c.getChildByLabel(label) as Container | null).filter((c) => c !== null);
  const dust = () => under('crown-dust').flatMap((c) => c.children as Sprite[]).filter((s) => s.visible);
  const shafts = () => under('crown-shafts').flatMap((c) => c.children as Sprite[]);
  return { config, tree, light, view, heart, dust, shafts };
}

describe('CrownLight', () => {
  it('shines behind the tree and before it, while the crown is in view', () => {
    const { light, view, dust, shafts, config } = make();
    light.render(view, 3);
    expect(light.back.visible && light.front.visible).toBe(true);
    expect(dust().length).toBe(config.render.crownLight.dust);
    expect(shafts().length).toBe(config.render.crownLight.shafts);
    expect(light.back.getChildByLabel('crown-shafts')!.children.length).toBeGreaterThan(light.front.getChildByLabel('crown-shafts')!.children.length);
  });

  it('costs nothing far under the crown, and is not there at all without one', () => {
    const { light, view } = make();
    light.render({ ...view, top: view.top + 5000, bottom: view.bottom + 5000 }, 3);
    expect(light.back.visible || light.front.visible).toBe(false);
    light.setTree(null); // endless mode
    light.render(view, 3);
    expect(light.back.visible || light.front.visible).toBe(false);
  });

  it.each(SPECIES)('has the colours of the species: %s', (species) => {
    const { light, view, dust, shafts, config } = make(species);
    light.render(view, 1);
    const style = crownStyle(config.render, species);
    expect(new Set(shafts().map((s) => s.tint))).toEqual(new Set([parseHex(style.lightColor)]));
    expect(new Set(dust().map((s) => s.tint))).toEqual(new Set([parseHex(style.dustColor)]));
  });

  it('moves with simulation time only: the same moment looks the same', () => {
    const { light, view, dust, shafts } = make();
    const look = () => [...dust(), ...shafts()].map((s) => [s.x, s.y, s.alpha, s.rotation]);
    light.render(view, 5);
    const then = look();
    light.render(view, 5);
    expect(look()).toEqual(then);
    light.render(view, 7);
    expect(look()).not.toEqual(then);
  });

  it('lets pollen rise, frost sink and petals drift off to the side', () => {
    const drift = (species: ArchetypeId) => {
      const { light, view, dust } = make(species);
      light.render(view, 10);
      const from = dust().map(({ x, y }) => ({ x, y }));
      light.render(view, 10.5);
      const moves = dust().map((s, i) => ({ x: s.x - from[i]!.x, y: s.y - from[i]!.y })).filter((m) => Math.hypot(m.x, m.y) < 100); // not the ones that start over
      expect(moves.length).toBeGreaterThan(dust().length * 0.8);
      const sum = (key: 'x' | 'y') => moves.reduce((all, m) => all + m[key], 0) / moves.length;
      return { x: sum('x'), y: sum('y') };
    };
    expect(drift('banyan').y).toBeLessThan(-3);
    expect(drift('spiralFir').y).toBeGreaterThan(3);
    const petals = drift('windHollow');
    expect(Math.abs(petals.x)).toBeGreaterThan(Math.abs(petals.y) * 2);
    expect(Math.sign(petals.x)).toBe(Math.sign(crownStyle(createConfig().render, 'windHollow').lean)); // the way the crown is combed
  });

  it('keeps the dust round the crown, for as long as the run takes', () => {
    const { light, view, dust, heart, config } = make('windHollow');
    const reach = config.render.crownLight.dustReach * 1.5;
    for (const time of [0, 60, 3600]) {
      light.render(view, time);
      for (const s of dust()) {
        expect(Math.hypot(s.x - heart.x, s.y - heart.y)).toBeLessThan(reach);
        expect(s.alpha).toBeGreaterThanOrEqual(0);
        expect(s.alpha).toBeLessThanOrEqual(1);
      }
    }
  });

  it('follows the DevPanel: other counts, none at all', () => {
    const { light, view, dust, shafts, config } = make();
    light.render(view, 1);
    Object.assign(config.render.crownLight, { dust: 12, shafts: 2 });
    light.render(view, 1);
    expect([dust().length, shafts().length]).toEqual([12, 2]);
    Object.assign(config.render.crownLight, { dust: 0, shafts: 0 });
    light.render(view, 1);
    expect([dust().length, shafts().length]).toEqual([0, 0]);
  });
});
