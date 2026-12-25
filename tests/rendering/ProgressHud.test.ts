import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { HUD_BANDS, ProgressHud, bandEdge, formatTime, progressY, seedCounter } from '../../src/rendering/ProgressHud';

describe('formatTime', () => {
  it('shows minutes, seconds and tenths, never rounding up into the next second', () => {
    expect(formatTime(0)).toBe('0:00.0');
    expect(formatTime(65.34)).toBe('1:05.3');
    expect(formatTime(59.99)).toBe('0:59.9');
    expect(formatTime(3599.99)).toBe('59:59.9');
  });

  it('treats negative and non-finite times as zero', () => {
    expect(formatTime(-3)).toBe('0:00.0');
    expect(formatTime(Number.NaN)).toBe('0:00.0');
  });
});

describe('progressY', () => {
  it('maps the start to the bottom of the bar and the summit to its top', () => {
    expect(progressY(0, 5000, 100, 600)).toBe(600);
    expect(progressY(5000, 5000, 100, 600)).toBe(100);
    expect(progressY(2500, 5000, 100, 600)).toBe(350);
  });

  it('stays on the bar below the start, above the summit and with no summit', () => {
    expect(progressY(-200, 5000, 100, 600)).toBe(600);
    expect(progressY(9000, 5000, 100, 600)).toBe(100);
    expect(progressY(100, 0, 100, 600)).toBe(100);
  });
});

describe('bandEdge', () => {
  it('cuts the bar into bands that meet on whole pixels, so that no line shows between them', () => {
    expect([bandEdge(0, 207, 708), bandEdge(HUD_BANDS, 207, 708)]).toEqual([708, 207]);
    for (let i = 0; i < HUD_BANDS; i++) {
      expect(Number.isInteger(bandEdge(i, 207, 708))).toBe(true);
      expect(bandEdge(i + 1, 207, 708)).toBeLessThan(bandEdge(i, 207, 708));
    }
  });
});

describe('seedCounter', () => {
  it('shows collected / total on a classic climb and only the count in endless mode', () => {
    expect(seedCounter(3, 12)).toBe('風之種子 3 / 12');
    expect(seedCounter(20, null)).toBe('風之種子 20');
  });
});

describe('ProgressHud in endless mode', () => {
  const reading = (endless: boolean) => ({
    altitude: 100, bestAltitude: 100, summit: 5000, seeds: [], isCollected: () => false, bandColors: [], endless,
  });

  it('leaves the bar to EndlessHud and brings it back for a classic climb', () => {
    const hud = new ProgressHud(createConfig().render.progressHud, createConfig().render.ui);
    const bar = () => ['progress-bands', 'progress-bar'].map((label) => hud.view.getChildByLabel(label)!.visible);
    hud.render(reading(true), 1280, 720, 1 / 60);
    expect(bar()).toEqual([false, false]);
    hud.render(reading(false), 1280, 720, 1 / 60);
    expect(bar()).toEqual([true, true]);
  });
});
