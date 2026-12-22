import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { EventBus } from '../../src/core/EventBus';
import type { GameEvents } from '../../src/core/GameEvents';
import { SpecialAnchorRenderer, SpecialBursts, specialLook, specialScale } from '../../src/rendering/SpecialAnchorRenderer';
import type { SpecialState } from '../../src/world/SpecialAnchors';

const config = () => createConfig();

function state(kind: SpecialState['spot']['kind'], patch: Partial<SpecialState> = {}): SpecialState {
  return { spot: { anchorId: 1, branchId: 1, kind, x: 0, y: 0 }, phase: 'ready', timer: 0, charge: 0, escaped: false, ...patch };
}

describe('specialLook', () => {
  it('shows a cracking twig breaking: crack grows to 1 and it shakes, within deadwoodShake', () => {
    const { world, render } = config();
    const breakTime = world.specialAnchors.deadwoodBreakTime;
    const early = specialLook(state('deadwood', { phase: 'cracking', timer: breakTime * 0.9 }), world.specialAnchors, render.specialAnchorView, 0.3);
    const late = specialLook(state('deadwood', { phase: 'cracking', timer: breakTime * 0.1 }), world.specialAnchors, render.specialAnchorView, 0.3);
    expect(early.crack).toBeCloseTo(0.1, 9);
    expect(late.crack).toBeCloseTo(0.9, 9);
    for (let t = 0; t < 2; t += 0.037) {
      const look = specialLook(state('deadwood', { phase: 'cracking', timer: breakTime * 0.5 }), world.specialAnchors, render.specialAnchorView, t);
      expect(Math.abs(look.shakeX)).toBeLessThanOrEqual(render.specialAnchorView.deadwoodShake + 1e-9);
    }
    expect(specialLook(state('deadwood'), world.specialAnchors, render.specialAnchorView, 0.3).shakeX).toBe(0);
  });

  it('shows a broken twig as a faint ghost that fills back in as it regrows', () => {
    const { world, render } = config();
    const regrow = world.specialAnchors.deadwoodRegrowTime;
    const look = specialLook(state('deadwood', { phase: 'broken', timer: regrow * 0.25 }), world.specialAnchors, render.specialAnchorView, 0);
    expect(look.alpha).toBe(render.specialAnchorView.deadwoodGhostAlpha);
    expect(look.regrow).toBeCloseTo(0.75, 9);
  });

  it('coils a ready spring and uncoils it while it recharges', () => {
    const { world, render } = config();
    expect(specialLook(state('spring'), world.specialAnchors, render.specialAnchorView, 0).coiled).toBe(true);
    expect(specialLook(state('spring', { phase: 'recharging', timer: 1 }), world.specialAnchors, render.specialAnchorView, 0).coiled).toBe(false);
  });

  it('sparks arcs round a rod only when it is fully charged', () => {
    const { world, render } = config();
    expect(specialLook(state('rod', { charge: 0.6 }), world.specialAnchors, render.specialAnchorView, 0).arcs).toBe(0);
    const full = specialLook(state('rod', { charge: 1 }), world.specialAnchors, render.specialAnchorView, 0);
    expect(full.arcs).toBe(render.specialAnchorView.rodArcs);
    expect(full.charge).toBe(1);
  });

  it('survives zero timings from the DevPanel without NaN', () => {
    const { world, render } = config();
    world.specialAnchors.deadwoodBreakTime = 0;
    world.specialAnchors.deadwoodRegrowTime = 0;
    const cracking = specialLook(state('deadwood', { phase: 'cracking', timer: 0 }), world.specialAnchors, render.specialAnchorView, 1);
    const broken = specialLook(state('deadwood', { phase: 'broken', timer: 0 }), world.specialAnchors, render.specialAnchorView, 1);
    for (const v of [cracking.crack, cracking.shakeX, broken.regrow]) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('specialScale', () => {
  it('is 1 when zoomed in, and grows when zoomed out so a special keeps minScreenRadius on screen', () => {
    const s = config().render.specialAnchorView;
    expect(specialScale(s, 1)).toBe(1);
    const far = 0.15;
    expect(specialScale(s, far) * s.springRadius * far).toBeCloseTo(s.minScreenRadius, 9);
    expect(specialScale(s, 0)).toBe(1); // degenerate zoom
  });

  it('stays 1 for a zero or broken springRadius from the DevPanel, instead of blowing up', () => {
    const s = config().render.specialAnchorView;
    for (const radius of [0, -5, Number.NaN]) expect(specialScale({ ...s, springRadius: radius }, 0.05)).toBe(1);
  });
});

describe('SpecialBursts', () => {
  it('ages bursts and drops them after burstTime', () => {
    const s = config().render.specialAnchorView;
    const bursts = new SpecialBursts();
    bursts.spawn(10, 20, 0xff0000);
    expect(bursts.list).toHaveLength(1);
    bursts.step(s.burstTime / 2, s.burstTime);
    expect(bursts.list[0]!.progress).toBeCloseTo(0.5, 9);
    bursts.step(s.burstTime, s.burstTime);
    expect(bursts.list).toHaveLength(0);
  });

  it('a renderer bursts on spring, snap, strike and discharge events', () => {
    const { render } = config();
    const view = new SpecialAnchorRenderer(render.specialAnchorView);
    const bus = new EventBus<GameEvents>();
    const off = view.connect(bus);
    bus.emit('spring:launch', { id: 1, x: 0, y: 0, speed: 900 });
    bus.emit('deadwood:snap', { id: 2, x: 0, y: 0, holding: true });
    bus.emit('rod:strike', { id: 3, x: 0, y: 0 });
    bus.emit('rod:discharge', { id: 3, x: 0, y: 0, energy: 100 });
    expect(view.burstCount).toBe(4);
    off();
    bus.emit('spring:launch', { id: 1, x: 0, y: 0, speed: 900 });
    expect(view.burstCount).toBe(4);
  });
});

describe('SpecialAnchorRenderer drawing', () => {
  it('keeps every ring and arc on its own anchor: no stray line back to the origin', () => {
    const { world, render } = config();
    const view = new SpecialAnchorRenderer(render.specialAnchorView);
    const far = { x: 5000, y: -6000 };
    const specials: SpecialState[] = [
      { spot: { anchorId: 1, branchId: 1, kind: 'rod', x: far.x, y: far.y }, phase: 'ready', timer: 0, charge: 1, escaped: false },
      { spot: { anchorId: 2, branchId: 2, kind: 'rod', x: far.x + 300, y: far.y - 400 }, phase: 'ready', timer: 0, charge: 0.5, escaped: false },
      { spot: { anchorId: 3, branchId: 3, kind: 'deadwood', x: far.x - 300, y: far.y + 200 }, phase: 'broken', timer: 1, charge: 0, escaped: false },
    ];
    const rect = { left: far.x - 1000, right: far.x + 1000, top: far.y - 1000, bottom: far.y + 1000 };
    view.render(specials, world.specialAnchors, rect, 1, 0.5, 0);
    const b = view.view.getLocalBounds();
    expect(b.minX).toBeGreaterThan(far.x - 500);
    expect(b.maxY).toBeLessThan(far.y + 500);
  });
});
