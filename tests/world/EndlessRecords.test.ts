import { describe, expect, it } from 'vitest';
import { EndlessRecords, RecordChase, compareRun, recordOf, type EndlessRecord, type StoragePort } from '../../src/world/EndlessRecords';

class MemoryStorage implements StoragePort {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

const record = (altitude: number, links = 0, chainScore = 0, flow = 0): EndlessRecord => ({ altitude, links, chainScore, flow });

describe('recordOf', () => {
  it('takes the run in whole numbers, as the results show them', () => {
    expect(recordOf(18300.4, { bestLinks: 7, longestScore: 620, total: 1840 })).toEqual(record(18300, 7, 620, 1840));
  });
});

describe('EndlessRecords', () => {
  it('has no record before the first run', () => {
    expect(new EndlessRecords(() => new MemoryStorage()).best('calm')).toBeNull();
  });

  it('keeps the best of each value over runs, also after a reload', () => {
    const storage = new MemoryStorage();
    const records = new EndlessRecords(() => storage);
    records.save('calm', record(9000, 4, 200, 900));
    records.save('calm', record(7000, 6, 150, 1200));
    expect(new EndlessRecords(() => storage).best('calm')).toEqual(record(9000, 6, 150, 1200));
  });

  it.each(['v1', 'v2'])('starts a new board for the harder rules: records under %s stay stored but do not count, the tide choice does', (version) => {
    const storage = new MemoryStorage();
    const key = `canopy-strider.endless.${version}`;
    const old = JSON.stringify({ boards: { calm: record(30000), tide: record(20000) }, tide: true });
    storage.setItem(key, old);
    const records = new EndlessRecords(() => storage);
    expect(records.best('calm')).toBeNull();
    expect(records.best('tide')).toBeNull();
    expect(records.tide).toBe(true);
    records.save('calm', record(500));
    expect(new EndlessRecords(() => storage).best('calm')).toEqual(record(500));
    expect(storage.getItem(key)).toBe(old);
    records.setTide(false);
    expect(new EndlessRecords(() => storage).tide).toBe(false);
    expect(storage.getItem(key)).toBe(old);
  });

  it('takes the tide choice from the newest older board that has one', () => {
    const storage = new MemoryStorage();
    const chose = (version: string, tide: boolean | null) =>
      storage.setItem(`canopy-strider.endless.${version}`, JSON.stringify({ boards: { calm: null, tide: null }, tide }));
    chose('v1', true);
    chose('v2', false);
    expect(new EndlessRecords(() => storage).tide).toBe(false);
    chose('v2', null);
    expect(new EndlessRecords(() => storage).tide).toBe(true);
  });

  it('keeps the higher score of two chains as long', () => {
    const records = new EndlessRecords(() => new MemoryStorage());
    records.save('calm', record(1, 5, 300));
    records.save('calm', record(1, 5, 250));
    expect(records.best('calm')).toEqual(record(1, 5, 300));
    records.save('calm', record(1, 5, 410));
    expect(records.best('calm')).toEqual(record(1, 5, 410));
  });

  it('keeps pure climbs and tide runs apart', () => {
    const records = new EndlessRecords(() => new MemoryStorage());
    records.save('calm', record(9000));
    records.save('tide', record(4000));
    expect(records.best('calm')?.altitude).toBe(9000);
    expect(records.best('tide')?.altitude).toBe(4000);
  });

  it('merges with what another tab saved meanwhile', () => {
    const storage = new MemoryStorage();
    const a = new EndlessRecords(() => storage);
    const b = new EndlessRecords(() => storage);
    a.save('calm', record(12000));
    b.save('calm', record(5000, 8, 700));
    expect(new EndlessRecords(() => storage).best('calm')).toEqual(record(12000, 8, 700)); // what is really stored
  });

  it('keeps no record of a run that never left the swamp', () => {
    const storage = new MemoryStorage();
    const records = new EndlessRecords(() => storage);
    records.save('calm', record(0));
    expect(records.best('calm')).toBeNull();
    expect(new EndlessRecords(() => storage).best('calm')).toBeNull();
  });

  it('remembers the tide choice, null until one was made', () => {
    const storage = new MemoryStorage();
    const records = new EndlessRecords(() => storage);
    expect(records.tide).toBeNull();
    records.setTide(true);
    records.save('tide', record(100));
    expect(new EndlessRecords(() => storage).tide).toBe(true);
    records.setTide(false);
    expect(new EndlessRecords(() => storage).tide).toBe(false);
    expect(new EndlessRecords(() => storage).best('tide')?.altitude).toBe(100);
  });

  it('works for the session when storage is blocked or full', () => {
    const blocked = new EndlessRecords(() => {
      throw new Error('SecurityError');
    });
    blocked.save('calm', record(800));
    blocked.setTide(true);
    expect(blocked.best('calm')?.altitude).toBe(800);
    expect(blocked.tide).toBe(true);

    const full = new EndlessRecords(() => ({
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    }));
    full.save('calm', record(900));
    expect(full.best('calm')?.altitude).toBe(900);
  });

  it('ignores broken or foreign data instead of failing', () => {
    const storage = new MemoryStorage();
    const records = new EndlessRecords(() => storage);
    records.save('calm', record(10));
    const key = [...storage.items.keys()][0]!;
    for (const bad of ['{', 'null', '[]', '{"boards":{"calm":{"altitude":"high"}}}', '{"boards":{"calm":5},"tide":"yes"}']) {
      storage.items.set(key, bad);
      const fresh = new EndlessRecords(() => storage);
      expect(fresh.best('calm')).toBeNull();
      expect(fresh.tide).toBeNull();
    }
    storage.items.set(key, '{"boards":{"calm":{"altitude":500,"links":-3,"chainScore":null,"flow":1e999}}}');
    expect(new EndlessRecords(() => storage).best('calm')).toEqual(record(500));
  });
});

describe('compareRun', () => {
  it('calls the first run first, not a broken record', () => {
    expect(compareRun(record(5000, 3, 90, 90), null)).toEqual({ first: true, altitude: false, chain: false, flow: false });
  });

  it('marks each value that beat the record, and not a tie', () => {
    const previous = record(5000, 5, 300, 900);
    expect(compareRun(record(5001, 5, 300, 900), previous)).toEqual({ first: false, altitude: true, chain: false, flow: false });
    expect(compareRun(record(100, 6, 10, 900), previous)).toEqual({ first: false, altitude: false, chain: true, flow: false });
    expect(compareRun(record(100, 5, 301, 901), previous)).toEqual({ first: false, altitude: false, chain: true, flow: true });
  });
});

describe('RecordChase', () => {
  it('reports passing the old altitude record once per run', () => {
    const chase = new RecordChase();
    chase.start(record(5000));
    expect(chase.passed(4999)).toBe(false);
    expect(chase.passed(5000.3)).toBe(false); // still shown as 5000
    expect(chase.passed(5001)).toBe(true);
    expect(chase.passed(6000)).toBe(false);
    chase.start(record(6000));
    expect(chase.passed(6001)).toBe(true);
  });

  it('stays quiet when there is no record to pass', () => {
    const chase = new RecordChase();
    chase.start(null);
    expect(chase.passed(9000)).toBe(false);
  });
});
