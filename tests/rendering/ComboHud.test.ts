import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { EventBus } from '../../src/core/EventBus';
import type { GameEvents } from '../../src/core/GameEvents';
import { ComboFeedback, comboText } from '../../src/rendering/ComboHud';

const style = () => createConfig().render.comboHud;

describe('comboText', () => {
  it('shows the multiplier with one decimal, the links and the raw points', () => {
    expect(comboText({ links: 4, multiplier: 2.1, points: 85 })).toEqual({ title: '×2.1', detail: '風流連段 4 · 85 分' });
    expect(comboText({ links: 2, multiplier: 1, points: 20 }).title).toBe('×1.0');
  });
});

describe('ComboFeedback', () => {
  it('pops on each link and settles back', () => {
    const s = style();
    const fb = new ComboFeedback(s);
    const bus = new EventBus<GameEvents>();
    fb.connect(bus);
    bus.emit('combo:link', { kind: 'swing', links: 1, multiplier: 1, points: 10 });
    expect(fb.pop).toBe(1);
    fb.step(0.5);
    expect(fb.pop).toBeLessThan(0.1);
  });

  it('shows the banked score, then fades it out after messageTime', () => {
    const s = style();
    const fb = new ComboFeedback(s);
    const bus = new EventBus<GameEvents>();
    fb.connect(bus);
    bus.emit('combo:bank', { links: 3, multiplier: 2, score: 120, total: 300 });
    expect(fb.message).toMatchObject({ text: '+120', color: s.bankColor });
    fb.step(s.messageTime / 2);
    expect(fb.messageAlpha).toBe(1);
    fb.step(s.messageTime);
    expect(fb.message).toBeNull();
    expect(fb.messageAlpha).toBe(0);
  });

  it('shakes red when a chain is dropped', () => {
    const s = style();
    const fb = new ComboFeedback(s);
    const bus = new EventBus<GameEvents>();
    fb.connect(bus);
    bus.emit('combo:drop', { links: 3, multiplier: 2, reason: 'stun' });
    expect(fb.message?.color).toBe(s.dropColor);
    expect(fb.shake).toBe(1);
    fb.step(1);
    expect(fb.shake).toBeLessThan(0.01);
  });

  it('shows a message at half strength at once, full within messageFade / 2, and fades out over the last messageFade', () => {
    const s = style();
    const fb = new ComboFeedback(s);
    const bus = new EventBus<GameEvents>();
    fb.connect(bus);
    bus.emit('combo:bank', { links: 3, multiplier: 2, score: 120, total: 300 });
    expect(fb.messageAlpha).toBeCloseTo(0.5, 9); // readable on the very frame it banks
    fb.step(s.messageFade / 4);
    expect(fb.messageAlpha).toBeCloseTo(0.75, 9);
    fb.step(s.messageFade / 4);
    expect(fb.messageAlpha).toBe(1);
    fb.step(s.messageTime - s.messageFade / 2 - s.messageFade / 2); // halfway through the fade-out
    expect(fb.messageAlpha).toBeCloseTo(0.5, 9);
    fb.step(s.messageFade);
    expect(fb.messageAlpha).toBe(0);
  });

  it('never divides by a zero fade', () => {
    const s = style();
    s.messageFade = 0;
    const fb = new ComboFeedback(s);
    const bus = new EventBus<GameEvents>();
    fb.connect(bus);
    bus.emit('combo:bank', { links: 3, multiplier: 2, score: 120, total: 300 });
    expect(Number.isFinite(fb.messageAlpha)).toBe(true);
    fb.step(s.messageTime / 2);
    expect(fb.messageAlpha).toBe(1);
  });

  it('reset clears every effect', () => {
    const fb = new ComboFeedback(style());
    const bus = new EventBus<GameEvents>();
    fb.connect(bus);
    bus.emit('combo:drop', { links: 3, multiplier: 2, reason: 'snap' });
    fb.reset();
    expect(fb.message).toBeNull();
    expect(fb.shake).toBe(0);
    expect(fb.pop).toBe(0);
  });
});
