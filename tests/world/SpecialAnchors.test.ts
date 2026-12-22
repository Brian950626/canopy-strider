import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId } from '../../src/config';
import { EventBus } from '../../src/core/EventBus';
import { InputManager } from '../../src/core/InputManager';
import { PlayerEntity } from '../../src/entities/player/PlayerEntity';
import { CollisionSystem } from '../../src/physics/CollisionSystem';
import type { GameEvents } from '../../src/core/GameEvents';
import type { Vec2 } from '../../src/core/MathUtils';
import type { AnchorPoint } from '../../src/entities/player/Grapple';
import type { PlayerStateId } from '../../src/entities/player/PlayerStateMachine';
import { SpecialAnchors, placeSpecials, type SpecialPlayer, type SpecialSpot } from '../../src/world/SpecialAnchors';
import { generateTree, type TreeData } from '../../src/world/TreeGenerator';

const DT = 1 / 60;
const ARCHETYPES = Object.keys(createConfig().world.archetypes) as ArchetypeId[];

function treeOf(archetype: ArchetypeId, seed = 1337): TreeData {
  const world = createConfig().world;
  world.archetype = archetype;
  world.seed = seed;
  return generateTree(world);
}

function place(tree: TreeData, mutate?: (cfg: ReturnType<typeof createConfig>['world']['specialAnchors']) => void) {
  const config = createConfig();
  mutate?.(config.world.specialAnchors);
  return placeSpecials(tree, config.world.specialAnchors, config.weather.storm, tree.seed);
}

/** A stand-in for PlayerEntity: a vine that can be hooked and let go of by hand. */
class FakePlayer implements SpecialPlayer {
  anchor: AnchorPoint | null = null;
  state: PlayerStateId = 'airborne';
  stunned = false;
  body = { vel: { x: 0, y: 0 } as Vec2 };
  refilled = 0;
  dashesRefreshed = 0;
  anchors: readonly AnchorPoint[] = [];
  energy = {
    charge: (amount: number) => {
      this.refilled += amount;
      return amount;
    },
  };
  hook(anchor: AnchorPoint): void {
    this.anchor = anchor;
    this.state = 'swinging';
  }
  letGo(state: PlayerStateId = 'airborne'): void {
    this.anchor = null;
    this.state = state;
  }
  dropVine(): void {
    if (this.anchor) this.letGo();
  }
  refreshAirDashes(): void {
    this.dashesRefreshed += 1;
  }
  setAnchors(anchors: readonly AnchorPoint[]): void {
    this.anchors = anchors;
  }
}

/** Three anchors, one of each kind, on a tiny hand-made tree. */
function rig() {
  const settings = createConfig().world.specialAnchors;
  const anchors: AnchorPoint[] = [
    { id: 0, x: 0, y: -1000 },
    { id: 1, x: 100, y: -1200 },
    { id: 2, x: 200, y: -7000 },
    { id: 3, x: 300, y: -1400 },
  ];
  const spots: SpecialSpot[] = [
    { anchorId: 1, branchId: 1, kind: 'spring', x: 100, y: -1200 },
    { anchorId: 3, branchId: 3, kind: 'deadwood', x: 300, y: -1400 },
    { anchorId: 2, branchId: 2, kind: 'rod', x: 200, y: -7000 },
  ];
  const events = new EventBus<GameEvents>();
  const log: { type: keyof GameEvents; payload: unknown }[] = [];
  for (const type of ['special:hook', 'spring:launch', 'deadwood:escape', 'deadwood:snap', 'rod:charged', 'rod:strike', 'rod:discharge'] as const) {
    events.on(type, (payload) => log.push({ type, payload }));
  }
  const specials = new SpecialAnchors(settings, events);
  specials.setup(spots, anchors);
  const player = new FakePlayer();
  const step = (n = 1, storm = 0) => {
    for (let i = 0; i < n; i++) specials.update(DT, player, storm);
  };
  /** Steps to hang for at least `seconds`. */
  const hang = (seconds: number) => step(Math.ceil(seconds / DT) + 1);
  return { settings, anchors, specials, player, step, hang, log, events, types: () => log.map((e) => e.type) };
}

describe('placeSpecials', () => {
  it.each(ARCHETYPES)('is deterministic and gives each anchor at most one kind (%s)', (archetype) => {
    const tree = treeOf(archetype);
    const a = place(tree);
    const b = place(tree);
    expect(a).toEqual(b);
    const ids = a.map((s) => s.anchorId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of a) {
      const anchor = tree.anchors[s.anchorId]!;
      expect({ x: s.x, y: s.y }).toEqual({ x: anchor.x, y: anchor.y });
      expect(s.branchId).toBe(anchor.branchId);
    }
  });

  it.each(ARCHETYPES)('places every kind, never on a crossbar (%s)', (archetype) => {
    const tree = treeOf(archetype);
    const spots = place(tree);
    for (const kind of ['spring', 'deadwood', 'rod'] as const) expect(spots.some((s) => s.kind === kind), kind).toBe(true);
    const crossbars = new Set(tree.branches.filter((b) => b.kind === 'crossbar').map((b) => b.id));
    for (const s of spots) expect(crossbars.has(s.branchId)).toBe(false);
  });

  it.each(ARCHETYPES)('puts copper blossoms on tip anchors inside the storm band, spread out (%s)', (archetype) => {
    const tree = treeOf(archetype);
    const { weather, world } = createConfig();
    const rods = place(tree).filter((s) => s.kind === 'rod');
    expect(rods.length).toBe(world.specialAnchors.rodCount);
    for (const r of rods) {
      const altitude = tree.groundY - r.y;
      expect(altitude).toBeGreaterThanOrEqual(weather.storm.fromAltitude);
      expect(altitude).toBeLessThanOrEqual(weather.storm.toAltitude);
      expect(tree.anchors[r.anchorId]!.kind).toBe('tip');
    }
    // One per equal slice of the band, not bunched at one end.
    const from = weather.storm.fromAltitude;
    const slice = (weather.storm.toAltitude - from) / rods.length;
    const slices = rods.map((r) => Math.min(Math.floor((tree.groundY - r.y - from) / slice), rods.length - 1));
    expect(new Set(slices).size).toBe(rods.length);
  });

  it.each(ARCHETYPES)('keeps springs and dead twigs above their minimum altitudes, one dead twig per branch (%s)', (archetype) => {
    const tree = treeOf(archetype);
    const cfg = createConfig().world.specialAnchors;
    const spots = place(tree);
    const dead = spots.filter((s) => s.kind === 'deadwood');
    for (const s of dead) expect(tree.groundY - s.y).toBeGreaterThanOrEqual(cfg.deadwoodMinAltitude);
    for (const s of spots.filter((x) => x.kind === 'spring')) expect(tree.groundY - s.y).toBeGreaterThanOrEqual(cfg.springMinAltitude);
    expect(new Set(dead.map((s) => s.branchId)).size).toBe(dead.length);
  });

  it('places none of a kind whose share or count is 0', () => {
    const tree = treeOf('banyan');
    const spots = place(tree, (cfg) => {
      cfg.springShare = 0;
      cfg.deadwoodShare = 0;
      cfg.rodCount = 0;
    });
    expect(spots).toEqual([]);
  });

  it('caps the shares: every eligible anchor at most, never more', () => {
    const tree = treeOf('spiralFir');
    const spots = place(tree, (cfg) => {
      cfg.springShare = 5;
      cfg.deadwoodShare = 5;
    });
    expect(spots.length).toBeLessThanOrEqual(tree.anchors.length);
  });
});

describe('SpecialAnchors: spring bud', () => {
  it('flings the player on when let go of in the air, then recharges', () => {
    const r = rig();
    r.player.hook(r.anchors[1]!);
    r.step();
    expect(r.types()).toEqual(['special:hook']);
    r.hang(r.settings.springMinHang);
    r.player.body.vel = { x: 600, y: -200 };
    const before = Math.hypot(600, -200);
    r.player.letGo();
    r.step();
    expect(r.log.find((e) => e.type === 'spring:launch')).toBeDefined();
    const { vel } = r.player.body;
    expect(Math.hypot(vel.x, vel.y)).toBeGreaterThan(before);
    expect(vel.x).toBeGreaterThan(600); // along the swing
    expect(vel.y).toBeLessThan(-200); // and up
    expect(r.specials.stateOf(1)?.phase).toBe('recharging');

    // While recharging it is an ordinary anchor: no second fling.
    r.player.hook(r.anchors[1]!);
    r.hang(r.settings.springMinHang);
    r.player.letGo();
    r.step();
    expect(r.log.filter((e) => e.type === 'spring:launch')).toHaveLength(1);
    r.hang(r.settings.springRecharge);
    expect(r.specials.stateOf(1)?.phase).toBe('ready');
  });

  it('needs springMinHang on the vine: a tap-hook flings nothing and keeps the bud ready', () => {
    const r = rig();
    r.player.hook(r.anchors[1]!);
    r.step();
    r.player.letGo();
    r.step();
    expect(r.types()).not.toContain('spring:launch');
    expect(r.specials.stateOf(1)?.phase).toBe('ready');
  });

  it('never flings faster than springMaxSpeed, unless the swing already was', () => {
    const r = rig();
    r.player.hook(r.anchors[1]!);
    r.hang(r.settings.springMinHang);
    r.player.body.vel = { x: r.settings.springMaxSpeed - 10, y: 0 };
    r.player.letGo();
    r.step();
    expect(Math.hypot(r.player.body.vel.x, r.player.body.vel.y)).toBeCloseTo(r.settings.springMaxSpeed, 6);

    const fast = rig();
    fast.player.hook(fast.anchors[1]!);
    fast.hang(fast.settings.springMinHang);
    fast.player.body.vel = { x: fast.settings.springMaxSpeed + 500, y: 0 };
    fast.player.letGo();
    fast.step();
    expect(Math.hypot(fast.player.body.vel.x, fast.player.body.vel.y)).toBeCloseTo(fast.settings.springMaxSpeed + 500, 6);
  });

  it('never adds downward speed: letting go on the down-swing only flings sideways and up', () => {
    const r = rig();
    r.player.hook(r.anchors[1]!);
    r.hang(r.settings.springMinHang);
    r.player.body.vel = { x: 300, y: 400 };
    r.player.letGo();
    r.step();
    expect(r.player.body.vel.y).toBeLessThan(400);
    expect(r.player.body.vel.x).toBeGreaterThan(300);
  });

  it('launches straight up from a standstill, with no NaN', () => {
    const r = rig();
    r.player.hook(r.anchors[1]!);
    r.hang(r.settings.springMinHang);
    r.player.letGo();
    r.step();
    expect(r.player.body.vel.x).toBe(0);
    expect(r.player.body.vel.y).toBeLessThan(0);
  });

  it('does not fling a player who let go onto the ground or was knocked off', () => {
    const r = rig();
    r.player.hook(r.anchors[1]!);
    r.hang(r.settings.springMinHang);
    r.player.letGo('grounded');
    r.step();
    r.player.hook(r.anchors[1]!);
    r.hang(r.settings.springMinHang);
    r.player.stunned = true;
    r.player.letGo();
    r.step();
    expect(r.types()).not.toContain('spring:launch');
    expect(r.specials.stateOf(1)?.phase).toBe('ready');
  });
});

describe('SpecialAnchors: dead twig', () => {
  it('snaps under a player still hanging from it, cuts the vine, and regrows', () => {
    const r = rig();
    let anchorAtSnap: AnchorPoint | null | undefined;
    r.log.length = 0;
    r.player.hook(r.anchors[3]!);
    r.step();
    expect(r.specials.stateOf(3)?.phase).toBe('cracking');
    const off = r.events.on('deadwood:snap', () => (anchorAtSnap = r.player.anchor));
    r.hang(r.settings.deadwoodBreakTime);
    off();
    expect(anchorAtSnap?.id).toBe(3); // reported before the vine is cut
    expect(r.player.anchor).toBeNull();
    expect(r.log.find((e) => e.type === 'deadwood:snap')?.payload).toMatchObject({ id: 3, holding: true });
    expect(r.types()).not.toContain('deadwood:escape');
    expect(r.specials.stateOf(3)?.phase).toBe('broken');
    expect(r.player.anchors.map((a) => a.id)).not.toContain(3);
    expect(r.specials.hookable.map((a) => a.id)).toEqual([0, 1, 2]);

    r.hang(r.settings.deadwoodRegrowTime);
    expect(r.specials.stateOf(3)?.phase).toBe('ready');
    expect(r.player.anchors.map((a) => a.id)).toContain(3);
  });

  it('counts letting go in time as an escape, once per crack, and still snaps afterwards', () => {
    const r = rig();
    r.player.hook(r.anchors[3]!);
    r.hang(r.settings.deadwoodMinHang);
    r.player.letGo();
    r.step();
    r.player.hook(r.anchors[3]!); // grab it again while it is still cracking
    r.hang(r.settings.deadwoodMinHang);
    r.player.letGo();
    r.step();
    expect(r.log.filter((e) => e.type === 'deadwood:escape')).toHaveLength(1);
    r.hang(r.settings.deadwoodBreakTime);
    expect(r.log.find((e) => e.type === 'deadwood:snap')?.payload).toMatchObject({ holding: false });
  });

  it('needs deadwoodMinHang on the vine: a tap-hook is no escape, but still cracks the twig', () => {
    const r = rig();
    r.player.hook(r.anchors[3]!);
    r.step();
    r.player.letGo();
    r.step();
    expect(r.types()).not.toContain('deadwood:escape');
    expect(r.specials.stateOf(3)?.phase).toBe('cracking');
  });

  it('does not count letting go onto the ground as an escape (a twig in reach of the swamp)', () => {
    const r = rig();
    r.player.hook(r.anchors[3]!);
    r.hang(r.settings.deadwoodMinHang);
    r.player.letGo('grounded');
    r.step();
    expect(r.types()).not.toContain('deadwood:escape');
  });

  it('does not count being knocked off as an escape', () => {
    const r = rig();
    r.player.hook(r.anchors[3]!);
    r.hang(r.settings.deadwoodMinHang);
    r.player.stunned = true;
    r.player.letGo();
    r.step();
    expect(r.types()).not.toContain('deadwood:escape');
  });
});

describe('SpecialAnchors: copper blossom', () => {
  it('charges with the storm and announces a full charge once', () => {
    const r = rig();
    r.step(10, 0);
    expect(r.specials.stateOf(2)?.charge).toBe(0);
    const full = Math.ceil(1 / r.settings.rodChargeRate / DT) + 2;
    r.step(full, 1);
    expect(r.specials.stateOf(2)?.charge).toBe(1);
    expect(r.log.filter((e) => e.type === 'rod:charged')).toHaveLength(1);
  });

  it('discharges into the player when hooked charged: energy and air dashes back, charge spent', () => {
    const r = rig();
    r.specials.chargeRods();
    r.player.hook(r.anchors[2]!);
    r.step();
    expect(r.player.refilled).toBe(r.settings.rodDischargeEnergy); // charged past any recharge pause
    expect(r.player.dashesRefreshed).toBe(1);
    expect(r.specials.stateOf(2)?.charge).toBe(0);
    expect(r.types()).toContain('rod:discharge');
  });

  it('does nothing special when hooked uncharged', () => {
    const r = rig();
    r.player.hook(r.anchors[2]!);
    r.step();
    expect(r.player.refilled).toBe(0);
    expect(r.types()).not.toContain('rod:discharge');
  });

  it('draws a strike aimed near it when the player is at its height, and is charged by it', () => {
    const r = rig();
    const rodY = -7000;
    const attracted = r.specials.attractStrike(200 + r.settings.rodAttractRadius - 5, rodY + 100);
    expect(attracted?.spot.anchorId).toBe(2);
    expect(r.specials.attractStrike(200 + r.settings.rodAttractRadius + 5, rodY)).toBeNull(); // too far aside
    expect(r.specials.attractStrike(200, rodY + r.settings.rodAttractHeight + 5)).toBeNull(); // player far below
    r.specials.strikeRod(2);
    expect(r.specials.stateOf(2)?.charge).toBe(1);
    expect(r.types()).toEqual(['rod:strike', 'rod:charged']);
  });

  it('only rods draw strikes', () => {
    const r = rig();
    expect(r.specials.attractStrike(100, -1200)).toBeNull(); // the spring bud
  });
});

describe('SpecialAnchors lifecycle', () => {
  it('reset regrows, recharges, empties the rods and forgets the vine without effects', () => {
    const r = rig();
    // A spent spring, a broken twig and a charged rod.
    r.player.hook(r.anchors[1]!);
    r.hang(r.settings.springMinHang);
    r.player.letGo();
    r.step();
    r.player.hook(r.anchors[3]!);
    r.hang(r.settings.deadwoodBreakTime);
    r.specials.chargeRods();
    expect(r.specials.stateOf(1)?.phase).toBe('recharging');
    expect(r.specials.stateOf(3)?.phase).toBe('broken');
    expect(r.specials.hookable).toHaveLength(3);

    r.player.hook(r.anchors[0]!);
    r.step();
    r.specials.reset();
    r.player.letGo();
    r.step();
    expect(r.specials.stateOf(1)?.phase).toBe('ready');
    expect(r.specials.stateOf(3)?.phase).toBe('ready');
    expect(r.specials.stateOf(2)?.charge).toBe(0);
    expect(r.specials.hookable).toHaveLength(4);
    expect(r.player.anchors).toHaveLength(4);
  });

  it('adoptHook takes the current vine as already hooked: re-marking mid-swing fires no second hook', () => {
    const r = rig();
    r.player.hook(r.anchors[3]!);
    r.step();
    expect(r.types().filter((x) => x === 'special:hook')).toHaveLength(1);
    r.specials.setup(r.specials.spots.map((s) => s.spot), r.anchors); // DevPanel re-mark
    r.specials.adoptHook(3);
    r.step();
    expect(r.types().filter((x) => x === 'special:hook')).toHaveLength(1);
    expect(r.specials.stateOf(3)?.phase).toBe('ready'); // re-marked fresh, not cracked by a phantom hook
  });

  it('forgetHook drops the vine from memory: the next let-go has no effect (knocked off, teleported)', () => {
    const r = rig();
    r.player.hook(r.anchors[1]!);
    r.hang(r.settings.springMinHang);
    r.specials.forgetHook();
    r.player.letGo();
    r.step();
    expect(r.types()).not.toContain('spring:launch');
  });

  it('a new tree replaces the spots and hands every anchor back', () => {
    const r = rig();
    r.player.hook(r.anchors[3]!);
    r.hang(r.settings.deadwoodBreakTime);
    expect(r.specials.hookable).toHaveLength(3);
    r.specials.setup([], r.anchors);
    expect(r.specials.hookable).toHaveLength(4);
    expect(r.specials.kindOf(3)).toBeNull();
  });

  it('knows the kind of each special anchor', () => {
    const r = rig();
    expect(r.specials.kindOf(1)).toBe('spring');
    expect(r.specials.kindOf(2)).toBe('rod');
    expect(r.specials.kindOf(3)).toBe('deadwood');
    expect(r.specials.kindOf(0)).toBeNull();
  });
});

describe('SpecialAnchors with the real player', () => {
  function realRig(kind: 'spring' | 'deadwood' | null) {
    const config = createConfig();
    const { glide, dash, energy } = config.abilities;
    const physics = { ...config.physics, glide, dash, energy };
    const input = new InputManager(physics.input);
    const world = new CollisionSystem({ groundY: 0, branches: [] }, { halfWidth: 4000 });
    const pivot: AnchorPoint = { id: 0, x: 0, y: -1000 };
    const events = new EventBus<GameEvents>();
    const player = new PlayerEntity(physics, world, [pivot], { events });
    const specials = new SpecialAnchors(config.world.specialAnchors, events);
    specials.setup(kind ? [{ anchorId: 0, branchId: 0, kind, x: pivot.x, y: pivot.y }] : [], [pivot]);
    const aim = { x: pivot.x, y: pivot.y };
    const step = (n = 1) => {
      for (let i = 0; i < n; i++) {
        input.beginStep(DT);
        player.update(DT, input, aim);
        specials.update(DT, player, 0);
      }
    };
    player.spawn(-300, -1000 + physics.player.height / 2);
    input.press('grapple');
    step();
    expect(player.state).toBe('swinging');
    return { config, input, player, specials, step, events };
  }

  it('a dead twig cuts a real swing after deadwoodBreakTime and cannot be hooked again until it regrows', () => {
    const r = realRig('deadwood');
    const s = r.config.world.specialAnchors;
    r.step(Math.ceil(s.deadwoodBreakTime / DT) + 1);
    expect(r.player.state).toBe('airborne');
    expect(r.player.anchor).toBeNull();
    r.input.release('grapple');
    r.step();
    r.input.press('grapple');
    r.step();
    expect(r.player.state).not.toBe('swinging'); // broken: nothing to hook
  });

  it('a spring bud flings a real up-swing faster and higher than the same let-go from a plain anchor', () => {
    const letGo = (r: ReturnType<typeof realRig>) => {
      // Through the bottom and up the far side: let go while rising, the moment the spring rewards.
      for (let i = 0; i < 120 && !(r.player.body.vel.y < -200 && r.player.body.vel.x > 0); i++) r.step();
      expect(r.player.body.vel.y).toBeLessThan(-200);
      r.input.release('grapple');
      r.step();
      return { ...r.player.body.vel };
    };
    const spring = realRig('spring');
    let launch: GameEvents['spring:launch'] | null = null;
    spring.events.on('spring:launch', (e) => (launch = e));
    const flung = letGo(spring);
    const plain = letGo(realRig(null));
    expect(launch).not.toBeNull();
    expect(Math.hypot(flung.x, flung.y)).toBeGreaterThan(Math.hypot(plain.x, plain.y));
    expect(flung.y).toBeLessThan(plain.y); // more upward
    expect(spring.player.state).toBe('airborne');
  });
});

describe('SpecialAnchors.sync (endless chunks streaming in and out)', () => {
  it('keeps the live state of anchors still there, adds new ones fresh and drops recycled ones', () => {
    const r = rig();
    r.player.hook(r.anchors[3]!);
    r.step(); // twig 3 cracking
    r.specials.chargeRods(); // rod 2 charged
    const extra: AnchorPoint = { id: 100005, x: 0, y: -9800 };
    const spots = r.specials.spots.map((s) => s.spot).filter((s) => s.anchorId !== 1); // spring 1 recycled
    spots.push({ anchorId: 100005, branchId: 100000, kind: 'spring', x: 0, y: -9800 });
    r.specials.sync(spots, [...r.anchors.filter((a) => a.id !== 1), extra]);
    expect(r.specials.stateOf(3)?.phase).toBe('cracking');
    expect(r.specials.stateOf(2)?.charge).toBe(1);
    expect(r.specials.stateOf(1)).toBeUndefined();
    expect(r.specials.stateOf(100005)?.phase).toBe('ready');
    expect(r.specials.hookable.map((a) => a.id).sort((p, q) => p - q)).toEqual([0, 2, 3, 100005]);
    r.step(); // no phantom hook from the sync; the player is handed the new list
    expect(r.types().filter((x) => x === 'special:hook')).toHaveLength(1);
    expect(r.player.anchors.map((a) => a.id)).toContain(100005);
  });

  it('keeps a broken twig out of the hookable list across a sync', () => {
    const r = rig();
    r.player.hook(r.anchors[3]!);
    r.hang(r.settings.deadwoodBreakTime);
    r.specials.sync(r.specials.spots.map((s) => s.spot), r.anchors);
    expect(r.specials.hookable.map((a) => a.id)).not.toContain(3);
  });
});
