/**
 * One climb from the swamp to the summit: the clock, wind seeds gathered, abilities they
 * unlock (abilities.config.json `unlocks`, read live) and whether the summit was reached.
 * Pure state; main.ts feeds it and turns its answers into GameEvents.
 */
import type { AbilitiesConfig } from '../config';

export type AbilityId = keyof AbilitiesConfig['unlocks'];

export class RunProgress {
  time = 0;
  seeds = 0;
  bestAltitude = 0;
  started = false;
  finished = false;
  /** DevPanel tools (teleport, free seeds) helped: the time is not a record. */
  assisted = false;

  constructor(
    private readonly unlocks: AbilitiesConfig['unlocks'],
    public total: number,
  ) {}

  /** Start the clock (first player input), so idling at the start costs nothing. */
  begin(): void {
    this.started = true;
  }

  /** Advance the clock; true on the one step the climb reaches `summit`. */
  update(dt: number, altitude: number, summit: number): boolean {
    if (this.finished) return false;
    if (this.started) this.time += dt;
    this.bestAltitude = Math.max(this.bestAltitude, altitude);
    if (altitude < summit) return false;
    this.finished = true;
    return true;
  }

  /** End the run without a summit (endless: fell into the clouds); true the first time only. */
  end(): boolean {
    if (this.finished) return false;
    this.finished = true;
    return true;
  }

  markAssisted(): void {
    this.assisted = true;
  }

  /** Count `n` new seeds; returns the abilities whose threshold this crossed, in order. None once the run is over. */
  addSeeds(n: number): AbilityId[] {
    if (this.finished) return [];
    const before = this.seeds;
    this.seeds += Math.max(0, n);
    return this.abilities().filter((id) => before < this.threshold(id) && this.seeds >= this.threshold(id));
  }

  /** Whether an ability is unlocked now (follows threshold changes live). */
  has(id: AbilityId): boolean {
    return this.seeds >= this.threshold(id);
  }

  /** Unlocked abilities, lowest threshold first. */
  unlocked(): AbilityId[] {
    return this.abilities().filter((id) => this.has(id));
  }

  reset(total = this.total): void {
    this.total = total;
    this.time = 0;
    this.seeds = 0;
    this.bestAltitude = 0;
    this.started = false;
    this.finished = false;
    this.assisted = false;
  }

  private abilities(): AbilityId[] {
    return (Object.keys(this.unlocks) as AbilityId[]).sort((a, b) => this.threshold(a) - this.threshold(b));
  }

  private threshold(id: AbilityId): number {
    return this.unlocks[id].seeds;
  }
}
