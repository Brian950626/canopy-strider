/**
 * Special anchors (world.config.json `specialAnchors`, read live): some of the tree's own
 * anchors are marked as one of three kinds, each with its own rule.
 * - spring 彈性藤芽: let go after hanging at least `springMinHang` and it flings the player on:
 *   `springBoost` along the swing (never downward) plus `springLift` up, capped at
 *   `springMaxSpeed` unless the swing was already faster. Then it re-coils for `springRecharge`
 *   s, an ordinary anchor meanwhile.
 * - deadwood 限時枯枝: hooking it starts a crack that snaps `deadwoodBreakTime` s later, held or
 *   not. Still hanging then: the vine is cut ('deadwood:snap' holding, reported before the cut).
 *   Letting go in time, after at least `deadwoodMinHang`, is an escape, once per crack. Broken,
 *   it cannot be hooked until it regrows `deadwoodRegrowTime` s later.
 * - rod 避雷銅花: in the storm band only; charges at `rodChargeRate` x storm level per second.
 *   It draws a lightning strike aimed within `rodAttractRadius` of it when the player is within
 *   `rodAttractHeight` of its height (main.ts redirects the strike to it, which also charges it
 *   full). Hooked fully charged, it discharges: `rodDischargeEnergy` wind energy (even during a
 *   lightning hit's recharge pause) and the air dashes back.
 *
 * placeSpecials picks the anchors from its own random stream, so it never moves the tree.
 * SpecialAnchors runs once per fixed step after the player moved and after lightning: it spots
 * hooks and let-gos by comparing the hooked anchor with last step's, applies their effects
 * through SpecialPlayer and reports them on the EventBus.
 */
import type { SpecialAnchorsConfig, WeatherConfig } from '../config';
import type { EventBus } from '../core/EventBus';
import type { GameEvents, SpecialKind } from '../core/GameEvents';
import type { Vec2 } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import type { AnchorPoint } from '../entities/player/Grapple';
import type { PlayerStateId } from '../entities/player/PlayerStateMachine';
import type { TreeData } from './TreeGenerator';

export type { SpecialKind };

export interface SpecialSpot {
  anchorId: number;
  branchId: number;
  kind: SpecialKind;
  x: number;
  y: number;
}

/** ready (a spring coiled, a twig whole, a rod any charge); recharging spring; cracking or broken twig. */
export type SpecialPhase = 'ready' | 'recharging' | 'cracking' | 'broken';

export interface SpecialState {
  readonly spot: SpecialSpot;
  phase: SpecialPhase;
  /** Seconds left in a timed phase (recharging, cracking, broken), 0 otherwise. */
  timer: number;
  /** Rods: 0..1. */
  charge: number;
  /** Twigs: this crack has already counted an escape. */
  escaped: boolean;
}

/** What SpecialAnchors needs of the player (PlayerEntity). */
export interface SpecialPlayer {
  readonly anchor: AnchorPoint | null;
  readonly state: PlayerStateId;
  readonly stunned: boolean;
  readonly body: { readonly vel: Vec2 };
  /** Add energy past any recharge pause; returns how much was added. */
  readonly energy: { charge(amount: number): number };
  /** Let go of the vine now, keeping the velocity. */
  dropVine(): void;
  refreshAirDashes(): void;
  /** The anchors the grapple may hook. */
  setAnchors(anchors: readonly AnchorPoint[]): void;
}

export type StormBand = Pick<WeatherConfig['storm'], 'fromAltitude' | 'toAltitude'>;

/** Decorrelates special placement from the tree, seeds and weather, which share the world seed. */
const SPECIAL_SEED_SALT = 0x5ec1a1;
/** Absorbs float error so timers end on the step that uses them up. */
const EPSILON = 1e-9;
/** Below this speed (px/s) a let-go has no direction: the spring only lifts. */
const MIN_FLING_SPEED = 1e-3;

/**
 * Pick special anchors: `rodCount` copper blossoms on tip anchors, one per equal altitude slice
 * of the storm band; then, anchor by anchor, a `deadwoodShare` chance of a dead twig (above
 * deadwoodMinAltitude, one per branch) or else a `springShare` chance of a spring bud (above
 * springMinAltitude). Crossbar anchors, the decks of the open gaps, are never special.
 */
export function placeSpecials(tree: TreeData, cfg: SpecialAnchorsConfig, storm: StormBand, seed: number): SpecialSpot[] {
  const rng = new SeededRandom(seed ^ SPECIAL_SEED_SALT);
  const crossbars = new Set(tree.branches.filter((b) => b.kind === 'crossbar').map((b) => b.id));
  const altitudeOf = (a: { y: number }) => tree.groundY - a.y;
  const eligible = tree.anchors.filter((a) => !crossbars.has(a.branchId));
  const taken = new Set<number>();
  const spots: SpecialSpot[] = [];
  const mark = (a: (typeof eligible)[number], kind: SpecialKind) => {
    taken.add(a.id);
    spots.push({ anchorId: a.id, branchId: a.branchId, kind, x: a.x, y: a.y });
  };

  const rodCount = Math.max(Math.round(cfg.rodCount), 0);
  const from = Math.min(storm.fromAltitude, storm.toAltitude);
  const to = Math.max(storm.fromAltitude, storm.toAltitude);
  if (rodCount > 0 && to > from) {
    const tips = eligible.filter((a) => a.kind === 'tip' && altitudeOf(a) >= from && altitudeOf(a) <= to);
    const slice = (to - from) / rodCount;
    for (let i = 0; i < rodCount; i++) {
      const lo = from + i * slice;
      const hi = lo + slice;
      const free = tips.filter((a) => !taken.has(a.id));
      if (free.length === 0) break;
      const inSlice = free.filter((a) => altitudeOf(a) >= lo && (altitudeOf(a) < hi || i === rodCount - 1));
      // A slice with no tip of its own takes the free tip nearest its middle.
      const mid = (lo + hi) / 2;
      const pool = inSlice.length > 0 ? inSlice : [free.reduce((best, a) => (Math.abs(altitudeOf(a) - mid) < Math.abs(altitudeOf(best) - mid) ? a : best))];
      mark(pool[Math.min(Math.floor(rng.next() * pool.length), pool.length - 1)]!, 'rod');
    }
  }

  const deadShare = clamp01(cfg.deadwoodShare);
  const springShare = clamp01(cfg.springShare);
  const deadBranches = new Set<number>();
  for (const a of eligible) {
    const roll = rng.next(); // one roll per anchor, so a share change never reshuffles the others
    if (taken.has(a.id)) continue;
    const altitude = altitudeOf(a);
    if (roll < deadShare) {
      if (altitude >= cfg.deadwoodMinAltitude && !deadBranches.has(a.branchId)) {
        deadBranches.add(a.branchId);
        mark(a, 'deadwood');
      }
    } else if (roll < deadShare + springShare && altitude >= cfg.springMinAltitude) {
      mark(a, 'spring');
    }
  }
  return spots.sort((p, q) => p.anchorId - q.anchorId);
}

export class SpecialAnchors {
  private states: SpecialState[] = [];
  private readonly byAnchor = new Map<number, SpecialState>();
  private anchors: readonly AnchorPoint[] = [];
  private hookableList: readonly AnchorPoint[] = [];
  /** Anchor the player hung from at the end of last step, and for how long. */
  private hooked: number | null = null;
  private hangTime = 0;
  /** The hookable list changed and the player has not been given it yet. */
  private dirty = false;

  constructor(
    private readonly settings: SpecialAnchorsConfig,
    private readonly events: EventBus<GameEvents> | null = null,
  ) {}

  /** A new tree: its special spots and all of its anchors; everything starts fresh. */
  setup(spots: readonly SpecialSpot[], anchors: readonly AnchorPoint[]): void {
    this.anchors = anchors;
    this.states = spots.map((spot) => ({ spot, phase: 'ready', timer: 0, charge: 0, escaped: false }));
    this.byAnchor.clear();
    for (const s of this.states) this.byAnchor.set(s.spot.anchorId, s);
    this.reset();
  }

  /**
   * Endless chunks loaded or recycled: the special spots and anchors now in play. An anchor that
   * stays keeps its live state (a cracking twig, a charged rod); new ones start fresh; the vine
   * in hand is kept (its chunk is never the one recycled). The player gets the list next update.
   */
  sync(spots: readonly SpecialSpot[], anchors: readonly AnchorPoint[]): void {
    const before = new Map(this.byAnchor);
    this.anchors = anchors;
    this.states = spots.map((spot) => {
      const prev = before.get(spot.anchorId);
      return prev && prev.spot.kind === spot.kind
        ? { spot, phase: prev.phase, timer: prev.timer, charge: prev.charge, escaped: prev.escaped }
        : { spot, phase: 'ready', timer: 0, charge: 0, escaped: false };
    });
    this.byAnchor.clear();
    for (const s of this.states) this.byAnchor.set(s.spot.anchorId, s);
    this.rebuildHookable();
  }

  /** Every special anchor and its live state (for the renderer and the DevPanel). */
  get spots(): readonly SpecialState[] {
    return this.states;
  }

  /** The tree's anchors minus broken twigs. */
  get hookable(): readonly AnchorPoint[] {
    return this.hookableList;
  }

  stateOf(anchorId: number): SpecialState | undefined {
    return this.byAnchor.get(anchorId);
  }

  kindOf(anchorId: number): SpecialKind | null {
    return this.byAnchor.get(anchorId)?.spot.kind ?? null;
  }

  /** One fixed step, after the player moved and lightning was applied. */
  update(dt: number, player: SpecialPlayer, storm: number): void {
    const now = player.anchor?.id ?? null;
    if (now !== this.hooked) {
      if (this.hooked !== null) this.onRelease(this.hooked, player);
      this.hooked = now;
      this.hangTime = 0;
      if (now !== null) this.onHook(now, player);
    } else if (now !== null) {
      this.hangTime += dt;
    }
    for (const s of this.states) this.tick(s, dt, player, storm);
    if (this.dirty) {
      this.dirty = false;
      player.setAnchors(this.hookableList);
    }
  }

  /** The rod that draws a strike aimed at x while the player is at height playerY, or null. */
  attractStrike(x: number, playerY: number): SpecialState | null {
    const radius = Math.max(this.settings.rodAttractRadius, 0);
    const height = Math.max(this.settings.rodAttractHeight, 0);
    let best: SpecialState | null = null;
    for (const s of this.states) {
      if (s.spot.kind !== 'rod') continue;
      const dx = Math.abs(s.spot.x - x);
      if (dx > radius || Math.abs(s.spot.y - playerY) > height) continue;
      if (!best || dx < Math.abs(best.spot.x - x)) best = s;
    }
    return best;
  }

  /** Lightning struck a rod: fully charged. */
  strikeRod(anchorId: number): void {
    const s = this.byAnchor.get(anchorId);
    if (!s || s.spot.kind !== 'rod') return;
    const { x, y } = s.spot;
    this.events?.emit('rod:strike', { id: anchorId, x, y });
    if (s.charge < 1) {
      s.charge = 1;
      this.events?.emit('rod:charged', { id: anchorId, x, y });
    }
  }

  /** DevPanel: every rod fully charged (silently). */
  chargeRods(): void {
    for (const s of this.states) if (s.spot.kind === 'rod') s.charge = 1;
  }

  /** Forget the vine without any let-go effect (knocked off, respawned, teleported). */
  forgetHook(): void {
    this.hooked = null;
    this.hangTime = 0;
  }

  /**
   * Take `anchorId` as already hooked, without any hook effect: the spots were re-marked while
   * the player hung from it (DevPanel), so the next step must not see a new hook.
   */
  adoptHook(anchorId: number | null): void {
    this.hooked = anchorId;
    this.hangTime = 0;
  }

  /** Fresh climb: twigs whole, springs coiled, rods empty, no vine remembered. */
  reset(): void {
    for (const s of this.states) {
      s.phase = 'ready';
      s.timer = 0;
      s.charge = 0;
      s.escaped = false;
    }
    this.forgetHook();
    this.rebuildHookable();
  }

  private onHook(anchorId: number, player: SpecialPlayer): void {
    const s = this.byAnchor.get(anchorId);
    if (!s) return;
    const { kind, x, y } = s.spot;
    this.events?.emit('special:hook', { id: anchorId, kind, x, y });
    if (kind === 'deadwood' && s.phase === 'ready') {
      s.phase = 'cracking';
      s.timer = Math.max(this.settings.deadwoodBreakTime, 0);
      s.escaped = false;
    } else if (kind === 'rod' && s.charge >= 1 - EPSILON) {
      s.charge = 0;
      const energy = player.energy.charge(Math.max(this.settings.rodDischargeEnergy, 0));
      player.refreshAirDashes();
      this.events?.emit('rod:discharge', { id: anchorId, x, y, energy });
    }
  }

  private onRelease(anchorId: number, player: SpecialPlayer): void {
    const s = this.byAnchor.get(anchorId);
    if (!s || player.stunned) return;
    const { kind, x, y } = s.spot;
    if (kind === 'spring') {
      if (s.phase !== 'ready' || player.state === 'grounded' || this.hangTime < this.settings.springMinHang - EPSILON) return;
      const speed = this.fling(player.body.vel);
      s.phase = 'recharging';
      s.timer = Math.max(this.settings.springRecharge, 0);
      this.events?.emit('spring:launch', { id: anchorId, x, y, speed });
    } else if (kind === 'deadwood') {
      if (s.phase !== 'cracking' || s.escaped || player.state === 'grounded' || this.hangTime < this.settings.deadwoodMinHang - EPSILON) return;
      s.escaped = true;
      this.events?.emit('deadwood:escape', { id: anchorId, x, y });
    }
  }

  /** The spring's boost on `vel`; returns the speed after it. */
  private fling(vel: Vec2): number {
    const cfg = this.settings;
    const speed = Math.hypot(vel.x, vel.y);
    if (speed > MIN_FLING_SPEED) {
      const boost = Math.max(cfg.springBoost, 0);
      vel.x += (vel.x / speed) * boost;
      vel.y += Math.min((vel.y / speed) * boost, 0); // along the swing, but never downward
    }
    vel.y -= Math.max(cfg.springLift, 0);
    const cap = Math.max(cfg.springMaxSpeed, speed, 0);
    const after = Math.hypot(vel.x, vel.y);
    if (after > cap && after > 0) {
      vel.x *= cap / after;
      vel.y *= cap / after;
    }
    return Math.hypot(vel.x, vel.y);
  }

  private tick(s: SpecialState, dt: number, player: SpecialPlayer, storm: number): void {
    const cfg = this.settings;
    const { anchorId, kind, x, y } = s.spot;
    if (kind === 'rod') {
      if (s.charge >= 1) return;
      s.charge = Math.min(s.charge + Math.max(cfg.rodChargeRate, 0) * Math.max(storm, 0) * dt, 1);
      if (s.charge >= 1) this.events?.emit('rod:charged', { id: anchorId, x, y });
      return;
    }
    if (s.phase === 'ready') return;
    s.timer -= dt;
    if (s.timer > EPSILON) return;
    s.timer = 0;
    if (s.phase === 'recharging') {
      s.phase = 'ready';
    } else if (s.phase === 'cracking') {
      const holding = this.hooked === anchorId && player.anchor?.id === anchorId;
      // Reported before the cut, so a chain is dropped before a swamp landing could bank it.
      this.events?.emit('deadwood:snap', { id: anchorId, x, y, holding });
      if (holding) {
        player.dropVine();
        this.forgetHook();
      }
      s.phase = 'broken';
      s.timer = Math.max(cfg.deadwoodRegrowTime, 0);
      this.rebuildHookable();
    } else if (s.phase === 'broken') {
      s.phase = 'ready';
      s.escaped = false;
      this.rebuildHookable();
    }
  }

  private rebuildHookable(): void {
    this.hookableList = this.anchors.filter((a) => this.byAnchor.get(a.id)?.phase !== 'broken');
    this.dirty = true;
  }
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
}
