import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/EventBus';

interface TestEvents {
  hit: { x: number };
  land: { speed: number };
}

describe('EventBus', () => {
  it('delivers an emitted payload to every handler of that type', () => {
    const bus = new EventBus<TestEvents>();
    const seen: number[] = [];
    bus.on('hit', (e) => seen.push(e.x));
    bus.on('hit', (e) => seen.push(e.x * 10));
    bus.on('land', () => seen.push(-1));
    bus.emit('hit', { x: 2 });
    expect(seen).toEqual([2, 20]);
  });

  it('stops delivering after the returned unsubscribe is called', () => {
    const bus = new EventBus<TestEvents>();
    const seen: number[] = [];
    const off = bus.on('hit', (e) => seen.push(e.x));
    bus.emit('hit', { x: 1 });
    off();
    bus.emit('hit', { x: 2 });
    expect(seen).toEqual([1]);
  });

  it('does nothing when a type has no handlers', () => {
    const bus = new EventBus<TestEvents>();
    expect(() => bus.emit('land', { speed: 3 })).not.toThrow();
  });

  it('lets a handler unsubscribe itself while the event is being delivered', () => {
    const bus = new EventBus<TestEvents>();
    const seen: string[] = [];
    const off = bus.on('hit', () => {
      seen.push('once');
      off();
    });
    bus.on('hit', () => seen.push('always'));
    bus.emit('hit', { x: 0 });
    bus.emit('hit', { x: 0 });
    expect(seen).toEqual(['once', 'always', 'always']);
  });

  it('clears every handler', () => {
    const bus = new EventBus<TestEvents>();
    const seen: number[] = [];
    bus.on('hit', (e) => seen.push(e.x));
    bus.clear();
    bus.emit('hit', { x: 5 });
    expect(seen).toEqual([]);
  });
});
