import { describe, expect, it } from 'vitest';
import { resultsPage, summarizeRun, tideButtonLabel } from '../../src/ui/ResultsOverlay';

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

describe('summarizeRun endless records', () => {
  const run = {
    mode: 'endless' as const,
    altitude: 23456.7,
    time: 300,
    seeds: 14,
    total: 0,
    abilities: [],
    best: null,
    flow: { total: 900, bestLinks: 5, longestScore: 300 },
  };

  it('puts the standing record beside each value it did not beat', () => {
    const view = summarizeRun({ ...run, record: { tide: false, previous: { altitude: 30000, links: 7, chainScore: 620, flow: 1840 } } });
    expect(view.rows).toContainEqual(['最高海拔', '23457 · 紀錄 30000']);
    expect(view.rows).toContainEqual(['風流分數', '900 · 紀錄 1840']);
    expect(view.rows).toContainEqual(['最長連段', '5 連（300 分） · 紀錄 7 連（620 分）']);
    expect(view.badges).toEqual([]);
  });

  it('names the old record beside each value that beat it, with a badge', () => {
    const view = summarizeRun({ ...run, record: { tide: false, previous: { altitude: 21000, links: 7, chainScore: 620, flow: 800 } } });
    expect(view.rows).toContainEqual(['最高海拔', '23457 · 新紀錄（原 21000）']);
    expect(view.rows).toContainEqual(['風流分數', '900 · 新紀錄（原 800）']);
    expect(view.rows).toContainEqual(['最長連段', '5 連（300 分） · 紀錄 7 連（620 分）']);
    expect(view.badges).toEqual(['新紀錄']);
  });

  it('marks the first run on a board and compares nothing', () => {
    const view = summarizeRun({ ...run, record: { tide: false, previous: null } });
    expect(view.rows).toContainEqual(['最高海拔', '23457']);
    expect(view.badges).toEqual(['首次紀錄']);
  });

  it('gives no first-record badge to a run that never left the swamp', () => {
    expect(summarizeRun({ ...run, altitude: 0, record: { tide: true, previous: null } }).badges).toEqual([]);
  });

  it('never calls a debug-assisted run a record', () => {
    const view = summarizeRun({ ...run, assisted: true, record: { tide: false, previous: { altitude: 21000, links: 1, chainScore: 1, flow: 1 } } });
    expect(view.rows).toContainEqual(['最高海拔', '23457 · 紀錄 21000']);
    expect(view.badges).toEqual(['除錯輔助']);
    expect(summarizeRun({ ...run, assisted: true, record: { tide: false, previous: null } }).badges).toEqual(['除錯輔助']);
  });

  it('shows a dash for the chain when neither this run nor the record has one', () => {
    const view = summarizeRun({ ...run, flow: { total: 0, bestLinks: 0, longestScore: 0 }, record: { tide: false, previous: { altitude: 1, links: 0, chainScore: 0, flow: 0 } } });
    expect(view.rows).toContainEqual(['最長連段', '—']);
    expect(view.rows).toContainEqual(['風流分數', '0 · 紀錄 0']);
  });

  it('names the first chain ever banked as the record it is', () => {
    const view = summarizeRun({ ...run, record: { tide: false, previous: { altitude: 30000, links: 0, chainScore: 0, flow: 5000 } } });
    expect(view.rows).toContainEqual(['最長連段', '5 連（300 分） · 新紀錄（原 —）']);
    expect(view.badges).toEqual(['新紀錄']);
  });

  it('says which challenge it was, and what ended it', () => {
    const calm = summarizeRun({ ...run, cause: 'clouds', record: { tide: false, previous: null } });
    expect(calm.title).toBe('墜入雲海');
    expect(calm.rows).toContainEqual(['挑戰', '純攀升']);
    const tide = summarizeRun({ ...run, cause: 'tide', record: { tide: true, previous: null } });
    expect(tide.title).toBe('沒入山嵐');
    expect(tide.rows).toContainEqual(['挑戰', '山嵐潮汐']);
  });
});

describe('resultsPage', () => {
  const flow = { total: 1840, bestLinks: 7, longestScore: 620 };
  const summit = summarizeRun({ time: 90, seeds: 3, total: 12, abilities: ['二段衝刺'], best: 100, flow });
  const fallen = summarizeRun({ time: 80, seeds: 3, total: 12, abilities: [], best: null, altitude: 4210.6, summit: 9233, cause: 'hp', flow });
  const endless = summarizeRun({ mode: 'endless', time: 300, seeds: 14, total: 0, abilities: [], best: null, altitude: 23456.7, flow, record: { tide: true, previous: { altitude: 30000, links: 9, chainScore: 900, flow: 100 } } });

  it('puts three figures up front, the one the run was about first', () => {
    const labels = (view: typeof summit) => resultsPage(view).figures.map((l) => l.label);
    expect(labels(summit)).toEqual(['用時', '風之種子', '風流分數']);
    expect(labels(fallen)).toEqual(['最高海拔', '用時', '風之種子']);
    expect(labels(endless)).toEqual(['最高海拔', '用時', '風之種子']);
  });

  it('keeps every other row, once, in the list below', () => {
    for (const view of [summit, fallen, endless]) {
      const { figures, lines } = resultsPage(view);
      expect([...figures, ...lines].map((l) => l.label).sort()).toEqual(view.rows.map(([label]) => label).sort());
      expect(lines.length).toBeGreaterThan(0);
    }
  });

  it('sets the record beside a value apart from the value', () => {
    expect(resultsPage(endless).figures[0]).toEqual({ label: '最高海拔', value: '23457', note: '紀錄 30000' });
    expect(resultsPage(endless).lines).toContainEqual({ label: '風流分數', value: '1840', note: '新紀錄（原 100）' });
    expect(resultsPage(fallen).figures[0]).toEqual({ label: '最高海拔', value: '4211 / 9233', note: '' });
  });

  it('names what was climbed at the top of the page', () => {
    expect(summarizeRun({ time: 90, seeds: 3, total: 12, abilities: [], best: null, tree: '古榕' }).place).toBe('古榕');
    expect(summit.place).toBe('經典模式');
    expect(endless.place).toBe('無盡模式');
  });

  it('says by its tone how the run ended', () => {
    expect(summit.tone).toBe('win');
    expect(fallen.tone).toBe('loss');
    expect(endless.tone).toBe('win'); // it fell, but with a new record
    expect(summarizeRun({ mode: 'endless', time: 1, seeds: 0, total: 0, abilities: [], best: null, altitude: 0 }).tone).toBe('loss');
    expect(summarizeRun({ mode: 'endless', time: 1, seeds: 0, total: 0, abilities: [], best: null, altitude: 9e5, assisted: true, record: { tide: false, previous: null } }).tone).toBe('loss');
  });
});

describe('tideButtonLabel', () => {
  it('says whether the next run has the tide', () => {
    expect(tideButtonLabel(true)).toBe('山嵐潮汐：開 (T)');
    expect(tideButtonLabel(false)).toBe('山嵐潮汐：關 (T)');
  });
});

describe('summarizeRun after a defeat', () => {
  const run = { time: 80, seeds: 3, total: 12, abilities: [], best: 100, altitude: 4210.6, summit: 9233 };

  it('says what ended a classic climb and how far it got, and never sets a best time', () => {
    const view = summarizeRun({ ...run, cause: 'hp' });
    expect(view.title).toBe('傷重力竭');
    expect(view.rows[0]).toEqual(['最高海拔', '4211 / 9233']);
    expect(view.rows).toContainEqual(['本棵樹最佳', '1:40.0']);
    expect(view.badges).toEqual([]);
    expect(summarizeRun({ ...run, cause: 'miasma' }).title).toBe('沒入瘴氣');
  });

  it('names the same causes in endless mode', () => {
    expect(summarizeRun({ ...run, mode: 'endless', cause: 'hp' }).title).toBe('傷重力竭');
    expect(summarizeRun({ ...run, mode: 'endless', cause: 'miasma' }).title).toBe('沒入瘴氣');
  });
});
