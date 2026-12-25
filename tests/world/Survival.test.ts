import { beforeEach, describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId, type GameConfig } from '../../src/config';
import { EventBus } from '../../src/core/EventBus';
import type { GameEvents } from '../../src/core/GameEvents';
import { InputManager } from '../../src/core/InputManager';
import { PlayerEntity } from '../../src/entities/player/PlayerEntity';
import { CollisionSystem } from '../../src/physics/CollisionSystem';
import { placeStreams, streamAt } from '../../src/world/AirStreams';
import { BuffField, buffIds, placeBuffs } from '../../src/world/Buffs';
import { difficultyAt, tierAt } from '../../src/world/Difficulty';
import { HazardField, beetleAt, hornetAt, placeHazards, type HazardSpot, type HazardTarget } from '../../src/world/Hazards';
import { Health } from '../../src/world/Health';
import { KillPlane, lowestSurface } from '../../src/world/KillPlane';
import { PotionField, placePotions } from '../../src/world/Potions';
import { SurvivalSystem, type SurvivalWorld } from '../../src/world/SurvivalSystem';
import { generateTree, trunkAt } from '../../src/world/TreeGenerator';

const DT = 1 / 60;
const SPECIES: ArchetypeId[] = ['banyan', 'spiralFir', 'windHollow'];
let config: GameConfig;
beforeEach(() => (config = createConfig()));

function treeOf(species: ArchetypeId = 'banyan', seed = 1337) {
  config.world.archetype = species;
  config.world.seed = seed;
  return generateTree(config.world);
}

describe('difficulty', () => {
  it('rises tier by tier up a classic climb, without a jump between them', () => {
    const c = config.survival.difficulty;
    const at = (a: number) => difficultyAt(a, 'classic', c);
    for (const f of ['spacing', 'wind', 'hazards', 'damage', 'drain'] as const) {
      const steps = [500, 3300, 5700, 8400].map((a) => at(a)[f]);
      expect(steps).toEqual([...steps].sort((p, q) => p - q));
      expect(steps[3]!).toBeGreaterThan(steps[0]!);
      for (let a = 0; a < 9000; a += 10) expect(Math.abs(at(a + 10)[f] - at(a)[f])).toBeLessThan(0.02);
    }
    expect([0, 2200, 5000, 9000].map((a) => tierAt(a, c).index)).toEqual([1, 2, 3, 4]);
  });

  it('keeps growing in endless mode, up to each factor\'s own limit', () => {
    const c = config.survival.difficulty;
    const at = (a: number) => difficultyAt(a, 'endless', c);
    expect(at(0)).toEqual({ spacing: 1, wind: 1, hazards: 1, damage: 1, drain: 1 });
    expect(at(20000).hazards).toBeGreaterThan(at(10000).hazards);
    expect(at(1e9)).toEqual(Object.fromEntries(Object.entries(c.endless).map(([k, v]) => [k, v.max])));
  });
});

describe('health', () => {
  it('has a moment of peace after a hit, and never comes back by itself', () => {
    const h = new Health(config.survival.health);
    expect(h.hurt(30)).toBe(30);
    expect(h.hurt(30)).toBe(0);
    for (let t = 0; t < 120; t += DT) h.tick(DT);
    expect(h.value).toBe(h.max - 30);
    expect(h.hurt(1000)).toBe(h.max - 30);
    expect(h.dead).toBe(true);
    expect(h.heal(50)).toBe(0); // too late
  });

  it('survives any single hit when whole, even the hardest of an endless run', () => {
    const { beetle, hornet, rockfall, lightning } = config.hazards;
    const { damage } = config.survival.difficulty.endless;
    for (const hit of [beetle, hornet, rockfall, lightning]) expect(hit.damage * damage.max).toBeLessThan(config.survival.health.max);
  });
});

describe('healing potions', () => {
  const box = (x: number, y: number) => ({ left: x - 5, right: x + 5, top: y - 5, bottom: y + 5 });

  it('stand on a branch in every stretch of a climb, clear of the buffs, the same for the same seed', () => {
    const c = config.survival.potions;
    for (const id of SPECIES) {
      for (let seed = 0; seed < 12; seed++) {
        const tree = treeOf(id, seed);
        const buffs = placeBuffs(tree, config.buffs, 0, 9240, seed);
        const potions = placePotions(tree, c, 0, 9240, seed, buffs);
        // One a stretch; now and then a stretch has room only next to a buff or the last bottle.
        const stretches = Math.round((9240 - c.minAltitude) / c.spacing);
        expect(potions.length).toBeGreaterThanOrEqual(stretches - 1);
        expect(potions.length).toBeLessThanOrEqual(stretches);
        potions.forEach((p, i) => expect((potions[i - 1]?.y ?? tree.groundY - c.minAltitude) - p.y).toBeLessThan(c.spacing * 2.5));
        expect(placePotions(tree, c, 0, 9240, seed, buffs)).toEqual(potions);
        for (const p of potions) {
          const under = tree.branches.some((b) => b.points.some((q, i) => q.x === p.x && Math.abs(q.y - b.widths[i]! / 2 - c.hover - p.y) < 1e-6));
          expect(under).toBe(true);
          for (const b of buffs) expect(Math.hypot(b.x - p.x, b.y - p.y)).toBeGreaterThanOrEqual(c.clear);
        }
      }
    }
  });

  it('stand out on the branches, not before the trunk, and never two together', () => {
    const c = config.survival.potions;
    for (const id of SPECIES) {
      for (let seed = 0; seed < 40; seed++) {
        const tree = treeOf(id, seed);
        const potions = placePotions(tree, c, 0, 9240, seed);
        potions.forEach((p, i) => {
          const trunk = trunkAt(tree, tree.groundY - (p.y + c.hover));
          expect(Math.abs(p.x - trunk.x) - trunk.halfWidth).toBeGreaterThanOrEqual(c.trunkClearance);
          if (i > 0) expect(potions[i - 1]!.y - p.y).toBeGreaterThanOrEqual(c.spacing / 3);
        });
      }
    }
  });

  it('fill an endless chunk to its top, but leave the last stretch to a summit free', () => {
    const c = config.survival.potions;
    const tops = (mode: 'classic' | 'endless') =>
      SPECIES.flatMap((id) =>
        Array.from({ length: 12 }, (_, seed) => {
          const tree = treeOf(id, seed);
          const survival = new SurvivalSystem(config, new EventBus<GameEvents>());
          survival.sync([{ index: 0, tree, species: id, from: 0, to: 9000, seed }], mode, (a) => a, true);
          return Math.max(...survival.potions.spots.map((p) => tree.groundY - p.y));
        }),
      );
    for (const top of tops('classic')) expect(top).toBeLessThan(9000 - c.summitClearance + c.hover + 60);
    const endless = tops('endless');
    for (const top of endless) expect(top).toBeGreaterThan(9000 - c.spacing * 1.25);
    expect(Math.max(...endless)).toBeGreaterThan(9000 - c.summitClearance);
  });

  it('are out of reach until touched, and gone once drunk, until the next climb', () => {
    const field = new PotionField(config.survival.potions);
    field.spots = [{ id: 1, x: 0, y: 0 }, { id: 2, x: 900, y: 0 }];
    expect(field.within(box(300, 0))).toEqual([]);
    expect(field.within(box(4, 0))).toEqual([field.spots[0]]);
    field.take(1);
    expect(field.isTaken(1)).toBe(true);
    expect(field.within(box(4, 0))).toEqual([]);
    field.reset();
    expect(field.within(box(4, 0))).toHaveLength(1);
  });
});

describe('the miasma', () => {
  const none = () => null;

  it('leaves the swamp safe until the climb is high enough, then follows it up and never sinks', () => {
    const p = new KillPlane(config.survival.killPlane);
    const { classicLag } = config.survival.killPlane;
    for (let i = 0; i < 600; i++) p.update(DT, classicLag - 10, 'classic', none);
    expect(p.active).toBe(false);
    for (let i = 0; i < 1200; i++) p.update(DT, classicLag + 1500, 'classic', none);
    expect(p.altitude).toBeCloseTo(1500, 0);
    p.update(DT, 0, 'classic', none);
    expect(p.altitude).toBeCloseTo(1500, 0);
  });

  it('rises at riseSpeed at most, whatever the climb does', () => {
    const p = new KillPlane(config.survival.killPlane);
    const before = p.altitude;
    p.update(DT, 1e6, 'classic', none);
    expect(p.altitude - before).toBeCloseTo(config.survival.killPlane.riseSpeed * DT, 6);
  });

  it('comes closer the higher an endless run is', () => {
    const p = new KillPlane(config.survival.killPlane);
    const lags = [0, 5000, 12000, 20000, 90000].map((a) => p.lag(a, 'endless'));
    expect(lags).toEqual([...lags].sort((a, b) => b - a));
    expect(lags[0]! - lags[3]!).toBeGreaterThan(1000);
  });

  it('closes in to just under the lowest layer that is left, never onto it', () => {
    const p = new KillPlane(config.survival.killPlane);
    const { classicLag, safeGap } = config.survival.killPlane;
    for (let i = 0; i < 1200; i++) p.update(DT, classicLag + 1000, 'classic', () => 1700);
    expect(p.altitude).toBeCloseTo(1700 - safeGap, 0);
  });

  it('never passes the climber on its way over an open gap, however close it follows', () => {
    const { safeGap } = config.survival.killPlane;
    config.survival.killPlane.classicLag = 500;
    const p = new KillPlane(config.survival.killPlane);
    for (let i = 0; i < 1200; i++) p.update(DT, 3000, 'classic', () => 3600); // the next branch is far over them
    expect(p.altitude).toBeCloseTo(3000 - safeGap, 0);
  });

  it('is one surface with the clouds and the tide: the higher line ends the run', () => {
    const p = new KillPlane(config.survival.killPlane);
    expect(lowestSurface(null, p)).toBeNull();
    p.reset(config.survival.killPlane.classicLag + 2000);
    expect(lowestSurface(null, p)).toMatchObject({ cause: 'miasma', altitude: 2000 });
    expect(lowestSurface({ cause: 'clouds', altitude: 500, killAltitude: 200 }, p)).toMatchObject({ cause: 'miasma' });
    const tide = { cause: 'tide', altitude: 2500, killAltitude: 2380 } as const;
    expect(lowestSurface(tide, p)).toBe(tide);
  });
});

describe('air streams', () => {
  it('cross the trunk upward, clear of the open gaps, the same for the same seed', () => {
    for (const id of SPECIES) {
      const tree = treeOf(id);
      const streams = placeStreams(tree, config.survival.streams, 0, 9240, 5);
      expect(streams.length).toBeGreaterThanOrEqual(3);
      expect(placeStreams(tree, config.survival.streams, 0, 9240, 5)).toEqual(streams);
      for (const s of streams) {
        const [first, last] = [s.points[0]!, s.points.at(-1)!];
        expect(last.y).toBeLessThan(first.y);
        expect(Math.abs(last.x - first.x)).toBeGreaterThan(900);
        for (const g of tree.terrain.gaps) expect(-last.y > g.from && -first.y < g.to).toBe(false);
      }
    }
  });

  it('are felt on their line, point the way they blow, and end at their edge', () => {
    const [s] = placeStreams(treeOf(), config.survival.streams, 0, 9240, 5);
    const mid = s!.points[10]!;
    const hit = streamAt([s!], mid.x, mid.y)!;
    expect(hit.depth).toBeCloseTo(1, 1);
    expect(Math.sign(hit.dirX)).toBe(Math.sign(s!.points.at(-1)!.x - s!.points[0]!.x));
    expect(Math.hypot(hit.dirX, hit.dirY)).toBeCloseTo(1, 6);
    expect(streamAt([s!], mid.x, mid.y - s!.radius * 1.2)).toBeNull();
  });
});

describe('buffs', () => {
  it('are at least four kinds besides the wind seeds, all found somewhere on a climb', () => {
    const found = new Set<string>();
    for (let seed = 0; seed < 30; seed++) for (const b of placeBuffs(treeOf('banyan', seed), config.buffs, 0, 9240, seed)) found.add(b.kind);
    expect(buffIds(config.buffs).length).toBeGreaterThanOrEqual(4);
    expect([...found].sort()).toEqual([...buffIds(config.buffs)].sort());
  });

  it('keep the lightning charm for where it storms, also in a later endless chunk', () => {
    const { fromAltitude } = config.buffs.kinds.lightningCharm;
    for (let seed = 0; seed < 30; seed++) {
      for (const b of placeBuffs(treeOf('banyan', seed), config.buffs, 0, 9240, seed)) if (b.kind === 'lightningCharm') expect(-b.y).toBeGreaterThan(fromAltitude);
    }
    const always = placeBuffs(treeOf(), config.buffs, 0, 3000, 1, () => 6000);
    expect(always.length).toBeGreaterThan(0);
  });

  it('work for their time, start over when found again, and are taken once', () => {
    const field = new BuffField(config.buffs);
    field.spots = [{ id: 1, kind: 'longHook', x: 0, y: 0 }];
    const box = { left: -10, right: 10, top: -10, bottom: 10 };
    expect(field.collect(box)).toHaveLength(1);
    expect(field.collect(box)).toHaveLength(0);
    const { time } = config.buffs.kinds.longHook;
    expect(field.tick(time - 1)).toEqual([]);
    expect(field.active).toMatchObject([{ id: 'longHook', share: 1 / time }]);
    field.start('longHook');
    expect(field.tick(time - 1)).toEqual([]);
    expect(field.tick(1)).toEqual(['longHook']);
    expect(field.has('longHook')).toBe(false);
  });
});

describe('hazards', () => {
  const spot = (kind: HazardSpot['kind'], extra: Partial<HazardSpot> = {}): HazardSpot => ({ id: 1, kind, x: 0, y: 0, path: [], phase: 0, ...extra });
  const target = (x: number, y: number, extra: Partial<HazardTarget> = {}): HazardTarget => ({ box: { left: x - 13, right: x + 13, top: y - 23, bottom: y + 23 }, x, y, dashing: false, safe: false, ...extra });

  it('differ by species, get denser with difficulty, and never sit in the first stretch', () => {
    const count = (id: ArchetypeId, density = 1) => {
      const kinds = { leech: 0, beetle: 0, hornet: 0, rockfall: 0 };
      for (let seed = 0; seed < 25; seed++) {
        for (const h of placeHazards(treeOf(id, seed), config.hazards, id, 0, 9240, seed, () => density)) {
          kinds[h.kind]++;
          expect(-h.y).toBeGreaterThan(config.hazards.placement.minAltitude * 0.7);
        }
      }
      return kinds;
    };
    const [banyan, fir, hollow] = SPECIES.map((id) => count(id)) as [ReturnType<typeof count>, ReturnType<typeof count>, ReturnType<typeof count>];
    expect(banyan.leech).toBeGreaterThan(banyan.hornet * 2);
    expect(fir.hornet).toBeGreaterThan(fir.leech * 2);
    expect(fir.beetle).toBe(0);
    expect(hollow.rockfall).toBeGreaterThan(hollow.leech * 2);
    const total = (k: typeof banyan) => k.leech + k.beetle + k.hornet + k.rockfall;
    expect(total(count('banyan', 2))).toBeGreaterThan(total(banyan) * 1.4);
  });

  it('a leech bites on, comes along, and falls off after enough turns, a dash, or its time', () => {
    const c = config.hazards.leech;
    const field = new HazardField(config.hazards);
    field.setSpots([spot('leech')]);
    expect(field.step(DT, target(0, -20)).map((e) => e.type)).toEqual(['cling']);
    field.step(DT, target(500, -300));
    expect(field.states[0]).toMatchObject({ x: 500, y: -300 });
    for (let i = 1; i < c.shakeTurns; i++) expect(field.turn()).toEqual([]);
    expect(field.turn().map((e) => e.type)).toEqual(['shake']);
    expect(field.clinging).toBe(0);

    field.reset();
    field.step(DT, target(0, -20));
    expect(field.step(DT, target(0, -20, { dashing: true })).map((e) => e.type)).toEqual(['shake']);
    field.reset();
    field.step(DT, target(0, -20));
    expect(field.step(c.clingTime, target(900, 0)).map((e) => e.type)).toEqual(['shake']);
  });

  it('a beetle walks its branch up and down, a hornet circles, and both hurt; a dash knocks them away', () => {
    const path = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 300, y: -20 }];
    const xs = Array.from({ length: 400 }, (_, i) => beetleAt(spot('beetle', { path }), i * 0.05, 70).x);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeCloseTo(300, 0);
    for (let i = 1; i < xs.length; i++) expect(Math.abs(xs[i]! - xs[i - 1]!)).toBeLessThanOrEqual(70 * 0.05 + 1e-6);

    for (const kind of ['beetle', 'hornet'] as const) {
      const field = new HazardField(config.hazards);
      field.setSpots([spot(kind, { path })]);
      field.step(DT, target(9999, 0));
      const { x, y } = field.states[0]!;
      const [hit] = field.step(DT, target(x + 5, y));
      expect(hit).toMatchObject({ type: 'touch', kind, dir: 1 });
      expect(field.step(DT, target(x, y, { safe: true }))).toEqual([]);
      expect(field.step(DT, target(x, y, { dashing: true })).map((e) => e.type)).toEqual(['swat']);
      expect(field.step(DT, target(x, y))).toEqual([]);
    }
    const { rangeX, rangeY } = config.hazards.hornet;
    for (let t = 0; t < 10; t += 0.1) {
      const p = hornetAt(spot('hornet'), t, config.hazards.hornet);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(rangeX);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(rangeY);
    }
  });

  it('go the same way again after a reset', () => {
    const field = new HazardField(config.hazards);
    const path = [{ x: 0, y: 0 }, { x: 400, y: 0 }];
    field.setSpots([{ ...spot('beetle'), path }, { ...spot('hornet'), id: 9 }]);
    const walk = () => Array.from({ length: 90 }, () => (field.step(DT, target(1e6, 1e6)), field.states.map((s) => [s.x, s.y, s.dir]))).at(-1);
    const first = walk();
    walk();
    field.reset();
    expect(walk()).toEqual(first);
  });

  it('a rock always warns first, for its whole warning time, and misses who steps aside', () => {
    const c = config.hazards.rockfall;
    for (const aside of [false, true]) {
      const field = new HazardField(config.hazards);
      field.setSpots([spot('rockfall')]);
      const log: { t: number; type: string }[] = [];
      for (let i = 0; i < 60 * 4; i++) {
        const x = aside && i > 20 ? c.radius + 60 : 0;
        for (const e of field.step(DT, target(x, 0))) log.push({ t: i * DT, type: e.type });
      }
      expect(log[0]!.type).toBe('warn');
      const next = log[1]!;
      expect(next.type).toBe(aside ? 'impact' : 'touch');
      expect(next.t - log[0]!.t).toBeGreaterThan(c.warning);
    }
  });
});

describe('a rock and where the climber is', () => {
  it('only comes when it can start well above the climber', () => {
    const c = config.hazards.rockfall;
    const spot: HazardSpot = { id: 0, kind: 'rockfall', x: 0, y: -2000, path: [], phase: 0 };
    const phaseAt = (y: number) => {
      const field = new HazardField(config.hazards);
      field.setSpots([spot]);
      field.step(DT, { x: 0, y, box: { left: -10, right: 10, top: y - 20, bottom: y + 20 }, dashing: false, safe: false });
      return field.states[0]!.phase;
    };
    expect(phaseAt(spot.y - c.above + 20)).toBe('active');
    expect(phaseAt(spot.y - c.above + c.headroom - 1)).toBe('active');
    expect(phaseAt(spot.y - c.above + c.headroom + 1)).toBe('warning');
    expect(phaseAt(spot.y + c.below - 1)).toBe('warning');
  });
});

describe('SurvivalSystem', () => {
  function rig(species: ArchetypeId = 'banyan') {
    const tree = treeOf(species);
    const events = new EventBus<GameEvents>();
    const log: [keyof GameEvents, unknown][] = [];
    for (const type of ['player:hurt', 'shield:break', 'buff:gain', 'buff:end', 'potion:drink', 'leech:cling', 'stream:enter', 'charm:absorb', 'rock:warn'] as const) events.on(type, (e) => log.push([type, e]));
    const { glide, dash, energy } = config.abilities;
    const collision = new CollisionSystem(tree, config.world.ground);
    const player = new PlayerEntity({ ...config.physics, glide, dash, energy, stamina: config.survival.stamina }, collision, tree.anchors, { events });
    const survival = new SurvivalSystem(config, events);
    const world: SurvivalWorld = { mode: 'classic', tree, thermalLift: 0, body: config.physics.player, running: true };
    survival.sync([{ index: 0, tree, species, from: 0, to: 9240, seed: 1 }], 'classic', (a) => a);
    const input = new InputManager(config.physics.input);
    const step = (n = 1) => {
      for (let i = 0; i < n; i++) {
        input.beginStep(DT);
        survival.prepare(player, world);
        player.update(DT, input, { x: 0, y: 0 });
        survival.step(DT, player, world);
      }
    };
    return { tree, survival, player, world, step, log, events, input };
  }

  it('makes holding on dearer high up, free in an air stream and in a dew flask\'s time', () => {
    const { survival, player, world } = rig();
    const drainAt = (x: number, y: number) => {
      player.spawn(x, y);
      survival.prepare(player, world);
      return player.mods.drain;
    };
    expect(drainAt(2500, -8800)).toBeGreaterThan(drainAt(2500, -500) * 1.4);
    const p = survival.streams[0]!.points[10]!;
    expect(drainAt(p.x, p.y)).toBe(config.survival.streams.drain);
    expect(player.mods.glideY).toBeLessThan(-100);
    expect(player.mods.dashRecovery).toBeGreaterThan(1);
    survival.gain('dewFlask', player, 0, 0);
    expect(drainAt(2500, -8800)).toBe(0);
  });

  it('turns a hit into lost health and a throw, more of it high up; the amber shield takes one', () => {
    const { survival, player, world, log } = rig();
    player.spawn(2500, -500);
    expect(survival.hurt(20, 'beetle', -1, player, world)).toBe(true);
    const low = survival.health.max - survival.health.value;
    survival.health.reset();
    player.spawn(2500, -8800);
    survival.hurt(20, 'beetle', -1, player, world);
    expect(survival.health.max - survival.health.value).toBeGreaterThan(low * 1.4);

    survival.health.reset();
    survival.gain('amberShield', player, 0, 0);
    expect(survival.hurt(20, 'beetle', -1, player, world)).toBe(false);
    expect(survival.health.value).toBe(survival.health.max);
    expect(survival.hurt(20, 'beetle', -1, player, world)).toBe(false); // the peace after it
    expect(log.map(([type]) => type)).toContain('shield:break');
    expect(survival.buffs.has('amberShield')).toBe(false);
  });

  it('the lightning charm turns one strike into wind energy', () => {
    const { survival, player } = rig();
    expect(survival.wardStrike(player)).toBe(false);
    player.energy.drain(100);
    survival.gain('lightningCharm', player, 0, 0);
    survival.gain('amberShield', player, 0, 0);
    expect(survival.wardStrike(player)).toBe(true);
    expect(player.energy.value).toBe(player.energy.max);
    expect(survival.buffs.has('amberShield')).toBe(true); // the charm goes first
  });

  it('the amber shield, and the moment of peace after a hit, keep a strike off altogether', () => {
    const { survival, player, log } = rig();
    survival.gain('amberShield', player, 0, 0);
    expect(survival.wardStrike(player)).toBe(true);
    expect(survival.buffs.has('amberShield')).toBe(false);
    expect(log.filter(([type]) => type === 'shield:break')).toHaveLength(1);
    expect(survival.wardStrike(player)).toBe(true);
    for (let t = 0; t <= config.survival.health.invulnerable + DT; t += DT) survival.health.tick(DT);
    expect(survival.wardStrike(player)).toBe(false);
  });

  it('picks up what the climber touches', () => {
    const { survival, player, step, log } = rig();
    const spot = survival.buffs.spots[0]!;
    player.spawn(spot.x, spot.y + 20);
    step();
    expect(log.filter(([type]) => type === 'buff:gain')).toHaveLength(1);
    expect(survival.buffs.isTaken(spot.id)).toBe(true);
  });

  it('drinks a potion when hurt, and only as much of it as was missing', () => {
    const { survival, player, world, step, log } = rig();
    const { heal } = config.survival.potions;
    const [first, second] = [survival.potions.spots[0]!, survival.potions.spots[1]!];
    const drunk = () => log.filter(([type]) => type === 'potion:drink').map(([, e]) => e);
    survival.health.hurt(heal + 20);
    player.spawn(first.x, first.y);
    step();
    expect(survival.health.value).toBe(survival.health.max - 20);
    expect(survival.potions.isTaken(first.id)).toBe(true);
    step(30);
    expect(drunk()).toEqual([{ x: first.x, y: first.y, amount: heal, share: heal / survival.health.max }]);
    player.spawn(second.x, second.y);
    survival.step(DT, player, world);
    expect(survival.health.value).toBe(survival.health.max);
    expect(drunk()[1]).toMatchObject({ amount: 20 });
  });

  it('tells nobody who is hurt that they are in full health, even with potions set to give nothing', () => {
    const { survival, player, step } = rig();
    config.survival.potions.heal = 0;
    survival.health.hurt(20);
    const spot = survival.potions.spots[0]!;
    player.spawn(spot.x, spot.y);
    step();
    expect(survival.potions.isTaken(spot.id)).toBe(false);
    expect(survival.spare).toBe(false);
  });

  it('leaves a potion standing in full health, and says so while it is in reach', () => {
    const { survival, player, step, log } = rig();
    const spot = survival.potions.spots[0]!;
    player.spawn(spot.x, spot.y);
    step();
    expect(survival.potions.isTaken(spot.id)).toBe(false);
    expect(survival.spare).toBe(true);
    expect(log.some(([type]) => type === 'potion:drink')).toBe(false);
    player.spawn(spot.x, spot.y - 2000);
    step();
    expect(survival.spare).toBe(false);
  });

  it('gives health back for nothing else: not for rest in a hollow, nor for a dew flask', () => {
    const { survival, player, world, tree } = rig('windHollow');
    const h = tree.decor.hollows[0]!;
    survival.health.hurt(40);
    player.spawn(h.x, h.y);
    for (let t = 0; t < 20; t += DT) survival.health.tick(DT);
    survival.prepare(player, world);
    survival.gain('dewFlask', player, h.x, h.y);
    expect(survival.resting).toBe(true);
    expect(survival.health.value).toBe(survival.health.max - 40);
  });

  it('rests in a hollow: stamina comes back even on the vine', () => {
    const { survival, player, world, tree } = rig('windHollow');
    const h = tree.decor.hollows[0]!;
    player.spawn(h.x, h.y);
    survival.prepare(player, world);
    expect(player.mods.resting).toBe(true);
  });

  it('keeps what was taken when endless chunks come and go, with ids of their own', () => {
    const { survival, tree } = rig();
    const taken = survival.buffs.spots[0]!;
    survival.buffs.collect({ left: taken.x, right: taken.x, top: taken.y, bottom: taken.y });
    const drunk = survival.potions.spots[0]!.id;
    survival.potions.take(drunk);
    const stretch = (index: number) => ({ index, tree, species: 'banyan' as const, from: 0, to: 9240, seed: index });
    survival.sync([stretch(0), stretch(1)], 'endless', (a) => a);
    const ids = [...survival.buffs.spots, ...survival.hazards.states.map((s) => s.spot), ...survival.streams].map((s) => s.id);
    expect(survival.buffs.isTaken(taken.id)).toBe(true);
    expect(new Set(survival.buffs.spots.map((s) => s.id)).size).toBe(survival.buffs.spots.length);
    expect(ids.some((id) => id >= 100000)).toBe(true);
    expect(survival.potions.isTaken(drunk)).toBe(true);
    expect(new Set(survival.potions.spots.map((s) => s.id)).size).toBe(survival.potions.spots.length);
    survival.sync([stretch(1)], 'endless', (a) => a);
    expect(survival.buffs.spots.every((s) => s.id >= 100000)).toBe(true);
    expect(survival.potions.spots.every((s) => s.id >= 100000)).toBe(true);
  });

  it('puts nothing of the old tree on a new one', () => {
    const survival = new SurvivalSystem(config, new EventBus<GameEvents>());
    const plant = (species: ArchetypeId, fresh: boolean) => {
      const tree = treeOf(species);
      survival.sync([{ index: 0, tree, species, from: 0, to: 9200, seed: 1337 }], 'classic', (a) => a, fresh);
      return placeHazards(tree, config.hazards, species, 0, 9200, 1337, (a) => difficultyAt(a, 'classic', config.survival.difficulty).hazards);
    };
    plant('banyan', true);
    survival.buffs.collect({ left: -1e5, right: 1e5, top: -1e5, bottom: 1e5 });
    for (const s of survival.potions.spots) survival.potions.take(s.id);
    const fir = plant('spiralFir', true);
    expect(survival.hazards.states.map((s) => s.spot)).toEqual(fir);
    expect(survival.hazards.states.some((s) => s.spot.kind === 'beetle')).toBe(false);
    expect(survival.buffs.spots.some((s) => survival.buffs.isTaken(s.id))).toBe(false);
    expect(survival.potions.spots.some((s) => survival.potions.isTaken(s.id))).toBe(false);
  });

  it('is whole again after a reset', () => {
    const { survival, player, world } = rig();
    survival.gain('longHook', player, 0, 0);
    survival.hurt(20, 'beetle', 1, player, world);
    survival.potions.take(survival.potions.spots[0]!.id);
    survival.reset();
    expect(survival.potions.isTaken(survival.potions.spots[0]!.id)).toBe(false);
    expect(survival.health.value).toBe(survival.health.max);
    expect(survival.buffs.active).toEqual([]);
    expect(survival.plane.active).toBe(false);
  });
});
