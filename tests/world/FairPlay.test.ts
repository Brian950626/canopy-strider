import { describe, expect, it } from 'vitest';
import { createConfig, type GameConfig } from '../../src/config';
import { gameplaySignature } from '../../src/world/FairPlay';

const shipped = gameplaySignature(createConfig());
const after = (change: (c: GameConfig) => void) => {
  const c = createConfig();
  change(c);
  return gameplaySignature(c);
};

describe('gameplaySignature', () => {
  it('changes with every kind of setting that makes a climb easier or harder', () => {
    expect(after((c) => (c.physics.player.gravity += 1))).not.toBe(shipped);
    expect(after((c) => (c.abilities.combo.linkTimeout += 1))).not.toBe(shipped);
    expect(after((c) => (c.abilities.unlocks.doubleDash.seeds = 0))).not.toBe(shipped);
    expect(after((c) => (c.weather.storm.hitRadius = 0))).not.toBe(shipped);
    expect(after((c) => (c.world.endless.tide.maxSpeed = 0))).not.toBe(shipped);
    expect(after((c) => (c.world.specialAnchors.rodCount += 1))).not.toBe(shipped);
  });

  it('changes with health, hazards and buffs too', () => {
    expect(after((c) => (c.survival.health.max = 500))).not.toBe(shipped);
    expect(after((c) => (c.hazards.beetle.damage = 0))).not.toBe(shipped);
    expect(after((c) => (c.buffs.kinds.dewFlask.time = 60))).not.toBe(shipped);
    expect(after((c) => (c.survival.potions.heal = 100))).not.toBe(shipped);
  });

  it('is the shipped one again once the change is undone', () => {
    const undone = after((c) => {
      c.world.endless.tide.delay = 180;
      c.world.endless.tide.delay = createConfig().world.endless.tide.delay;
    });
    expect(undone).toBe(shipped);
  });

  it('ignores what a player chooses, and looks and sound', () => {
    const same = after((c) => {
      c.world.seed += 5;
      c.world.archetype = Object.keys(c.world.archetypes).at(-1)!;
      c.world.endless.tide.enabled = !c.world.endless.tide.enabled;
      c.world.camera.zoom *= 0.9;
      c.render.mistTide.alpha = 0.1;
      c.audio.master.volume = 0;
      c.abilities.feel.seedTrauma = 0;
      c.render.ui.width += 10;
    });
    expect(same).toBe(shipped);
  });

  it('leaves the config itself untouched', () => {
    const c = createConfig();
    gameplaySignature(c);
    expect(c).toEqual(createConfig());
  });
});

describe('gameplaySignature with touch controls', () => {
  it('counts a run by touch as fair: they change how one plays, not the rules', () => {
    const same = after((c) => {
      c.touch.mode = 'on';
      c.touch.stick.deadZone = 0.1;
      c.touch.view.width = 900;
      c.touch.aim.lean = 1;
    });
    expect(same).toBe(shipped);
  });
});
