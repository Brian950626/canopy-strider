/**
 * Stamina: what holding on costs (survival.config.json `stamina`).
 *
 * - Hanging from a vine, reeling in and gliding drain it every second, a dash takes `dashCost`.
 *   `drain` scales that: thin air high up, air streams, a leech (SurvivalSystem sets it).
 * - Footing gives it back quickly, a tree hollow faster still; falling free slowly, and only
 *   `airDelay` s after the last effort.
 * - At zero the hands slip. They hold again once `holdFrom` is back, so a vine cannot be
 *   caught again and again on the last drop.
 *
 * Pure logic, advanced once per fixed step by PlayerEntity.
 */
import type { StaminaConfig } from '../../config';

/** What the climber is doing this step. */
export type StaminaUse = 'rest' | 'ground' | 'air' | 'swing' | 'reel' | 'glide';

export class Stamina {
  private amount: number;
  private spent = false;
  /** Seconds since the last effort. */
  private idle = Infinity;

  constructor(private readonly settings: StaminaConfig) {
    this.amount = this.max;
  }

  get max(): number {
    return Math.max(this.settings.max, 1);
  }

  get value(): number {
    return Math.min(this.amount, this.max); // max may have been lowered at run time
  }

  /** Ran out and not yet recovered: no vine, no glider, no dash. */
  get exhausted(): boolean {
    return this.spent;
  }

  /** Take `amount` at once (a dash); never below zero. */
  spend(amount: number): void {
    this.amount = Math.max(this.value - Math.max(amount, 0), 0);
    this.idle = 0;
    if (this.amount <= 0) this.spent = true;
  }

  /** Give `amount` back; returns how much really fitted. */
  refill(amount: number): number {
    const before = this.value;
    this.amount = Math.min(before + Math.max(amount, 0), this.max);
    if (this.amount >= Math.min(this.settings.holdFrom, this.max)) this.spent = false;
    return this.amount - before;
  }

  /** One fixed step; true on the step it runs out while holding on. */
  tick(dt: number, use: StaminaUse, drain = 1): boolean {
    const s = this.settings;
    if (use === 'rest' || use === 'ground') {
      this.idle = Infinity;
      this.refill((use === 'rest' ? s.restRegen : s.groundRegen) * dt);
      return false;
    }
    if (use === 'air') {
      this.idle += dt;
      if (this.idle >= s.airDelay) this.refill(s.airRegen * dt);
      return false;
    }
    const rate = use === 'reel' ? s.reelDrain : use === 'swing' ? s.swingDrain : s.glideDrain;
    const cost = Math.max(rate, 0) * Math.max(drain, 0) * dt;
    if (cost <= 0) return false; // carried by an air stream
    this.spend(cost);
    return this.amount <= 0;
  }

  reset(): void {
    this.amount = this.max;
    this.spent = false;
    this.idle = Infinity;
  }
}
