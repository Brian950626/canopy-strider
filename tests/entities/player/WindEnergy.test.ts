import { describe, expect, it } from 'vitest';
import { createConfig, type EnergyConfig } from '../../../src/config';
import { WindEnergy } from '../../../src/entities/player/WindEnergy';

const DT = 1 / 60;

function makeEnergy(tweak: (e: EnergyConfig) => void = () => {}) {
  const settings = createConfig().abilities.energy;
  tweak(settings);
  return { energy: new WindEnergy(settings), settings };
}

const AIR = { grounded: false, thermalLift: 0 };

describe('WindEnergy', () => {
  it('starts full and ready to dash', () => {
    const { energy, settings } = makeEnergy();
    expect(energy.value).toBe(settings.max);
    expect(energy.canDash()).toBe(true);
  });

  it('spends dashCost and blocks dashing until the cooldown has passed', () => {
    const { energy, settings } = makeEnergy();
    expect(energy.spendDash(0.1)).toBe(true);
    expect(energy.value).toBe(settings.max - settings.dashCost);
    expect(energy.canDash()).toBe(false);
    expect(energy.cooldown).toBeCloseTo(0.1, 12);
    for (let i = 0; i < 6; i++) energy.tick(DT, AIR);
    expect(energy.cooldown).toBe(0);
    expect(energy.canDash()).toBe(true);
  });

  it('refuses to spend more energy than it has', () => {
    const { energy } = makeEnergy((e) => {
      e.max = 100;
      e.dashCost = 60;
    });
    expect(energy.spendDash(0)).toBe(true);
    expect(energy.canDash()).toBe(false);
    expect(energy.spendDash(0)).toBe(false);
    expect(energy.value).toBe(40);
  });

  it('refills up to max and reports how much it really added', () => {
    const { energy } = makeEnergy();
    energy.spendDash(0);
    expect(energy.refill(30)).toBe(30);
    expect(energy.refill(1000)).toBe(20);
    expect(energy.value).toBe(100);
    expect(energy.refill(-5)).toBe(0);
  });

  it('regenerates while grounded', () => {
    const { energy, settings } = makeEnergy((e) => (e.groundRegenRate = 120));
    energy.spendDash(0);
    energy.tick(0.25, { grounded: true, thermalLift: 0 });
    expect(energy.value).toBeCloseTo(settings.max - settings.dashCost + 30, 9);
    energy.tick(0.25, AIR);
    expect(energy.value).toBeCloseTo(settings.max - settings.dashCost + 30, 9);
  });

  it('pays the thermal entry bonus once per entry and regenerates inside', () => {
    const { energy, settings } = makeEnergy((e) => {
      e.thermalEntryRefill = 20;
      e.thermalRegenRate = 60;
      e.thermalRearmTime = 0.5;
    });
    energy.spendDash(0);
    energy.spendDash(0);
    const inside = { grounded: false, thermalLift: settings.thermalThreshold + 1 };
    expect(energy.tick(DT, inside)).toBe(20);
    expect(energy.value).toBeCloseTo(20 + 60 * DT, 9);
    expect(energy.tick(DT, inside)).toBe(0); // no second bonus while still inside
    // A short dip outside does not re-arm the bonus...
    energy.tick(0.2, AIR);
    expect(energy.tick(DT, inside)).toBe(0);
    // ...staying out for thermalRearmTime does.
    energy.tick(0.6, AIR);
    expect(energy.tick(DT, inside)).toBe(20);
  });

  it('can be reset to full, ready and armed', () => {
    const { energy, settings } = makeEnergy();
    energy.spendDash(1);
    energy.tick(DT, { grounded: false, thermalLift: settings.thermalThreshold + 1 });
    energy.reset();
    expect(energy.value).toBe(settings.max);
    expect(energy.canDash()).toBe(true);
    expect(energy.tick(DT, { grounded: false, thermalLift: settings.thermalThreshold + 1 })).toBeGreaterThanOrEqual(0);
  });
});

describe('WindEnergy thermal hysteresis', () => {
  it('does not re-arm while the lift only dips into the band between rearm and threshold', () => {
    const { energy, settings } = makeEnergy((e) => {
      e.thermalRearmTime = 0.5;
      e.thermalRearmLift = 40;
      e.thermalThreshold = 150;
    });
    energy.spendDash(0);
    energy.spendDash(0);
    expect(energy.tick(DT, { grounded: false, thermalLift: 200 })).toBeGreaterThan(0);
    let paid = 0;
    for (let i = 0; i < 600; i++) {
      const lift = i % 120 < 60 ? 100 : 200; // pulsing around the threshold, never below 40
      paid += energy.tick(DT, { grounded: false, thermalLift: lift });
    }
    expect(paid).toBe(0);
    expect(settings.thermalRearmLift).toBe(40);
  });
});

describe('WindEnergy, review fixes', () => {
  it('re-arms with thermalRearmLift 0 once the air is calm', () => {
    const { energy } = makeEnergy((e) => ((e.thermalRearmLift = 0), (e.thermalRearmTime = 0.1)));
    energy.spendDash(0);
    energy.spendDash(0);
    expect(energy.tick(DT, { grounded: false, thermalLift: 500 })).toBeGreaterThan(0);
    energy.tick(0.2, AIR);
    expect(energy.tick(DT, { grounded: false, thermalLift: 500 })).toBeGreaterThan(0);
  });

  it('never treats calm air as a thermal, even with thermalThreshold 0', () => {
    const { energy } = makeEnergy((e) => (e.thermalThreshold = 0));
    energy.spendDash(0);
    expect(energy.tick(DT, AIR)).toBe(0);
  });

  it('respects a max lowered at run time and never reports a negative refill', () => {
    const { energy, settings } = makeEnergy();
    settings.max = 50;
    expect(energy.refill(10)).toBe(0);
    expect(energy.value).toBe(50);
    energy.tick(DT, AIR);
    expect(energy.value).toBe(50);
  });
});
