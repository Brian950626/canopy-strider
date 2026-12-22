import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { EventBus } from '../../src/core/EventBus';
import type { GameEvents } from '../../src/core/GameEvents';
import { FlowCombo } from '../../src/world/FlowCombo';

const DT = 1 / 60;

function make() {
  const settings = createConfig().abilities.combo;
  return { combo: new FlowCombo(settings), settings };
}

function record(bus: EventBus<GameEvents>) {
  const log: { type: string; payload: unknown }[] = [];
  for (const type of ['combo:link', 'combo:bank', 'combo:drop'] as const) {
    bus.on(type, (payload) => log.push({ type, payload }));
  }
  return log;
}

describe('FlowCombo chain', () => {
  it('starts at x1 and grows faster for a new kind of move than for the same one again', () => {
    const { combo, settings } = make();
    expect(combo.links).toBe(0);
    expect(combo.multiplier).toBe(1);
    combo.link('swing');
    expect(combo.links).toBe(1);
    expect(combo.multiplier).toBe(1);
    combo.link('thermal');
    expect(combo.multiplier).toBeCloseTo(1 + settings.newKindStep, 9);
    combo.link('thermal');
    expect(combo.multiplier).toBeCloseTo(1 + settings.newKindStep + settings.repeatStep, 9);
    expect(combo.points).toBe(settings.swingPoints + 2 * settings.thermalPoints);
  });

  it('rewards a move that differs from both of the last two, so a three-move rhythm beats two-move spam', () => {
    const { combo, settings } = make();
    for (const kind of ['swing', 'dash', 'swing', 'dash'] as const) combo.link(kind);
    expect(combo.multiplier).toBeCloseTo(1 + settings.newKindStep + 2 * settings.repeatStep, 9);
    const rhythm = make().combo;
    for (const kind of ['swing', 'thermal', 'dash', 'swing'] as const) rhythm.link(kind);
    expect(rhythm.multiplier).toBeCloseTo(1 + 3 * settings.newKindStep, 9);
  });

  it('caps the multiplier at maxMultiplier', () => {
    const { combo, settings } = make();
    const kinds = ['swing', 'thermal', 'dash'] as const;
    for (let i = 0; i < 40; i++) combo.link(kinds[i % kinds.length]!);
    expect(combo.multiplier).toBe(settings.maxMultiplier);
  });

  it('banks points x multiplier into the total and starts a fresh chain', () => {
    const { combo, settings } = make();
    combo.link('swing');
    combo.link('dash');
    const expected = Math.round((settings.swingPoints + settings.dashPoints) * (1 + settings.newKindStep));
    const banked = combo.bank();
    expect(banked).toEqual({ links: 2, multiplier: 1 + settings.newKindStep, score: expected, total: expected });
    expect(combo.total).toBe(expected);
    expect(combo.links).toBe(0);
    expect(combo.multiplier).toBe(1);
  });

  it('banks nothing for a chain shorter than minLinks, but still ends it', () => {
    const { combo } = make();
    combo.link('swing');
    expect(combo.bank()).toBeNull();
    expect(combo.total).toBe(0);
    expect(combo.links).toBe(0);
  });

  it('drops a chain without scoring it', () => {
    const { combo } = make();
    combo.link('swing');
    combo.link('dash');
    combo.link('thermal');
    const dropped = combo.drop('stun');
    expect(dropped).toMatchObject({ links: 3, reason: 'stun' });
    expect(combo.total).toBe(0);
    expect(combo.links).toBe(0);
    expect(combo.drop('stun')).toBeNull(); // nothing left to drop
  });

  it('banks by itself after linkTimeout with no new link', () => {
    const { combo, settings } = make();
    combo.link('swing');
    combo.link('dash');
    expect(combo.tick(settings.linkTimeout * 0.5)).toBeNull();
    expect(combo.timeLeft).toBeCloseTo(0.5, 9);
    combo.link('thermal'); // a new link restarts the clock
    expect(combo.timeLeft).toBe(1);
    expect(combo.tick(settings.linkTimeout * 0.9)).toBeNull();
    const banked = combo.tick(settings.linkTimeout * 0.2);
    expect(banked?.links).toBe(3);
    expect(combo.links).toBe(0);
  });

  it('reports the longest chain with its own score, not another chain\'s', () => {
    const { combo } = make();
    for (const kind of ['swing', 'swing', 'swing', 'swing'] as const) combo.link(kind); // long, low
    const long = combo.bank()!;
    for (const kind of ['rod', 'deadwood', 'spring'] as const) combo.link(kind); // short, high
    const short = combo.bank()!;
    expect(short.score).toBeGreaterThan(long.score);
    expect(combo.bestLinks).toBe(4);
    expect(combo.longestScore).toBe(long.score);
    for (const kind of ['dash', 'thermal', 'swing', 'dash'] as const) combo.link(kind); // as long, higher
    const tie = combo.bank()!;
    expect(combo.longestScore).toBe(Math.max(long.score, tie.score));
  });

  it('ends a chain shorter than minLinks silently when it is cut: nothing to lose', () => {
    const { combo } = make();
    const bus = new EventBus<GameEvents>();
    const log = record(bus);
    combo.connect(bus);
    combo.link('swing');
    expect(combo.drop('snap')).toBeNull();
    expect(combo.links).toBe(0);
    expect(log.filter((e) => e.type === 'combo:drop')).toHaveLength(0);
  });

  it('discards a chain silently (respawn), keeping the total', () => {
    const { combo } = make();
    combo.link('swing');
    combo.link('dash');
    combo.bank();
    const total = combo.total;
    combo.link('swing');
    combo.link('thermal');
    combo.discard();
    expect(combo.links).toBe(0);
    expect(combo.total).toBe(total);
  });

  it('re-arms the thermal entry on discard, so the first thermal after a respawn links', () => {
    const { combo, settings } = make();
    expect(combo.thermal(settings.thermalLinkLift + 10, true, DT)).toBe(true);
    combo.discard();
    expect(combo.thermal(settings.thermalLinkLift + 10, true, DT)).toBe(true);
  });

  it('keeps the best chain and resets everything for a new climb', () => {
    const { combo } = make();
    combo.link('swing');
    combo.link('dash');
    combo.link('thermal');
    combo.bank();
    combo.link('swing');
    combo.link('dash');
    combo.bank();
    expect(combo.bestLinks).toBe(3);
    expect(combo.longestScore).toBeGreaterThan(0);
    combo.reset();
    expect(combo.total).toBe(0);
    expect(combo.bestLinks).toBe(0);
    expect(combo.longestScore).toBe(0);
    expect(combo.links).toBe(0);
  });
});

describe('FlowCombo thermal entries', () => {
  it('links once per entry and re-arms only after thermalRearmTime clear of the thermal', () => {
    const { combo, settings } = make();
    const strong = settings.thermalLinkLift + 10;
    const weak = settings.thermalRearmLift - 5;
    expect(combo.thermal(strong, true, DT)).toBe(true);
    expect(combo.thermal(strong, true, DT)).toBe(false); // still inside
    expect(combo.thermal(settings.thermalRearmLift + 5, true, settings.thermalRearmTime)).toBe(false); // weak, not clear
    expect(combo.thermal(weak, true, settings.thermalRearmTime / 2)).toBe(false); // clear, not for long enough
    expect(combo.thermal(strong, true, DT)).toBe(false); // a pulse back in does not count
    expect(combo.thermal(weak, true, settings.thermalRearmTime)).toBe(false); // clear long enough: re-armed
    expect(combo.thermal(strong, true, DT)).toBe(true);
    expect(combo.links).toBe(2);
  });

  it('only links while gliding, and stays armed for later', () => {
    const { combo, settings } = make();
    const strong = settings.thermalLinkLift + 10;
    expect(combo.thermal(strong, false, DT)).toBe(false);
    expect(combo.links).toBe(0);
    expect(combo.thermal(strong, true, DT)).toBe(true);
  });

  it('never re-arms inside the thermal, even with thermalRearmLift set above thermalLinkLift', () => {
    const { combo, settings } = make();
    settings.thermalRearmLift = settings.thermalLinkLift + 300;
    settings.thermalRearmTime = 0;
    const lift = settings.thermalLinkLift + 100; // inside: over the link lift, under the rearm lift
    let links = 0;
    for (let i = 0; i < 120; i++) if (combo.thermal(lift, true, DT)) links++;
    expect(links).toBe(1);
  });

  it('never treats calm air as a thermal, whatever the threshold', () => {
    const { combo, settings } = make();
    settings.thermalLinkLift = 0;
    expect(combo.thermal(0, true, DT)).toBe(false);
  });

  it('holds the timeout while gliding up a thermal, so a long updraft ride keeps the chain', () => {
    const { combo, settings } = make();
    combo.link('swing');
    combo.step(DT, settings.thermalLinkLift + 10, true); // the thermal link
    combo.step(settings.linkTimeout * 2, settings.thermalLinkLift + 10, true);
    expect(combo.links).toBe(2);
    combo.step(settings.linkTimeout * 2, settings.thermalLinkLift + 10, false); // not gliding: the clock runs
    expect(combo.links).toBe(0);
  });
});

describe('FlowCombo on the event bus', () => {
  it('links swings, dashes and special moves, and reports each link', () => {
    const { combo } = make();
    const bus = new EventBus<GameEvents>();
    const log = record(bus);
    combo.connect(bus);
    bus.emit('grapple:hit', { x: 0, y: 0, speed: 400 });
    bus.emit('dash:start', { x: 0, y: 0, dirX: 1, dirY: 0 });
    bus.emit('spring:launch', { id: 1, x: 0, y: 0, speed: 900 });
    bus.emit('deadwood:escape', { id: 2, x: 0, y: 0 });
    bus.emit('rod:discharge', { id: 3, x: 0, y: 0, energy: 100 });
    expect(combo.links).toBe(5);
    expect(log.map((e) => (e.payload as { kind: string }).kind)).toEqual(['swing', 'dash', 'spring', 'deadwood', 'rod']);
  });

  it('banks on landing and drops on a lightning stun or a snap under the player', () => {
    const { combo } = make();
    const bus = new EventBus<GameEvents>();
    const log = record(bus);
    combo.connect(bus);
    bus.emit('grapple:hit', { x: 0, y: 0, speed: 400 });
    bus.emit('dash:start', { x: 0, y: 0, dirX: 1, dirY: 0 });
    bus.emit('player:state', { from: 'airborne', to: 'grounded' });
    expect(log.at(-1)?.type).toBe('combo:bank');

    bus.emit('grapple:hit', { x: 0, y: 0, speed: 400 });
    bus.emit('dash:start', { x: 0, y: 0, dirX: 1, dirY: 0 });
    bus.emit('lightning:hit', { x: 0, y: 0, dir: 1, energyLost: 50 });
    expect(log.at(-1)).toMatchObject({ type: 'combo:drop', payload: { reason: 'stun' } });

    bus.emit('grapple:hit', { x: 0, y: 0, speed: 400 });
    bus.emit('dash:start', { x: 0, y: 0, dirX: 1, dirY: 0 });
    bus.emit('deadwood:snap', { id: 2, x: 0, y: 0, holding: false }); // not under the player: chain lives
    expect(combo.links).toBe(2);
    bus.emit('deadwood:snap', { id: 2, x: 0, y: 0, holding: true });
    expect(log.at(-1)).toMatchObject({ type: 'combo:drop', payload: { reason: 'snap' } });
  });

  it('does not link hooking the same anchor again, only a different one', () => {
    const { combo } = make();
    const bus = new EventBus<GameEvents>();
    combo.connect(bus);
    bus.emit('grapple:hit', { x: 10, y: 20, speed: 400 });
    bus.emit('grapple:hit', { x: 10, y: 20, speed: 300 }); // let go and re-hooked the same one
    expect(combo.links).toBe(1);
    bus.emit('grapple:hit', { x: 300, y: -100, speed: 300 });
    expect(combo.links).toBe(2);
    bus.emit('grapple:hit', { x: 10, y: 20, speed: 300 }); // back to the first: a new swing
    expect(combo.links).toBe(3);
  });

  it('reports a timeout bank from step and a thermal link from step', () => {
    const { combo, settings } = make();
    const bus = new EventBus<GameEvents>();
    const log = record(bus);
    combo.connect(bus);
    combo.step(1 / 60, settings.thermalLinkLift + 1, true);
    bus.emit('dash:start', { x: 0, y: 0, dirX: 1, dirY: 0 });
    expect(log.filter((e) => e.type === 'combo:link')).toHaveLength(2);
    combo.step(settings.linkTimeout + 0.1, 0, true);
    expect(log.at(-1)?.type).toBe('combo:bank');
  });

  it('stops listening after disconnect', () => {
    const { combo } = make();
    const bus = new EventBus<GameEvents>();
    const off = combo.connect(bus);
    off();
    bus.emit('grapple:hit', { x: 0, y: 0, speed: 400 });
    expect(combo.links).toBe(0);
  });
});
