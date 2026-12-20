/**
 * Ambient particles of the biomes: fireflies (swamp), petals (amber falls), spores
 * (storm spruce) and cloud puffs (summit). Pure logic; ParallaxBackground draws them.
 *
 * Each kind keeps maxPerKind * density particles (cloud puffs: cloudMax, in the lower cloudBand) (density from BiomeManager, so they fade
 * in and out across band edges). They live in world space inside the camera's view and wrap
 * around its edges, so the screen always holds the same amount however fast the camera
 * moves. Each kind has its own motion; all of them drift with the gust tilt (WeatherSystem),
 * so spores lean into a gust before it arrives.
 */
import type { RenderConfig } from '../config';
import { clamp } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';

export type ParticleKind = 'fireflies' | 'petals' | 'spores' | 'clouds';
export const PARTICLE_KINDS: readonly ParticleKind[] = ['fireflies', 'petals', 'spores', 'clouds'];

export interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  /** Per-particle random phase for blinking, swaying and size. */
  phase: number;
}

export interface ViewRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export class AmbientParticles {
  readonly list: Particle[] = [];
  private readonly rng: SeededRandom;
  private time = 0;

  constructor(
    private readonly settings: RenderConfig['particles'],
    seed: number,
  ) {
    this.rng = new SeededRandom(seed);
  }

  /** Advance by `dt` seconds inside `view` (world rect) with biome densities and gust tilt. */
  update(dt: number, view: ViewRect, density: Record<ParticleKind, number>, tilt: number): void {
    const s = this.settings;
    this.time += dt;

    for (const kind of PARTICLE_KINDS) {
      const cap = kind === 'clouds' ? s.cloudMax : s.maxPerKind;
      const target = Math.round(Math.max(cap, 0) * clamp(density[kind] ?? 0, 0, 1));
      const area = this.area(kind, view);
      let have = 0;
      for (const p of this.list) if (p.kind === kind) have++;
      for (; have < target; have++) {
        this.list.push({ kind, x: this.rng.range(area.left, area.right), y: this.rng.range(area.top, area.bottom), phase: this.rng.range(0, Math.PI * 2) });
      }
      for (let i = this.list.length - 1; i >= 0 && have > target; i--) {
        if (this.list[i]!.kind === kind) {
          this.list.splice(i, 1);
          have--;
        }
      }
    }

    const drift = tilt * s.windInfluence;
    const cloudArea = this.area('clouds', view);
    for (const p of this.list) {
      const wave = Math.sin(this.time + p.phase);
      switch (p.kind) {
        case 'fireflies':
          p.x += Math.cos(this.time * 0.7 + p.phase) * s.fireflyWander * dt;
          p.y += wave * s.fireflyWander * dt;
          break;
        case 'petals':
          p.x += wave * s.petalFall * 0.5 * dt;
          p.y += s.petalFall * dt;
          break;
        case 'spores':
          p.y -= s.sporeRise * dt;
          break;
        case 'clouds':
          p.x += s.cloudDrift * dt;
          break;
      }
      p.x += drift * dt;
      const area = p.kind === 'clouds' ? cloudArea : view;
      p.x = area.left + mod(p.x - area.left, Math.max(area.right - area.left, 1));
      p.y = area.top + mod(p.y - area.top, Math.max(area.bottom - area.top, 1));
    }
  }

  /** Where a kind lives: the whole view, but cloud puffs only in its lower cloudBand (a cloud sea). */
  private area(kind: ParticleKind, view: ViewRect): ViewRect {
    if (kind !== 'clouds') return view;
    const band = clamp(this.settings.cloudBand, 0, 1);
    return { ...view, top: view.bottom - (view.bottom - view.top) * band };
  }

  /** Seconds since creation, for blinking and swaying when drawn. */
  get clock(): number {
    return this.time;
  }
}

function mod(value: number, size: number): number {
  return ((value % size) + size) % size;
}
