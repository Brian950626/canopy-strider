/**
 * Endless mode's records, kept in the browser (localStorage) between visits:
 * - the highest altitude, the longest flow chain (with its own score) and the highest flow total,
 *   each the best over all runs, so they may come from different ones;
 * - one board for pure climbs ('calm') and one for runs with the rising mist tide ('tide'),
 *   because the two are not equally hard;
 * - whether the player last chose the tide.
 *
 * Storage may be blocked, full or hold junk: records then last for the session, never an error.
 * Every save merges with what is stored, so two open tabs cannot undo each other's records.
 */
export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type EndlessBoard = 'calm' | 'tide';

export interface EndlessRecord {
  altitude: number;
  /** Longest chain, in moves. */
  links: number;
  /** That chain's own score. */
  chainScore: number;
  /** Flow total of one run. */
  flow: number;
}

interface Saved {
  boards: Record<EndlessBoard, EndlessRecord | null>;
  tide: boolean | null;
}

/** A new version whenever the rules change so much that runs no longer compare. v3: harder hazards, and only potions heal. */
const STORAGE_KEY = 'canopy-strider.endless.v3';
/** Newest first. Records under easier rules stay stored here, unused but for the tide choice. */
const OLDER_KEYS = ['canopy-strider.endless.v2', 'canopy-strider.endless.v1'];
const BOARDS: readonly EndlessBoard[] = ['calm', 'tide'];

/** A run as a record: whole numbers, as shown, so an equal number never counts as beaten. */
export function recordOf(altitude: number, flow: { bestLinks: number; longestScore: number; total: number }): EndlessRecord {
  return { altitude: Math.round(altitude), links: flow.bestLinks, chainScore: Math.round(flow.longestScore), flow: Math.round(flow.total) };
}

/** A longer chain wins; of two as long, the higher score (as FlowCombo keeps them). */
function betterChain(a: EndlessRecord, b: EndlessRecord): boolean {
  return a.links > b.links || (a.links === b.links && a.chainScore > b.chainScore);
}

function merge(a: EndlessRecord | null, b: EndlessRecord | null): EndlessRecord | null {
  if (!a || !b) return a ?? b;
  const chain = betterChain(b, a) ? b : a;
  return { altitude: Math.max(a.altitude, b.altitude), links: chain.links, chainScore: chain.chainScore, flow: Math.max(a.flow, b.flow) };
}

export interface RunComparison {
  /** No record existed yet on this board. */
  first: boolean;
  altitude: boolean;
  chain: boolean;
  flow: boolean;
}

/** Which records `run` beat; a first run beats none, it sets them. */
export function compareRun(run: EndlessRecord, previous: EndlessRecord | null): RunComparison {
  if (!previous) return { first: true, altitude: false, chain: false, flow: false };
  return { first: false, altitude: run.altitude > previous.altitude, chain: betterChain(run, previous), flow: run.flow > previous.flow };
}

export class EndlessRecords {
  /** This session's saves, in case storage refuses them. */
  private readonly session: Saved = { boards: { calm: null, tide: null }, tide: null };

  /** `open` returns the storage; it may throw or return null when the browser blocks it. */
  constructor(private readonly open: () => StoragePort | null) {}

  /** The records on a board, or null before its first run. */
  best(board: EndlessBoard): EndlessRecord | null {
    return this.load().boards[board];
  }

  /** The player's last tide choice, or null if they never made one. */
  get tide(): boolean | null {
    return this.load().tide;
  }

  setTide(on: boolean): void {
    this.session.tide = on;
    this.store();
  }

  /** Keep whatever `run` improved on its board; a run that never left the swamp sets nothing. */
  save(board: EndlessBoard, run: EndlessRecord): void {
    if (run.altitude <= 0) return;
    this.session.boards[board] = merge(this.session.boards[board], run);
    this.store();
  }

  private load(): Saved {
    const stored = this.read();
    return {
      boards: { calm: merge(stored.boards.calm, this.session.boards.calm), tide: merge(stored.boards.tide, this.session.boards.tide) },
      tide: this.session.tide ?? stored.tide ?? this.olderTide(),
    };
  }

  private olderTide(): boolean | null {
    for (const key of OLDER_KEYS) {
      const { tide } = this.read(key);
      if (tide !== null) return tide;
    }
    return null;
  }

  private store(): void {
    try {
      this.open()?.setItem(STORAGE_KEY, JSON.stringify(this.load()));
    } catch {
      // Blocked or full: `session` still has it until the tab closes.
    }
  }

  private read(key = STORAGE_KEY): Saved {
    const empty: Saved = { boards: { calm: null, tide: null }, tide: null };
    try {
      const data: unknown = JSON.parse(this.open()?.getItem(key) ?? 'null');
      if (!isObject(data)) return empty;
      if (typeof data.tide === 'boolean') empty.tide = data.tide;
      const { boards } = data;
      if (isObject(boards)) for (const b of BOARDS) empty.boards[b] = parseRecord(boards[b]);
      return empty;
    } catch {
      return empty; // blocked, or not our JSON
    }
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** A stored record, or null without a usable altitude; other bad values count as 0. */
function parseRecord(v: unknown): EndlessRecord | null {
  if (!isObject(v) || typeof v.altitude !== 'number' || !Number.isFinite(v.altitude)) return null;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(x, 0) : 0);
  return { altitude: n(v.altitude), links: n(v.links), chainScore: n(v.chainScore), flow: n(v.flow) };
}

/** Tells once per run when the climb passes the altitude record it started against. */
export class RecordChase {
  private target: number | null = null;

  start(previous: EndlessRecord | null): void {
    this.target = previous ? previous.altitude : null;
  }

  /** True on the first call whose altitude, in whole numbers, is over the record. */
  passed(altitude: number): boolean {
    if (this.target === null || Math.round(altitude) <= this.target) return false;
    this.target = null;
    return true;
  }
}
