import { describe, expect, it } from 'vitest';
import { createConfig } from '../../../src/config';
import { EventBus } from '../../../src/core/EventBus';
import type { GameEvents } from '../../../src/core/GameEvents';
import { InputManager } from '../../../src/core/InputManager';
import { PlayerEntity } from '../../../src/entities/player/PlayerEntity';
import { Stamina } from '../../../src/entities/player/Stamina';
import { CollisionSystem } from '../../../src/physics/CollisionSystem';

const DT = 1 / 60;
const settings = () => createConfig().survival.stamina;

describe('Stamina', () => {
  it('goes down by the second while hanging, faster while reeling in, and comes back on a branch', () => {
    const s = settings();
    const st = new Stamina(s);
    for (let i = 0; i < 60; i++) st.tick(DT, 'swing');
    expect(st.value).toBeCloseTo(s.max - s.swingDrain, 6);
    for (let i = 0; i < 60; i++) st.tick(DT, 'reel', 2);
    expect(st.value).toBeCloseTo(s.max - s.swingDrain - 2 * s.reelDrain, 6);
    for (let i = 0; i < 60; i++) st.tick(DT, 'ground');
    expect(st.value).toBe(s.max);
  });

  it('runs out once, and holds again only after holdFrom is back', () => {
    const s = settings();
    const st = new Stamina(s);
    st.spend(s.max - 0.01);
    expect(st.tick(DT, 'glide')).toBe(true);
    expect(st.exhausted).toBe(true);
    st.refill(s.holdFrom - 1);
    expect(st.exhausted).toBe(true);
    st.refill(1);
    expect(st.exhausted).toBe(false);
  });

  it('costs nothing at a drain of 0, and in the air comes back only after a pause', () => {
    const s = settings();
    const st = new Stamina(s);
    st.tick(1, 'swing');
    const low = st.value;
    st.tick(1, 'swing', 0);
    expect(st.value).toBe(low);
    st.tick(s.airDelay * 0.9, 'air');
    expect(st.value).toBe(low);
    st.tick(s.airDelay, 'air');
    expect(st.value).toBeGreaterThan(low);
  });
});

describe('a climber with stamina', () => {
  function rig() {
    const config = createConfig();
    const { glide, dash, energy } = config.abilities;
    const world = new CollisionSystem({ groundY: 0, branches: [] }, config.world.ground);
    const events = new EventBus<GameEvents>();
    const anchor = { id: 1, x: 0, y: -900 };
    const player = new PlayerEntity({ ...config.physics, glide, dash, energy, stamina: config.survival.stamina }, world, [anchor], { events });
    const input = new InputManager(config.physics.input);
    const step = (n = 1) => {
      for (let i = 0; i < n; i++) {
        input.beginStep(DT);
        player.update(DT, input, anchor);
      }
    };
    return { config, player, input, step, events, anchor };
  }

  it('lets go of the vine when it runs out, says so, and cannot hook again at once', () => {
    const { player, input, step, events } = rig();
    const slips: unknown[] = [];
    const denied: unknown[] = [];
    events.on('stamina:slip', (e) => slips.push(e));
    events.on('stamina:denied', (e) => denied.push(e));
    player.spawn(100, -500);
    input.press('grapple');
    step();
    expect(player.state).toBe('swinging');
    player.stamina!.spend(player.stamina!.value - 0.05);
    step(2);
    expect(player.state).toBe('airborne');
    expect(slips).toHaveLength(1);
    input.release('grapple');
    step();
    input.press('grapple');
    step();
    expect(player.state).toBe('airborne');
    expect(denied).toHaveLength(1);
  });

  it('pays for a dash, and folds the glider when it runs out', () => {
    const { config, player, input, step } = rig();
    player.spawn(100, -4000);
    input.press('dash');
    step();
    expect(player.state).toBe('dashing');
    expect(player.stamina!.value).toBeCloseTo(config.survival.stamina.max - config.survival.stamina.dashCost, 6);
    input.release('dash');
    step(20);
    input.press('jump');
    step(12);
    expect(player.state).toBe('gliding');
    player.stamina!.spend(player.stamina!.value - 0.05);
    step(2);
    expect(player.state).toBe('airborne');
    step(20);
    expect(player.state).toBe('airborne'); // still held, but no strength to open it
  });

  it('hangs for free in a hollow, runs slower with a leech, and hooks further with a longer hook', () => {
    const { config, player, input, step, anchor } = rig();
    player.spawn(100, -500);
    player.stamina!.spend(50);
    input.press('grapple');
    player.mods.resting = true;
    step(30);
    expect(player.state).toBe('swinging');
    expect(player.stamina!.value).toBeGreaterThan(70);

    player.spawn(0, 0);
    player.mods.speed = 0.5;
    input.release('grapple');
    input.press('right');
    step(60);
    expect(player.body.vel.x).toBeCloseTo(config.physics.player.runSpeed * 0.5, 0);
    input.release('right');

    player.spawn(0, anchor.y + config.physics.grapple.maxRange * 1.2);
    step();
    expect(player.aimTarget).toBeNull();
    player.spawn(0, anchor.y + config.physics.grapple.maxRange * 1.2);
    player.mods.grappleRange = 1.35;
    step();
    expect(player.aimTarget).toEqual(anchor);
  });
});
