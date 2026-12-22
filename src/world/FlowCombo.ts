/**
 * Flow combo 風流連段 (abilities.config.json `combo`, read live): a chain of moves made
 * without landing.
 *
 * - Links: hooking the vine ('swing'), gliding into a thermal ('thermal'), an air dash
 *   ('dash'), and the special anchors' moves: a spring bud's fling, letting go of a dead
 *   twig in time, discharging a copper blossom.
 * - The multiplier starts at x1 and grows by `newKindStep` for a move unlike both of the last
 *   two, but only `repeatStep` otherwise, so the reward is for the three-beat rhythm
 *   "swing -> glide through a thermal -> dash", not for alternating two moves. It is capped at
 *   `maxMultiplier`. Each link also adds its kind's raw points.
 * - Farming guards: re-hooking the anchor of the last swing is no new swing; a thermal entry
 *   only counts while gliding and re-arms after `thermalRearmTime` s clear of it.
 * - The timeout holds while gliding up a thermal, so riding a long gap updraft keeps the chain.
 * - Bank (points x multiplier into the total): landing, `linkTimeout` s without a new link,
 *   or the summit (main.ts). A chain shorter than `minLinks` banks nothing.
 * - Drop (the chain is lost): a lightning stun, or a dead twig snapping under the player.
 *
 * Pure state plus an optional bus: connect() turns gameplay events into links, banks and
 * drops, and reports each one as combo:link / combo:bank / combo:drop on the same bus.
 */
import type { AbilitiesConfig } from '../config';
import type { EventBus } from '../core/EventBus';
import type { ComboDropReason, ComboLinkKind, GameEvents } from '../core/GameEvents';

export type ComboConfig = AbilitiesConfig['combo'];

export type ComboLink = GameEvents['combo:link'];
export type ComboBank = GameEvents['combo:bank'];
export type ComboDrop = GameEvents['combo:drop'];

/** Absorbs float error so a chain times out on the step that uses up linkTimeout. */
const EPSILON = 1e-9;

export class FlowCombo {
  /** Flow score banked this climb. */
  total = 0;
  /** Longest banked chain this climb, in links. */
  bestLinks = 0;
  /** That longest chain's own score (the higher one when two are as long). */
  longestScore = 0;

  private linkCount = 0;
  private mult = 1;
  private raw = 0;
  private lastKind: ComboLinkKind | null = null;
  private kindBefore: ComboLinkKind | null = null;
  /** Where the chain's last swing hooked, so re-hooking the same anchor is not a new swing. */
  private lastHook: { x: number; y: number } | null = null;
  /** Seconds since the last link. */
  private idle = 0;
  /** A thermal entry may link (re-armed by staying clear of the thermal for thermalRearmTime). */
  private thermalArmed = true;
  private thermalClear = 0;
  private bus: EventBus<GameEvents> | null = null;

  constructor(private readonly settings: ComboConfig) {}

  /** Moves in the current chain (0 when there is none). */
  get links(): number {
    return this.linkCount;
  }

  get multiplier(): number {
    return this.mult;
  }

  /** Raw points of the current chain, before the multiplier. */
  get points(): number {
    return this.raw;
  }

  /** Share of linkTimeout left before the chain banks by itself: 1 right after a link. */
  get timeLeft(): number {
    if (this.linkCount === 0) return 0;
    const timeout = Math.max(this.settings.linkTimeout, 0);
    return timeout > 0 ? Math.max(1 - this.idle / timeout, 0) : 0;
  }

  /** Extend the chain with a move. */
  link(kind: ComboLinkKind): ComboLink {
    const s = this.settings;
    if (this.linkCount > 0) {
      const fresh = kind !== this.lastKind && kind !== this.kindBefore;
      const step = fresh ? s.newKindStep : s.repeatStep;
      this.mult = Math.min(this.mult + Math.max(step, 0), Math.max(s.maxMultiplier, 1));
    }
    this.linkCount += 1;
    this.raw += Math.max(pointsOf(s, kind), 0);
    this.kindBefore = this.lastKind;
    this.lastKind = kind;
    this.idle = 0;
    const result = { kind, links: this.linkCount, multiplier: this.mult, points: this.raw };
    this.bus?.emit('combo:link', result);
    return result;
  }

  /** End the chain safely; null (and nothing added) when it is shorter than minLinks. */
  bank(): ComboBank | null {
    const links = this.linkCount;
    const multiplier = this.mult;
    const score = Math.round(this.raw * multiplier);
    this.clearChain();
    if (links === 0 || links < this.settings.minLinks) return null;
    this.total += score;
    if (links > this.bestLinks || (links === this.bestLinks && score > this.longestScore)) {
      this.bestLinks = links;
      this.longestScore = score;
    }
    const result = { links, multiplier, score, total: this.total };
    this.bus?.emit('combo:bank', result);
    return result;
  }

  /** End the chain without scoring or reporting it (respawn, teleport, new tree). */
  discard(): void {
    this.clearChain();
    this.thermalArmed = true; // a fresh start, like WindEnergy's on spawn
    this.thermalClear = 0;
  }

  /** Lose the chain; null (and silently cleared) when it was too short to bank anyway. */
  drop(reason: ComboDropReason): ComboDrop | null {
    if (this.linkCount < Math.max(this.settings.minLinks, 1)) {
      this.clearChain();
      return null;
    }
    const result = { links: this.linkCount, multiplier: this.mult, reason };
    this.clearChain();
    this.bus?.emit('combo:drop', result);
    return result;
  }

  /** Hooked an anchor at (x, y): a swing link, unless it is the anchor the last swing hooked. */
  hook(x: number, y: number): ComboLink | null {
    if (this.linkCount > 0 && this.lastHook && this.lastHook.x === x && this.lastHook.y === y) return null;
    const result = this.link('swing');
    this.lastHook = { x, y };
    return result;
  }

  /** Advance the timeout; returns the bank when the chain timed out this step. */
  tick(dt: number): ComboBank | null {
    if (this.linkCount === 0) return null;
    this.idle += Math.max(dt, 0);
    if (this.idle < Math.max(this.settings.linkTimeout, 0) - EPSILON) return null;
    return this.bank();
  }

  /**
   * Thermal lift at the player over a step of `dt`; links on a fresh entry while gliding.
   * Staying clear of the thermal (lift at most thermalRearmLift) for thermalRearmTime re-arms
   * it, wherever the player is, so pulsing or weaving along an edge does not farm links.
   * True when this step linked.
   */
  thermal(lift: number, gliding: boolean, dt: number): boolean {
    const s = this.settings;
    // Clear of the thermal means under both lifts, so a rearm lift set above the link lift in
    // the DevPanel can never re-arm (and re-link) from inside the thermal.
    if (lift <= this.rearmLift() && lift < s.thermalLinkLift) {
      this.thermalClear += Math.max(dt, 0);
      if (this.thermalClear >= s.thermalRearmTime - EPSILON) this.thermalArmed = true;
    } else {
      this.thermalClear = 0;
    }
    // Calm air is never a thermal, whatever the threshold.
    if (lift <= 0 || lift < s.thermalLinkLift || !gliding || !this.thermalArmed) return false;
    this.thermalArmed = false;
    this.link('thermal');
    return true;
  }

  /** One fixed step: a thermal entry, then the timeout, which holds while gliding up a thermal. */
  step(dt: number, thermalLift: number, gliding: boolean): void {
    this.thermal(thermalLift, gliding, dt);
    const riding = gliding && thermalLift > Math.max(this.rearmLift(), 0);
    if (!riding) this.tick(dt);
  }

  /** A new climb: no chain, no total, no records. */
  reset(): void {
    this.clearChain();
    this.total = 0;
    this.bestLinks = 0;
    this.longestScore = 0;
    this.thermalArmed = true;
    this.thermalClear = 0;
  }

  /** Link, bank and drop from gameplay events, reporting on the same bus; returns a disconnect. */
  connect(bus: EventBus<GameEvents>): () => void {
    this.bus = bus;
    const offs = [
      bus.on('grapple:hit', (e) => this.hook(e.x, e.y)),
      bus.on('dash:start', () => this.link('dash')),
      bus.on('spring:launch', () => this.link('spring')),
      bus.on('deadwood:escape', () => this.link('deadwood')),
      bus.on('rod:discharge', () => this.link('rod')),
      bus.on('player:state', (e) => {
        if (e.to === 'grounded') this.bank();
      }),
      bus.on('lightning:hit', () => this.drop('stun')),
      bus.on('deadwood:snap', (e) => {
        if (e.holding) this.drop('snap');
      }),
    ];
    return () => {
      for (const off of offs) off();
      if (this.bus === bus) this.bus = null;
    };
  }

  /** Lift at or under which the player is clear of a thermal: never above the link lift. */
  private rearmLift(): number {
    return Math.min(this.settings.thermalRearmLift, this.settings.thermalLinkLift);
  }

  private clearChain(): void {
    this.linkCount = 0;
    this.mult = 1;
    this.raw = 0;
    this.lastKind = null;
    this.kindBefore = null;
    this.lastHook = null;
    this.idle = 0;
  }
}

function pointsOf(s: ComboConfig, kind: ComboLinkKind): number {
  switch (kind) {
    case 'swing':
      return s.swingPoints;
    case 'thermal':
      return s.thermalPoints;
    case 'dash':
      return s.dashPoints;
    case 'spring':
      return s.springPoints;
    case 'deadwood':
      return s.deadwoodPoints;
    case 'rod':
      return s.rodPoints;
  }
}
