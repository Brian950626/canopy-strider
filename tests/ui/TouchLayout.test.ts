import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { fitZoom, hudPlaces, touchLayout, type Circle, type Insets, type TouchLayout } from '../../src/ui/TouchLayout';

const { touch, render, world } = createConfig();
const inset = (over: Partial<Insets> = {}): Insets => ({ top: 0, right: 0, bottom: 0, left: 0, ...over });
/** The status panel at full size (its height was measured in the browser: three bars and three rows). */
const PANEL = { width: render.ui.width, height: 165 };
/** Sums of decimals: a hair of rounding is no overlap. */
const HAIR = 1e-6;

const SCREENS: [name: string, width: number, height: number, insets: Insets][] = [
  ['the narrowest phone', 320, 568, inset()],
  ['a small phone', 360, 640, inset({ top: 24 })],
  ['a phone without a notch', 375, 667, inset()],
  ['a phone with a notch', 393, 852, inset({ top: 59, bottom: 34 })],
  ['a tall phone', 412, 915, inset({ top: 32, bottom: 16 })],
  ['the narrowest phone on its side', 568, 320, inset()],
  ['a phone without a notch on its side', 667, 375, inset()],
  ['a phone with a notch on its side', 852, 393, inset({ left: 59, right: 59, bottom: 21 })],
  ['a phone on its side under browser bars', 750, 331, inset({ left: 47, right: 47, bottom: 21 })],
  ['a tablet', 768, 1024, inset({ top: 24, bottom: 20 })],
  ['a tablet on its side', 1024, 768, inset({ top: 24, bottom: 20 })],
];
const layoutOf = (w: number, h: number, i: Insets) => touchLayout(w, h, i, touch, PANEL.width);
const circles = (l: TouchLayout): [string, Circle][] => [['stick', l.stick], ['vine', l.vine], ['jump', l.jump], ['dash', l.dash], ['pause', l.pause], ['mute', l.mute]];
const panelBox = (l: TouchLayout) => ({ left: l.panel.x, top: l.panel.y, right: l.panel.x + PANEL.width * l.panel.scale, bottom: l.panel.y + PANEL.height * l.panel.scale });

describe.each(SCREENS)('touch controls on %s (%i x %i)', (_name, width, height, insets) => {
  const l = layoutOf(width, height, insets);

  it('keeps every control inside the safe area', () => {
    for (const [name, c] of circles(l)) {
      expect(c.x - c.r, name).toBeGreaterThanOrEqual(insets.left);
      expect(c.x + c.r, name).toBeLessThanOrEqual(width - insets.right);
      expect(c.y - c.r, name).toBeGreaterThanOrEqual(insets.top);
      expect(c.y + c.r, name).toBeLessThanOrEqual(height - insets.bottom);
    }
  });

  it('lets no control touch another', () => {
    const all = circles(l);
    for (const [i, [nameA, a]] of all.entries()) {
      for (const [nameB, b] of all.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y), `${nameA} and ${nameB}`).toBeGreaterThan(a.r + b.r + 4);
    }
  });

  it('makes every control big enough for a thumb (44 px)', () => {
    for (const [name, c] of circles(l)) expect(c.r * 2, name).toBeGreaterThanOrEqual(44);
  });

  it('takes a sloppy thumb around the stick, but no button', () => {
    const { zone, stick } = l;
    expect(zone.left).toBe(0);
    expect(zone.bottom).toBe(height);
    expect(zone.right).toBeGreaterThan(stick.x + stick.r);
    expect(zone.top).toBeLessThan(stick.y - stick.r);
    expect(zone.right).toBeLessThan(l.dash.x - l.dash.r);
  });

  it('leaves the status panel free', () => {
    const p = panelBox(l);
    expect(p.left).toBeGreaterThanOrEqual(insets.left);
    expect(p.top).toBeGreaterThanOrEqual(insets.top);
    expect(l.zone.top).toBeGreaterThan(p.bottom);
    for (const c of [l.pause, l.mute]) expect(c.x - c.r).toBeGreaterThan(p.right);
  });

  it('leaves the climber free: she stands in the middle, a little under the centre', () => {
    const zoom = fitZoom(width, height, touch.view);
    const she = { x: width / 2, y: height / 2 + world.camera.lookAhead * zoom };
    for (const [name, c] of circles(l)) expect(Math.hypot(c.x - she.x, c.y - she.y), name).toBeGreaterThan(c.r + 24);
    expect(l.zone.right < she.x - 24 || l.zone.top > she.y + 24).toBe(true);
  });

  it('stands the altitude bar between the edge and the stick', () => {
    expect(l.bar.x - render.endlessHud.recordWidth / 2).toBeGreaterThanOrEqual(insets.left);
    expect(l.bar.x + render.progressHud.seedOffset + render.progressHud.seedRadius).toBeLessThan(l.stick.x - l.stick.r);
    expect(l.bar.bottom).toBeLessThanOrEqual(height - insets.bottom - render.progressHud.markerRadius);
    expect(l.bar.bottom - panelBox(l).bottom).toBeGreaterThan(120); // still long enough to read
  });

  it('keeps the chain, the banner and the chips clear of the panel, the corner buttons and each other', () => {
    const p = panelBox(l);
    const places = hudPlaces(width, height, insets, p, l, touch);
    const corner = Math.min(l.pause.x, l.mute.x) - l.pause.r;
    /** Free of the panel and of the corner buttons: beside them or under them. */
    const free = (left: number, right: number, top: number, what: string) => {
      expect(left >= p.right - HAIR || top >= p.bottom - HAIR, `${what} and panel`).toBe(true);
      expect(right <= corner + HAIR || top + HAIR >= Math.max(l.pause.y, l.mute.y) + l.pause.r, `${what} and corner buttons`).toBe(true);
    };
    const bar = render.comboHud.barWidth / 2;
    free(places.x - bar, places.x + bar, places.comboY, 'chain');
    expect(places.bannerWidth).toBeGreaterThan(150);
    const bannerTop = places.bannerY - touch.hud.bannerRoom / 2;
    free(places.x - places.bannerWidth / 2, places.x + places.bannerWidth / 2, bannerTop, 'banner');
    expect(bannerTop).toBeGreaterThanOrEqual(places.comboY + touch.hud.comboRoom - HAIR); // under the chain
    if (places.chips.side === 'left') {
      expect(places.chips.top).toBeGreaterThanOrEqual(places.bannerY + touch.hud.bannerRoom / 2 - HAIR);
      expect(l.zone.top - places.chips.top).toBeGreaterThan(70); // two chips over the stick
    } else {
      for (const c of [l.pause, l.mute]) expect(places.chips.top).toBeGreaterThan(c.y + c.r);
      expect(l.vine.y - l.vine.r - places.chips.top).toBeGreaterThan(24); // one chip over the buttons
    }
  });

  it('puts the opening tip where no thumb is', () => {
    const { left, right, bottom } = l.tip;
    expect(width - left - right).toBeGreaterThan(200);
    const top = height - bottom;
    const under = left >= l.zone.right && width - right <= l.dash.x - l.dash.r; // between the controls
    expect(under || top <= Math.min(l.zone.top, l.vine.y - l.vine.r)).toBe(true);
  });
});

describe('touchLayout', () => {
  it('grows with the screen, within limits', () => {
    const scale = (w: number, h: number) => layoutOf(w, h, inset()).scale;
    expect(scale(360, 740)).toBeCloseTo(360 / touch.size.shortSide);
    expect(scale(740, 360)).toBeCloseTo(360 / touch.size.shortSide);
    expect(scale(200, 300)).toBe(touch.size.min);
    expect(scale(1024, 1366)).toBe(touch.size.max);
  });
});

describe('hudPlaces', () => {
  it('leaves the banner a width, on the screen, in a window of any shape', () => {
    const notches = [inset(), inset({ left: 48, right: 48 }), inset({ left: 59, right: 59, bottom: 21 }), inset({ left: 48 }), inset({ right: 48 })];
    for (let width = 260; width <= 1400; width += 12) {
      for (let height = 260; height <= 1100; height += 28) {
        for (const insets of notches) {
          const l = layoutOf(width, height, insets);
          const places = hudPlaces(width, height, insets, panelBox(l), l, touch);
          const what = `${width}x${height} ${JSON.stringify(insets)}`;
          expect(places.bannerWidth, what).toBeGreaterThan(60);
          expect(places.x - places.bannerWidth / 2, what).toBeGreaterThanOrEqual(insets.left - HAIR);
          expect(places.x + places.bannerWidth / 2, what).toBeLessThanOrEqual(width - insets.right + HAIR);
        }
      }
    }
  });
});

describe('fitZoom', () => {
  it('leaves a screen alone that already shows enough', () => {
    expect(fitZoom(1280, 800, touch.view)).toBe(1);
    expect(fitZoom(1024, 768, touch.view)).toBe(1);
    expect(fitZoom(3840, 2160, touch.view)).toBe(1);
  });

  it('steps back on a phone until the next holds are in the picture, upright and on its side', () => {
    for (const [w, h] of [[393, 852], [852, 393], [360, 640], [667, 375]] as const) {
      const zoom = fitZoom(w, h, touch.view);
      expect(zoom).toBeLessThan(1);
      expect(w / zoom).toBeGreaterThanOrEqual(touch.view.width - 1e-6);
      expect(h / zoom).toBeGreaterThanOrEqual(touch.view.height - 1e-6);
    }
  });

  it('never makes the climber too small to see, nor breaks on a window without a size', () => {
    expect(fitZoom(120, 90, touch.view)).toBe(touch.view.minZoom);
    expect(fitZoom(0, 0, touch.view)).toBe(touch.view.minZoom);
  });
});
