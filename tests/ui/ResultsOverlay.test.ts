import { describe, expect, it } from 'vitest';
import { summarizeRun } from '../../src/ui/ResultsOverlay';

describe('summarizeRun', () => {
  it('lists time, seeds and unlocked abilities', () => {
    const view = summarizeRun({ time: 125.4, seeds: 5, total: 12, abilities: ['二段衝刺'], best: null });
    expect(view.rows).toEqual([
      ['用時', '2:05.4'],
      ['風之種子', '5 / 12'],
      ['解鎖能力', '二段衝刺'],
    ]);
    expect(view.badges).toEqual([]);
  });

  it('celebrates a full collection and a new best time on this tree', () => {
    const view = summarizeRun({ time: 90, seeds: 12, total: 12, abilities: ['二段衝刺', '滑翔氣流視覺化'], best: 100 });
    expect(view.rows).toContainEqual(['解鎖能力', '二段衝刺、滑翔氣流視覺化']);
    expect(view.rows).toContainEqual(['本棵樹最佳', '1:30.0']);
    expect(view.badges).toEqual(['全收集', '新紀錄']);
  });

  it('marks a debug-assisted climb and never calls it a record', () => {
    const view = summarizeRun({ time: 1, seeds: 12, total: 12, abilities: [], best: 100, assisted: true });
    expect(view.badges).toEqual(['除錯輔助']);
    expect(view.rows).toContainEqual(['本棵樹最佳', '1:40.0']);
  });

  it('shows the earlier best when this climb was slower, and a dash when nothing unlocked', () => {
    const view = summarizeRun({ time: 140, seeds: 0, total: 12, abilities: [], best: 100 });
    expect(view.rows).toContainEqual(['解鎖能力', '—']);
    expect(view.rows).toContainEqual(['本棵樹最佳', '1:40.0']);
    expect(view.badges).toEqual([]);
  });
});

describe('summarizeRun flow combo', () => {
  it('lists the flow total and the longest chain when given', () => {
    const view = summarizeRun({ time: 90, seeds: 3, total: 12, abilities: [], best: null, flow: { total: 1840, bestLinks: 7, longestScore: 620 } });
    expect(view.rows).toContainEqual(['風流分數', '1840']);
    expect(view.rows).toContainEqual(['最長連段', '7 連（620 分）']);
  });

  it('shows a dash for a climb without any banked chain', () => {
    const view = summarizeRun({ time: 90, seeds: 3, total: 12, abilities: [], best: null, flow: { total: 0, bestLinks: 0, longestScore: 0 } });
    expect(view.rows).toContainEqual(['最長連段', '—']);
  });
});

describe('summarizeRun endless', () => {
  it('titles a fall into the clouds and lists the height reached, with no seed total', () => {
    const view = summarizeRun({
      mode: 'endless',
      altitude: 23456.7,
      time: 300,
      seeds: 14,
      total: 0,
      abilities: ['二段衝刺'],
      best: null,
      flow: { total: 900, bestLinks: 5, longestScore: 300 },
    });
    expect(view.title).toBe('墜入雲海');
    expect(view.rows).toContainEqual(['最高海拔', '23457']);
    expect(view.rows).toContainEqual(['風之種子', '14']);
    expect(view.rows).toContainEqual(['風流分數', '900']);
    expect(view.badges).toEqual([]);
  });

  it('keeps the summit title for a classic climb', () => {
    expect(summarizeRun({ time: 90, seeds: 3, total: 12, abilities: [], best: null }).title).toBe('抵達樹冠之巔');
  });
});
