import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { InputManager } from '../../src/core/InputManager';
import { PlayerEntity } from '../../src/entities/player/PlayerEntity';
import { CollisionSystem } from '../../src/physics/CollisionSystem';
import { resolveStrike, strikePlayer } from '../../src/world/LightningStrike';

/** One flat branch, top edge at y = -310 from x = 100 to 400. */
const world = new CollisionSystem(
  { groundY: 0, branches: [{ id: 3, points: [{ x: 100, y: -300 }, { x: 400, y: -300 }], widths: [20, 20] }] },
  { halfWidth: 1000 },
);
const settings = { hitRadius: 70, coverHeight: 240 };

describe('resolveStrike', () => {
  it('misses a player outside the bolt column', () => {
    expect(resolveStrike(0, { x: 71, headY: -50, facing: 1 }, world, settings)).toEqual({ kind: 'miss' });
    expect(resolveStrike(0, { x: -71, headY: -50, facing: 1 }, world, settings)).toEqual({ kind: 'miss' });
  });

  it('hits a player in the column with nothing overhead, throwing them away from the bolt', () => {
    expect(resolveStrike(0, { x: 40, headY: -50, facing: -1 }, world, settings)).toEqual({ kind: 'hit', dir: 1 });
    expect(resolveStrike(0, { x: -40, headY: -50, facing: 1 }, world, settings)).toEqual({ kind: 'hit', dir: -1 });
  });

  it('throws a player standing right on the bolt the way they face', () => {
    expect(resolveStrike(0, { x: 0, headY: -50, facing: -1 }, world, settings)).toEqual({ kind: 'hit', dir: -1 });
  });

  it('lets a branch over the player take the strike', () => {
    // Head 110 px under the branch top: sheltered.
    expect(resolveStrike(250, { x: 250, headY: -200, facing: 1 }, world, settings)).toEqual({ kind: 'sheltered', coverId: 3, coverY: -310 });
  });

  it('gives no shelter from a branch too high above or one under the feet', () => {
    expect(resolveStrike(250, { x: 250, headY: -60, facing: 1 }, world, settings).kind).toBe('hit'); // 250 px up
    expect(resolveStrike(250, { x: 250, headY: -356, facing: 1 }, world, settings).kind).toBe('hit'); // standing on it
  });

  it('never strikes when the hit radius is 0 or less', () => {
    expect(resolveStrike(0, { x: 0, headY: -50, facing: 1 }, world, { ...settings, hitRadius: 0 }).kind).toBe('miss');
  });
});

describe('strikePlayer', () => {
  const DT = 1 / 60;

  function stand(x: number) {
    const config = createConfig();
    const { glide, dash, energy } = config.abilities;
    const player = new PlayerEntity({ ...config.physics, glide, dash, energy }, world, []);
    player.spawn(x, 0); // on the swamp
    const input = new InputManager(config.physics.input);
    const step = (n: number) => {
      for (let i = 0; i < n; i++) {
        input.beginStep(DT);
        player.update(DT, input, { x: 0, y: 0 });
      }
    };
    return { player, step, storm: config.weather.storm, height: config.physics.player.height, max: energy.max };
  }

  it('throws, stuns and drains a player caught in the open', () => {
    const { player, storm, height, max } = stand(40);
    const result = strikePlayer(0, player, height, world, storm);
    expect(result).toEqual({ outcome: { kind: 'hit', dir: 1 }, energyLost: storm.energyCost });
    expect(player.state).toBe('airborne');
    expect(player.body.vel).toEqual({ x: storm.knockbackSpeed, y: -storm.knockbackLift });
    expect(player.stunned).toBe(true);
    expect(player.energy.value).toBe(max - storm.energyCost);
  });

  it('does not hand the energy straight back on landing', () => {
    const { player, step, storm, height, max } = stand(40);
    strikePlayer(0, player, height, world, storm);
    step(Math.round(1 / DT)); // a second: down again and standing
    expect(player.state).toBe('grounded');
    expect(player.energy.value).toBe(max - storm.energyCost);
    step(Math.round(storm.rechargeDelay / DT));
    expect(player.energy.value).toBe(max); // then the ground recharges it
  });

  it('leaves a sheltered player, or one outside the column, untouched', () => {
    const { player, storm, height, max } = stand(250); // the branch is 264 px over the head
    expect(strikePlayer(250, player, height, world, storm)).toEqual({ outcome: { kind: 'sheltered', coverId: 3, coverY: -310 }, energyLost: 0 });
    expect(strikePlayer(250 + storm.hitRadius + 1, player, height, world, storm)).toEqual({ outcome: { kind: 'miss' }, energyLost: 0 });
    expect(player.state).toBe('grounded');
    expect(player.stunned).toBe(false);
    expect(player.energy.value).toBe(max);
  });
});
