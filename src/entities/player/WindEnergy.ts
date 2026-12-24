/**
 * Wind energy: the resource the air dash spends.
 *
 * - Each dash costs `dashCost` and starts a cooldown.
 * - Landing refills (PlayerEntity calls refill(landRefill)); standing on a surface also
 *   regenerates `groundRegenRate` per second.
 * - Riding into a thermal (lift at least `thermalThreshold`) pays `thermalEntryRefill` once.
 *   The bonus re-arms only after `thermalRearmTime` seconds with the lift below
 *   `thermalRearmLift`: a column whose pulse wobbles around the threshold, or a hop along its
 *   edge, cannot farm it (hysteresis). Inside a thermal it regenerates `thermalRegenRate`.
 *
 * Pure logic, advanced once per fixed step by PlayerEntity.
 */
import type { EnergyConfig } from '../../config';

export interface EnergyTickContext {
  grounded: boolean;
  /** Thermal updraft at the player, px/s (WindSampler.thermalLift). */
  thermalLift: number;
}

/** Absorbs float error in energy and cooldown comparisons. */
const EPSILON = 1e-9;

export class WindEnergy {
  private amount: number;
  private cooldownLeft = 0;
  private armed = true;
  private outside = 0;
  /** Seconds left with every recharge off (after a lightning hit). */
  private pauseLeft = 0;

  constructor(private readonly settings: EnergyConfig) {
    this.amount = Math.max(settings.max, 0);
  }

  get value(): number {
    return this.amount;
  }

  get max(): number {
    return Math.max(this.settings.max, 0);
  }

  /** Seconds until the next dash is allowed. */
  get cooldown(): number {
    return this.cooldownLeft;
  }

  canDash(): boolean {
    return this.cooldownLeft <= EPSILON && this.canAfford();
  }

  canAfford(): boolean {
    return this.amount >= this.settings.dashCost - EPSILON;
  }

  /** Pay for a dash and start `cooldown`; false (and nothing spent) if it is not affordable. */
  spendDash(cooldown: number): boolean {
    if (!this.canAfford()) return false;
    this.amount = Math.max(this.amount - Math.max(this.settings.dashCost, 0), 0);
    this.cooldownLeft = Math.max(cooldown, 0);
    return true;
  }

  /** Add energy up to max; returns how much was really added (never negative; 0 while paused). */
  refill(amount: number): number {
    if (this.pauseLeft > 0) return 0;
    const before = Math.min(this.amount, this.max); // max may have been lowered at run time
    this.amount = Math.min(before + Math.max(amount, 0), this.max);
    return this.amount - before;
  }

  /**
   * Add energy up to max even during a recharge pause (a copper blossom's discharge is its own
   * source, not a recharge); the pause keeps running. Returns how much was really added.
   */
  charge(amount: number): number {
    const before = Math.min(this.amount, this.max);
    this.amount = Math.min(before + (Number.isFinite(amount) ? Math.max(amount, 0) : 0), this.max);
    return this.amount - before;
  }

  /** Take energy away (a lightning hit), never below 0; returns how much was really taken. */
  drain(amount: number): number {
    const before = Math.min(this.amount, this.max); // max may have been lowered at run time
    this.amount = Math.max(before - Math.max(amount, 0), 0);
    return before - this.amount;
  }

  /** Take `seconds` off the dash cooldown (an air stream). */
  hasten(seconds: number): void {
    this.cooldownLeft = Math.max(this.cooldownLeft - Math.max(seconds, 0), 0);
  }

  /**
   * No recharge at all (landing refill, ground and thermal regeneration, thermal bonus) for
   * `seconds`, so lost energy is not won straight back by landing. The cooldown still runs.
   */
  pauseRecharge(seconds: number): void {
    this.pauseLeft = Math.max(this.pauseLeft, seconds, 0);
  }

  /** Advance one step; returns the thermal entry bonus paid this step (0 if none). */
  tick(dt: number, ctx: EnergyTickContext): number {
    const s = this.settings;
    this.amount = Math.min(this.amount, this.max);
    this.cooldownLeft -= dt;
    if (this.cooldownLeft <= EPSILON) this.cooldownLeft = 0; // over, including float residue
    if (this.pauseLeft > 0) {
      // The step that uses up the pause still recharges nothing; thermal tracking waits too.
      this.pauseLeft = this.pauseLeft - dt <= EPSILON ? 0 : this.pauseLeft - dt;
      return 0;
    }
    if (ctx.grounded) this.refill(s.groundRegenRate * dt);

    // Calm air is never a thermal, whatever the threshold.
    if (ctx.thermalLift <= 0 || ctx.thermalLift < s.thermalThreshold) {
      // Only clearly-out-of-the-thermal time counts toward re-arming the entry bonus.
      if (ctx.thermalLift <= s.thermalRearmLift) {
        this.outside += dt;
        if (this.outside >= s.thermalRearmTime - EPSILON) this.armed = true;
      } else {
        this.outside = 0;
      }
      return 0;
    }
    this.outside = 0;
    let bonus = 0;
    if (this.armed) {
      this.armed = false;
      bonus = this.refill(s.thermalEntryRefill);
    }
    this.refill(s.thermalRegenRate * dt);
    return bonus;
  }

  /** Full, ready and armed (respawn). */
  reset(): void {
    this.amount = this.max;
    this.cooldownLeft = 0;
    this.armed = true;
    this.outside = 0;
    this.pauseLeft = 0;
  }
}
