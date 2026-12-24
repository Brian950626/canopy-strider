/**
 * Health (survival.config.json `health`): hits take from it, with `invulnerable` s of peace after
 * each; standing somewhere unhurt for `restDelay` s slowly heals. Pure state.
 */
import type { SurvivalConfig } from '../config';

export class Health {
  private amount: number;
  private peace = 0;
  private sinceHit = Infinity;

  constructor(private readonly settings: SurvivalConfig['health']) {
    this.amount = this.max;
  }

  get max(): number {
    return Math.max(this.settings.max, 1);
  }

  get value(): number {
    return Math.min(this.amount, this.max);
  }

  get dead(): boolean {
    return this.amount <= 0;
  }

  /** Just hit: nothing hurts yet. */
  get protected(): boolean {
    return this.peace > 0;
  }

  /** Start the peace after a hit, also one a shield took. */
  protect(): void {
    this.peace = Math.max(this.settings.invulnerable, 0);
    this.sinceHit = 0;
  }

  /** Lose `amount`; returns how much was really lost (0 while protected or dead). */
  hurt(amount: number): number {
    if (this.protected || this.dead || !(amount > 0)) return 0;
    const lost = Math.min(amount, this.value);
    this.amount = this.value - lost;
    this.protect();
    return lost;
  }

  heal(amount: number): number {
    if (this.dead) return 0;
    const before = this.value;
    this.amount = Math.min(before + Math.max(amount, 0), this.max);
    return this.amount - before;
  }

  tick(dt: number, resting: boolean): void {
    this.peace = Math.max(this.peace - dt, 0);
    this.sinceHit += dt;
    if (resting && this.sinceHit >= this.settings.restDelay) this.heal(this.settings.restHeal * dt);
  }

  reset(): void {
    this.amount = this.max;
    this.peace = 0;
    this.sinceHit = Infinity;
  }
}
