/**
 * Staying alive on the way up: health and potions, the miasma, hazards, air streams and buffs, put
 * together with the climber (survival, hazards and buffs.config.json).
 *
 * Each fixed step main.ts calls `prepare` before the player moves (what the world does to them:
 * PlayerMods) and `step` after it (what they touched). Every moment is published on the bus;
 * the end of a run stays main.ts's decision (`health.dead`, `plane`). Pure, no Pixi.
 */
import type { ArchetypeId, BuffId, BuffsConfig, HazardKind, HazardsConfig, SurvivalConfig } from '../config';
import type { EventBus } from '../core/EventBus';
import type { GameEvents } from '../core/GameEvents';
import { clamp } from '../core/MathUtils';
import type { PlayerEntity } from '../entities/player/PlayerEntity';
import { placeStreams, streamAt, type AirStream, type StreamHit } from './AirStreams';
import { BuffField, buffIds, placeBuffs, type BuffSpot } from './Buffs';
import { difficultyAt, type ClimbMode } from './Difficulty';
import { HazardField, placeHazards, type HazardEvent, type HazardSpot } from './Hazards';
import { Health } from './Health';
import { KillPlane } from './KillPlane';
import { PotionField, placePotions, type PotionSpot } from './Potions';
import { SeedField } from './SeedField';
import type { TreeData } from './TreeGenerator';

export interface SurvivalSettings {
  survival: SurvivalConfig;
  hazards: HazardsConfig;
  buffs: BuffsConfig;
}

/** One stretch of the tree to fill: an endless chunk, or the whole classic tree. */
export interface Stretch {
  index: number;
  tree: TreeData;
  species: ArchetypeId;
  from: number;
  to: number;
  seed: number;
}

export interface SurvivalWorld {
  mode: ClimbMode;
  tree: TreeData;
  /** The updraft where the climber is, px/s. */
  thermalLift: number;
  /** The size of the climber's body. */
  body: { width: number; height: number };
  /** The climb clock is running. */
  running: boolean;
}

interface Planted {
  streams: AirStream[];
  buffs: BuffSpot[];
  potions: PotionSpot[];
  hazards: HazardSpot[];
}

/** Id range of one stretch; as in EndlessWorld. */
const ID_STRIDE = 100000;
/** A rock this far away is not heard any more (px). */
const EARSHOT = 1200;

export class SurvivalSystem {
  readonly health: Health;
  readonly plane: KillPlane;
  readonly hazards: HazardField;
  readonly buffs: BuffField;
  readonly potions: PotionField;
  streams: readonly AirStream[] = [];
  /** The air stream around the climber, if any. */
  stream: StreamHit | null = null;
  /** In a tree hollow. */
  resting = false;
  /** A potion is in reach, but the climber is in full health and leaves it standing. */
  spare = false;
  private readonly planted = new Map<number, Planted>();
  private facing = 0;

  constructor(
    private readonly settings: SurvivalSettings,
    private readonly events: EventBus<GameEvents>,
  ) {
    this.health = new Health(settings.survival.health);
    this.plane = new KillPlane(settings.survival.killPlane);
    this.hazards = new HazardField(settings.hazards);
    this.buffs = new BuffField(settings.buffs);
    this.potions = new PotionField(settings.survival.potions);
  }

  /** The stretches of the tree in play; new ones are filled, gone ones forgotten. `fresh` fills all of them again. */
  sync(stretches: readonly Stretch[], mode: ClimbMode, classic: (altitude: number) => number, fresh = false): void {
    const { survival, hazards, buffs } = this.settings;
    const keep = new Set(stretches.map((s) => s.index));
    for (const index of this.planted.keys()) if (fresh || !keep.has(index)) this.planted.delete(index);
    for (const { index, tree, species, from, to, seed } of stretches) {
      if (this.planted.has(index)) continue;
      // Nothing to drink on the last stretch to a summit; an endless chunk has none.
      const drinks = mode === 'classic' ? to - Math.max(survival.potions.summitClearance, 0) : to;
      const own = <T extends { id: number }>(list: T[]) => list.map((x) => ({ ...x, id: x.id + index * ID_STRIDE }));
      const finds = placeBuffs(tree, buffs, from, to, seed, classic);
      this.planted.set(index, {
        streams: own(placeStreams(tree, survival.streams, from, to, seed)),
        buffs: own(finds),
        potions: own(placePotions(tree, survival.potions, from, drinks, seed, finds)),
        hazards: own(placeHazards(tree, hazards, species, from, to, seed, (a) => difficultyAt(a, mode, survival.difficulty).hazards)),
      });
    }
    if (fresh) {
      this.buffs.replant();
      this.potions.reset();
    }
    const all = [...this.planted.values()];
    this.streams = all.flatMap((p) => p.streams);
    this.buffs.spots = all.flatMap((p) => p.buffs);
    this.potions.spots = all.flatMap((p) => p.potions);
    this.hazards.setSpots(all.flatMap((p) => p.hazards));
  }

  /** A new run: whole, with everything back in its place. */
  reset(): void {
    this.health.reset();
    this.plane.reset();
    this.hazards.reset();
    this.buffs.reset();
    this.potions.reset();
    this.forget();
  }

  /** After a respawn or teleport: nothing holds on to the climber. */
  forget(): void {
    this.hazards.forget();
    this.stream = null;
    this.resting = false;
    this.spare = false;
    this.facing = 0;
  }

  /** Before the player's step: write what the world does to them into player.mods. */
  prepare(player: PlayerEntity, world: SurvivalWorld): void {
    const { survival, hazards, buffs } = this.settings;
    const { pos } = player.body;
    const altitude = world.tree.groundY - pos.y;
    const s = survival.streams;
    const before = this.stream;
    this.stream = streamAt(this.streams, pos.x, pos.y);
    if (this.stream && !before) this.events.emit('stream:enter', { x: pos.x, y: pos.y });
    this.resting = world.tree.decor.hollows.some((h) => h.rx > 0 && h.ry > 0 && ((pos.x - h.x) / h.rx) ** 2 + ((pos.y - h.y) / h.ry) ** 2 <= 1);

    const high = survival.highAltitude;
    const thin = clamp((altitude - high.from) / Math.max(high.to - high.from, 1), 0, 1) * Math.max(high.extraDrain, 0);
    const carried = this.stream ? s.drain : world.thermalLift >= s.updraftFrom ? s.updraftDrain : 1;
    const leeches = this.hazards.clinging;
    const m = player.mods;
    // A leech drinks as if the climber held on that much harder.
    const thirst = 1 + (leeches * Math.max(hazards.leech.drain, 0)) / Math.max(survival.stamina.swingDrain, 1);
    m.drain = this.buffs.has('dewFlask') ? 0 : difficultyAt(altitude, world.mode, survival.difficulty).drain * (1 + thin) * Math.max(carried, 0) * thirst;
    m.resting = this.resting;
    m.speed = clamp(hazards.leech.slow, 0.1, 1) ** leeches;
    m.glideX = this.stream ? this.stream.dirX * s.push : 0;
    m.glideY = (this.stream ? this.stream.dirY * s.push - s.glideLift : 0) - (this.buffs.has('featherLift') ? buffs.kinds.featherLift.lift : 0);
    m.dashRecovery = this.stream ? Math.max(s.dashRecovery, 1) : 1;
    m.grappleRange = this.buffs.has('longHook') ? buffs.kinds.longHook.range : 1;
    m.aimAssist = this.buffs.has('longHook') ? buffs.kinds.longHook.assist : 1;
  }

  /** After the player's step: pick up, drink, get hurt, and let the miasma rise. */
  step(dt: number, player: PlayerEntity, world: SurvivalWorld): void {
    const { body, state } = player;
    const altitude = world.tree.groundY - body.pos.y;
    for (const id of this.buffs.tick(dt)) this.events.emit('buff:end', { id });
    const box = SeedField.sweep(body.prevPos, body.pos, world.body.width, world.body.height);
    for (const spot of this.buffs.collect(box)) this.gain(spot.kind, player, spot.x, spot.y);
    this.spare = false;
    for (const { id, x, y } of this.potions.within(box)) {
      if (this.drink(x, y)) this.potions.take(id);
      else if (this.health.value >= this.health.max) this.spare = true;
    }

    if (this.facing !== 0 && body.facing !== this.facing) this.report(this.hazards.turn(), player, world);
    this.facing = body.facing;
    this.report(this.hazards.step(dt, { box, x: body.pos.x, y: body.pos.y, dashing: state === 'dashing', safe: this.health.protected }), player, world);

    this.health.tick(dt);
    if (world.running) this.plane.update(dt, altitude, world.mode, (over) => layerAbove(world.tree, over));
  }

  /** A buff starts working. */
  gain(id: BuffId, player: PlayerEntity, x: number, y: number): void {
    this.buffs.start(id);
    if (id === 'dewFlask') {
      const flask = this.settings.buffs.kinds.dewFlask;
      player.stamina?.refill(Infinity);
      player.energy.charge(flask.energy);
    }
    this.events.emit('buff:gain', { id, index: buffIds(this.settings.buffs).indexOf(id), x, y });
  }

  /** Drink a potion that stood at (x, y); false when it would do nothing: in full health, or too late. */
  drink(x: number, y: number): boolean {
    const amount = this.health.heal(this.settings.survival.potions.heal);
    if (amount <= 0) return false;
    this.events.emit('potion:drink', { x, y, amount, share: amount / this.health.max });
    return true;
  }

  /**
   * What keeps a strike off the climber altogether, knock and all: the moment of peace after a hit,
   * the lightning charm (it turns the strike into wind energy) or the amber shield. False: it hits.
   */
  wardStrike(player: PlayerEntity): boolean {
    if (this.health.protected || this.health.dead) return true;
    if (!this.buffs.end('lightningCharm')) return this.breakShield(player);
    const { x, y } = player.body.pos;
    this.events.emit('charm:absorb', { x, y, energy: player.energy.charge(this.settings.buffs.kinds.lightningCharm.energy) });
    return true;
  }

  /** A hit for `damage`, times the difficulty here; true when it got through (no shield, not just hit). */
  hurt(damage: number, source: HazardKind | 'lightning', dir: -1 | 1, player: PlayerEntity, world: Pick<SurvivalWorld, 'mode' | 'tree'>): boolean {
    if (this.health.protected || this.health.dead) return false;
    if (this.breakShield(player)) return false;
    const { x, y } = player.body.pos;
    const amount = this.health.hurt(damage * difficultyAt(world.tree.groundY - y, world.mode, this.settings.survival.difficulty).damage);
    if (amount <= 0) return false;
    this.events.emit('player:hurt', { x, y, dir, amount, share: amount / this.health.max, source });
    return true;
  }

  /** The amber shield takes a hit, if there is one. */
  private breakShield(player: PlayerEntity): boolean {
    if (!this.buffs.end('amberShield')) return false;
    this.health.protect();
    this.events.emit('shield:break', { x: player.body.pos.x, y: player.body.pos.y });
    return true;
  }

  private report(list: HazardEvent[], player: PlayerEntity, world: SurvivalWorld): void {
    for (const e of list) {
      const { x, y } = e;
      if (e.type === 'touch') {
        const c = this.settings.hazards[e.kind];
        if (this.hurt(c.damage, e.kind, e.dir, player, world)) player.knockback(e.dir * c.knockback, -c.lift, c.stun);
      } else if (e.type === 'swat') this.events.emit('hazard:swat', { kind: e.kind, x, y });
      else if (e.type === 'cling') this.events.emit('leech:cling', { x, y, count: this.hazards.clinging });
      else if (e.type === 'shake') this.events.emit('leech:shake', { x, y, count: this.hazards.clinging });
      else if (e.type === 'warn') this.events.emit('rock:warn', { x, y });
      else this.events.emit('rock:impact', { x, y, nearness: clamp(1 - Math.hypot(x - player.body.pos.x, y - player.body.pos.y) / EARSHOT, 0, 1) });
    }
  }
}

/** The lowest branch over an altitude. */
function layerAbove(tree: TreeData, altitude: number): number | null {
  let best: number | null = null;
  for (const b of tree.branches) if (b.altitude > altitude && (best === null || b.altitude < best)) best = b.altitude;
  return best;
}
