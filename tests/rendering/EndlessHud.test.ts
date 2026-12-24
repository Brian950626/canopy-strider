import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { EndlessHud, bandSlices, belowReadout, endlessReadout, hudWindow, windowY, type EndlessReading } from '../../src/rendering/EndlessHud';

const styles = () => {
  const { endlessHud, progressHud } = createConfig().render;
  return { s: endlessHud, shared: progressHud };
};

const reading = (overrides: Partial<EndlessReading> = {}): EndlessReading => ({
  altitude: 12000,
  bestAltitude: 12500,
  record: 14000,
  below: { cause: 'tide', altitude: 11000 },
  seeds: [],
  isCollected: () => false,
  assisted: false,
  ...overrides,
});

describe('hudWindow', () => {
  it('starts at the swamp, then slides with the climber held at playerAt of the bar', () => {
    expect(hudWindow(0, 6000, 0.4)).toEqual({ from: 0, to: 6000 });
    expect(hudWindow(2000, 6000, 0.4)).toEqual({ from: 0, to: 6000 });
    expect(hudWindow(12000, 6000, 0.4)).toEqual({ from: 9600, to: 15600 });
  });

  it('keeps a usable span whatever the DevPanel says', () => {
    const w = hudWindow(12000, 0, 3);
    expect(w.to).toBeGreaterThan(w.from);
    expect(w.from).toBeLessThanOrEqual(12000);
    expect(w.to).toBeGreaterThanOrEqual(12000);
  });
});

describe('windowY', () => {
  it('maps the window onto the bar and clamps outside it', () => {
    const w = { from: 9000, to: 15000 };
    expect(windowY(9000, w, 100, 700)).toBe(700);
    expect(windowY(12000, w, 100, 700)).toBe(400);
    expect(windowY(15000, w, 100, 700)).toBe(100);
    expect(windowY(99999, w, 100, 700)).toBe(100);
    expect(windowY(0, w, 100, 700)).toBe(700);
  });
});

describe('bandSlices', () => {
  it('tiles the window with fixed altitude bands, cut at both ends', () => {
    const slices = bandSlices({ from: 950, to: 1300 }, 100);
    expect(slices).toEqual([
      { index: 9, from: 950, to: 1000 },
      { index: 10, from: 1000, to: 1100 },
      { index: 11, from: 1100, to: 1200 },
      { index: 12, from: 1200, to: 1300 },
    ]);
  });

  it('gives a band the same index wherever the window is, so its colour never flickers', () => {
    const a = bandSlices({ from: 950, to: 1300 }, 100).find((b) => b.from === 1100);
    const b = bandSlices({ from: 1010, to: 1360 }, 100).find((x) => x.from === 1100);
    expect(a?.index).toBe(b?.index);
  });
});

describe('endlessReadout', () => {
  it('shows the altitude with the record to beat, and the distance down to the tide', () => {
    expect(endlessReadout(reading(), 500)).toEqual({ height: '海拔 12000    紀錄 14000', below: '山嵐在下方 1000', warn: false });
  });

  it('shows the best of this run instead once it passed the record, or when there is none', () => {
    expect(endlessReadout(reading({ record: 12400 }), 500).height).toBe('海拔 12000    新紀錄 12500');
    expect(endlessReadout(reading({ record: null }), 500).height).toBe('海拔 12000    最高 12500');
  });

  it('never calls a debug-assisted height a record', () => {
    expect(endlessReadout(reading({ record: 12400, assisted: true }), 500).height).toBe('海拔 12000    紀錄 12400');
  });

  it('does not warn about a tide still under the swamp', () => {
    expect(endlessReadout(reading({ altitude: 0, below: { cause: 'tide', altitude: -400 } }), 500)).toMatchObject({ below: '山嵐在下方 400', warn: false });
  });

  it('warns when the tide or the clouds are close, and when already under them', () => {
    expect(endlessReadout(reading({ altitude: 11400 }), 500)).toMatchObject({ below: '山嵐在下方 400', warn: true });
    expect(endlessReadout(reading({ altitude: 10950 }), 500)).toMatchObject({ below: '沒入山嵐', warn: true });
    expect(endlessReadout(reading({ below: { cause: 'clouds', altitude: 9500 } }), 500).below).toBe('雲海在下方 2500');
    expect(endlessReadout(reading({ altitude: 9400, below: { cause: 'clouds', altitude: 9500 } }), 500).below).toBe('沒入雲海');
  });

  it('says nothing about below while the swamp is there and no tide comes', () => {
    expect(endlessReadout(reading({ below: null }), 500)).toMatchObject({ below: '', warn: false });
    expect(belowReadout(3000, { cause: 'miasma', altitude: 2700 }, 500)).toEqual({ below: '瘴氣在下方 300', warn: true });
  });
});

describe('EndlessHud', () => {
  it('asks for each band colour once, and again after refresh()', () => {
    const { s, shared } = styles();
    let calls = 0;
    const hud = new EndlessHud(s, shared, () => {
      calls++;
      return 0x336655;
    });
    hud.render(reading(), 720);
    const first = calls;
    expect(first).toBeGreaterThan(10);
    hud.render(reading(), 720);
    hud.render(reading({ altitude: 12050 }), 720); // far enough to redraw the bands
    expect(calls).toBeGreaterThanOrEqual(first);
    expect(calls).toBeLessThanOrEqual(first + 1);
    hud.refresh();
    hud.render(reading(), 720);
    expect(calls).toBeGreaterThanOrEqual(first * 2);
  });

  it('starts the bar under the HUD panel, however tall that is', () => {
    const { s, shared } = styles();
    const hud = new EndlessHud(s, shared, () => 0);
    const topOf = (label: string) => hud.view.getChildByLabel(label)!.getLocalBounds().minY;
    hud.render(reading({ record: 999999 }), 720, 240);
    expect(topOf('endless-bands')).toBeGreaterThanOrEqual(240);
    // The arrow to a record above the window reaches a little over the bar, never as far as the panel.
    expect(topOf('endless-marks')).toBeGreaterThanOrEqual(240 - s.recordHintSize * 2.5);
    hud.render(reading({ record: null }), 720);
    expect(topOf('endless-bands')).toBeCloseTo(s.top, 0);
  });

  it("leaves out this run's best while it is above the window", () => {
    const { s, shared } = styles();
    const hud = new EndlessHud(s, shared, () => 0);
    hud.render(reading({ altitude: 10000, bestAltitude: 16000, record: null }), 720);
    const marks = hud.view.getChildByLabel('endless-marks')!.getLocalBounds();
    expect(marks.minY).toBeGreaterThan(s.top + 50); // only the climber's marker, well down the bar
  });

  it('draws the fill under the climber only when something lies in the window', () => {
    const { s, shared } = styles();
    const hud = new EndlessHud(s, shared, () => 0);
    const fill = hud.view.getChildByLabel('endless-fill')!;
    hud.render(reading({ below: null }), 720);
    expect(fill.getLocalBounds().height).toBe(0);
    hud.render(reading({ below: { cause: 'tide', altitude: 11000 } }), 720);
    expect(fill.getLocalBounds().height).toBeGreaterThan(0);
    hud.render(reading({ below: { cause: 'tide', altitude: 2000 } }), 720);
    expect(fill.getLocalBounds().height).toBe(0);
  });
});
