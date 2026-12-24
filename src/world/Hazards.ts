/**
 * What makes the climb dangerous (hazards.config.json):
 * - leech 苔蛭: waits on a branch and bites on: slower, and holding on costs more, until it is shaken off
 *   (turning left and right, or a dash) or has had enough;
 * - beetle 角甲蟲: walks up and down a branch; hornet 風蜂: circles off a branch tip. Touching
 *   one hurts and throws the climber back; dashing into it knocks it away for `downTime` s;
 * - rockfall 落石: a line shows where a rock will come down, `warning` s ahead.
 *
 * placeHazards is deterministic for a tree and picks kinds by species. HazardField moves them and
 * says what happened; SurvivalSystem turns that into damage. Pure.
 */
import type { ArchetypeId, HazardKind, HazardsConfig } from '../config';
import { TAU, clamp, type Vec2 } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import type { Box } from './SeedField';
import type { Branch, TreeData } from './TreeGenerator';

export interface HazardSpot {
  id: number;
  kind: HazardKind;
  /** Where it lives: a leech's place, a hornet's centre, the head of a rock's line. */
  x: number;
  y: number;
  /** A beetle's way along the top of its branch. */
  path: Vec2[];
  /** 0..1: where in its round it starts. */
  phase: number;
}

/**
 * active: moving, or a leech or rock waiting; gone: knocked away, or a leech that let go;
 * cling: on the climber; warning, falling and resting: a rock's round.
 */
export type HazardPhase = 'active' | 'gone' | 'cling' | 'warning' | 'falling' | 'resting';

export interface HazardState {
  readonly spot: HazardSpot;
  phase: HazardPhase;
  /** Seconds in this phase. */
  time: number;
  /** Where it is now; a rock while it falls. */
  x: number;
  y: number;
  dir: -1 | 1;
}

export interface HazardTarget {
  /** The climber's body, swept over the step. */
  box: Box;
  x: number;
  y: number;
  dashing: boolean;
  /** Nothing bites or hits (just hit, or the run is over). */
  safe: boolean;
}

export type HazardEvent =
  | { type: 'touch'; kind: 'beetle' | 'hornet' | 'rockfall'; x: number; y: number; dir: -1 | 1 }
  | { type: 'swat'; kind: 'beetle' | 'hornet'; x: number; y: number }
  | { type: 'cling' | 'shake' | 'warn' | 'impact'; x: number; y: number };

const HAZARD_SALT = 0xda9e;
/** A beetle keeps off the trunk and off the very tip. */
const PATROL: readonly [number, number] = [0.35, 0.92];
/** Hazards on one stretch of the climb, whatever the DevPanel says. */
const MAX_HAZARDS = 200;

/** `density(altitude)` times `placement.perThousand` hazards per 1000 px between two altitudes. */
export function placeHazards(tree: TreeData, c: HazardsConfig, species: ArchetypeId, from: number, to: number, seed: number, density: (altitude: number) => number = () => 1): HazardSpot[] {
  const p = c.placement;
  const rng = new SeededRandom(seed ^ HAZARD_SALT);
  const weights = Object.entries(c.species[species]).filter(([, w]) => w > 0) as [HazardKind, number][];
  const total = weights.reduce((sum, [, w]) => sum + w, 0);
  const out: HazardSpot[] = [];
  const used = new Set<number>();
  if (total <= 0 || !(p.perThousand > 0)) return out;
  let at = Math.max(from, p.minAltitude);
  while (at < to - p.summitClearance && out.length < MAX_HAZARDS) {
    const step = 1000 / Math.max(p.perThousand * density(at), 0.05);
    const [pick, roll, along, phase] = [rng.next(), rng.next() * total, rng.next(), rng.next()];
    const free = tree.branches.filter((b) => b.altitude >= at && b.altitude < Math.min(at + step, to - p.summitClearance) && b.length >= p.minBranchLength && !used.has(b.id));
    at += step;
    const branch = free[Math.floor(pick * free.length)];
    if (!branch) continue;
    used.add(branch.id);
    let left = roll;
    const kind = weights.find(([, w]) => (left -= w) < 0)?.[0] ?? weights[0]![0];
    out.push({ id: out.length, kind, phase, ...home(branch, kind, along, c) });
  }
  return out;
}

function home(b: Branch, kind: HazardKind, along: number, c: HazardsConfig): Pick<HazardSpot, 'x' | 'y' | 'path'> {
  const top = b.points.map((p, i) => ({ x: p.x, y: p.y - b.widths[i]! / 2 }));
  const last = top.length - 1;
  if (kind === 'beetle') {
    const lo = b.kind === 'crossbar' ? 1 - PATROL[1] : PATROL[0];
    const path = top.slice(Math.round(lo * last), Math.round(PATROL[1] * last) + 1);
    return { ...path[0]!, path };
  }
  const tip = top[last]!;
  if (kind === 'hornet') return { x: tip.x + b.side * c.hornet.rangeX * 0.4, y: tip.y - c.hornet.rangeY - 40, path: [] };
  const spot = top[clamp(Math.round((0.45 + 0.45 * along) * last), 0, last)]!;
  return { x: spot.x, y: spot.y, path: [] };
}

export class HazardField {
  states: HazardState[] = [];
  /** Turns made against the leeches so far. */
  private turns = 0;
  private time = 0;

  constructor(private readonly config: HazardsConfig) {}

  /** Swap the hazards in play, keeping the state of those that stay (endless chunks); on another tree the same id is another hazard. */
  setSpots(spots: readonly HazardSpot[]): void {
    const before = new Map(this.states.map((s) => [s.spot, s]));
    this.states = spots.map((spot) => before.get(spot) ?? { spot, phase: 'active', time: 0, x: spot.x, y: spot.y, dir: 1 });
  }

  /** Leeches on the climber. */
  get clinging(): number {
    return this.states.filter((s) => s.phase === 'cling').length;
  }

  /** The climber turned round: after `shakeTurns` one leech falls off. */
  turn(): HazardEvent[] {
    if (this.clinging === 0) return [];
    if (++this.turns < this.config.leech.shakeTurns) return [];
    return this.drop(1);
  }

  /** One fixed step; what happened to the climber in it. */
  step(dt: number, target: HazardTarget): HazardEvent[] {
    const events: HazardEvent[] = target.dashing ? this.drop(Infinity) : [];
    this.time += dt;
    for (const s of this.states) {
      s.time += dt;
      if (s.spot.kind === 'leech') this.stepLeech(s, target, events);
      else if (s.spot.kind === 'rockfall') this.stepRock(s, dt, target, events);
      else this.stepRoamer(s, s.spot.kind, target, events);
    }
    return events;
  }

  reset(): void {
    for (const s of this.states) Object.assign(s, { phase: 'active', time: 0, x: s.spot.x, y: s.spot.y, dir: 1 });
    this.turns = 0;
    this.time = 0; // beetles and hornets start their rounds over
  }

  /** Let go of everything on the climber (a respawn or teleport). */
  forget(): void {
    this.drop(Infinity);
  }

  private drop(most: number): HazardEvent[] {
    this.turns = 0;
    return this.states
      .filter((s) => s.phase === 'cling')
      .slice(0, most)
      .map((s) => {
        enter(s, 'gone');
        return { type: 'shake', x: s.x, y: s.y };
      });
  }

  private stepLeech(s: HazardState, target: HazardTarget, events: HazardEvent[]): void {
    const c = this.config.leech;
    if (s.phase === 'cling') {
      s.x = target.x;
      s.y = target.y;
      if (s.time < c.clingTime) return;
      enter(s, 'gone');
      events.push({ type: 'shake', x: s.x, y: s.y });
    } else if (s.phase === 'gone') {
      if (s.time < c.respawn) return;
      enter(s, 'active');
      s.x = s.spot.x;
      s.y = s.spot.y;
    } else if (!target.safe && !target.dashing && this.clinging < c.max && touches(target.box, s.x, s.y - c.radius / 2, c.radius)) {
      enter(s, 'cling');
      this.turns = 0;
      events.push({ type: 'cling', x: s.x, y: s.y });
    }
  }

  private stepRoamer(s: HazardState, kind: 'beetle' | 'hornet', target: HazardTarget, events: HazardEvent[]): void {
    const c = this.config[kind];
    if (s.phase === 'gone') {
      if (s.time < c.downTime) return;
      enter(s, 'active');
    }
    const from = s.x;
    const at = kind === 'beetle' ? beetleAt(s.spot, this.time, c.speed) : hornetAt(s.spot, this.time, this.config.hornet);
    s.x = at.x;
    s.y = at.y - (kind === 'beetle' ? c.radius * 0.7 : 0);
    if (Math.abs(s.x - from) > 1e-6) s.dir = s.x > from ? 1 : -1;
    if (!touches(target.box, s.x, s.y, c.radius)) return;
    if (target.dashing) {
      enter(s, 'gone');
      events.push({ type: 'swat', kind, x: s.x, y: s.y });
    } else if (!target.safe) {
      events.push({ type: 'touch', kind, x: s.x, y: s.y, dir: target.x < s.x ? -1 : 1 });
    }
  }

  private stepRock(s: HazardState, dt: number, target: HazardTarget, events: HazardEvent[]): void {
    const c = this.config.rockfall;
    const [top, bottom] = [s.spot.y - Math.max(c.above, 0), s.spot.y + Math.max(c.below, 0)];
    if (s.phase === 'active') {
      if (target.safe || Math.abs(target.x - s.spot.x) > c.trigger || target.y < top + c.headroom || target.y > bottom) return;
      enter(s, 'warning');
      s.y = top;
      events.push({ type: 'warn', x: s.spot.x, y: target.y });
    } else if (s.phase === 'warning') {
      if (s.time >= c.warning) enter(s, 'falling');
    } else if (s.phase === 'falling') {
      const from = s.y;
      s.y = Math.min(s.y + Math.max(c.speed, 1) * dt, bottom);
      const [r, b] = [c.radius, target.box];
      const hit = b.left - r < s.x && b.right + r > s.x && b.top - r < s.y && b.bottom + r > from;
      if (hit && !target.safe) events.push({ type: 'touch', kind: 'rockfall', x: s.x, y: s.y, dir: target.x < s.x ? -1 : 1 });
      if ((hit && !target.safe) || s.y >= bottom) {
        events.push({ type: 'impact', x: s.x, y: s.y });
        enter(s, 'resting');
      }
    } else if (s.time >= c.rest) {
      enter(s, 'active');
    }
  }
}

function enter(s: HazardState, phase: HazardPhase): void {
  s.phase = phase;
  s.time = 0;
}

function touches(box: Box, x: number, y: number, radius: number): boolean {
  return Math.hypot(x - clamp(x, box.left, box.right), y - clamp(y, box.top, box.bottom)) <= radius;
}

/** Up and down its branch at `speed`. */
export function beetleAt(spot: HazardSpot, time: number, speed: number): Vec2 {
  const { path } = spot;
  const lengths = path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y));
  const length = lengths.reduce((sum, l) => sum + l, 0);
  if (length <= 0) return path[0] ?? { x: spot.x, y: spot.y };
  const round = (((spot.phase * 2 * length + time * Math.max(speed, 0)) % (2 * length)) + 2 * length) % (2 * length);
  let left = round > length ? 2 * length - round : round;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]!) {
      const u = lengths[i]! > 0 ? left / lengths[i]! : 0;
      return { x: path[i]!.x + (path[i + 1]!.x - path[i]!.x) * u, y: path[i]!.y + (path[i + 1]!.y - path[i]!.y) * u };
    }
    left -= lengths[i]!;
  }
  return path.at(-1)!;
}

/** A lying figure of eight round its home. */
export function hornetAt(spot: HazardSpot, time: number, c: HazardsConfig['hornet']): Vec2 {
  const a = spot.phase * TAU + time * c.speed;
  return { x: spot.x + Math.sin(a) * c.rangeX, y: spot.y + Math.sin(2 * a) * c.rangeY };
}
