/**
 * World-space drawing of the climb's goals (render.config.json `seedView`, `summitBeacon`):
 * - each remaining wind seed: a glowing core that bobs, ringed by two counter-turning wind
 *   swirls; a burst of sparks when collected;
 * - the summit: a pulsing ring over the highest branch under a soft pillar of sunlight.
 * Driven by simulation time, so hitstop and pause freeze it with the rest of the world.
 */
import { Container, Graphics } from 'pixi.js';
import type { RenderConfig } from '../config';
import { parseHex } from '../core/Color';
import { clamp } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import type { SeedSpot } from '../world/SeedField';
import { softBeam, softFill } from './SoftShapes';

export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  color: number;
}

/** Fixed seed for spark directions: bursts look lively, tests stay repeatable. */
const SPARK_SEED = 0x5a7c;
/** Share of the summit's beam that fades out again at its foot, so that it does not end in a line. */
const BEAM_FOOT = 0.08;
/** The two swirls around a seed turn opposite ways. */
const SWIRL_DIRECTIONS = [1, -1] as const;

export class CollectibleRenderer {
  readonly view = new Container({ label: 'collectibles' });
  readonly sparks: Spark[] = [];
  private readonly beacon = new Graphics({ label: 'summit-beacon' });
  private readonly seeds = new Graphics({ label: 'wind-seeds' });
  private readonly burstLayer = new Graphics({ label: 'seed-bursts' });
  private readonly rng = new SeededRandom(SPARK_SEED);

  constructor(
    private readonly style: RenderConfig['seedView'],
    private readonly beaconStyle: RenderConfig['summitBeacon'],
  ) {
    this.beacon.blendMode = 'add';
    this.burstLayer.blendMode = 'add';
    this.view.addChild(this.beacon, this.seeds, this.burstLayer);
  }

  /** Sparks flying out from something picked up, in the seeds' colour or its own. */
  burst(x: number, y: number, color: string = this.style.color): void {
    const s = this.style;
    const n = Math.max(0, Math.round(s.burstCount));
    for (let i = 0; i < n; i++) {
      const a = ((i + this.rng.next() * 0.5) / Math.max(n, 1)) * Math.PI * 2;
      const speed = s.burstSpeed * (0.6 + 0.4 * this.rng.next());
      this.sparks.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, age: 0, color: parseHex(color) });
    }
  }

  /** Advance the sparks by `dt` seconds of simulation time. */
  step(dt: number): void {
    if (dt <= 0) return;
    const s = this.style;
    const drag = Math.exp(-Math.max(s.burstDrag, 0) * dt);
    for (const p of this.sparks) {
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.age += dt;
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) if (this.sparks[i]!.age >= s.burstTime) this.sparks.splice(i, 1);
  }

  /** `summit` is null in endless mode: no beacon to climb to. */
  render(seeds: readonly SeedSpot[], isCollected: (id: number) => boolean, summit: { x: number; y: number } | null, time: number): void {
    const s = this.style;
    const color = parseHex(s.color);
    const core = parseHex(s.coreColor);
    const swirl = parseHex(s.swirlColor);

    const g = this.seeds.clear();
    for (const seed of seeds) {
      if (isCollected(seed.id)) continue;
      const y = seed.y + Math.sin(time * s.bobSpeed * Math.PI * 2 + seed.id) * s.bobAmount;
      g.circle(seed.x, y, s.glowRadius).fill({ color, alpha: s.glowAlpha * 0.5 });
      g.circle(seed.x, y, s.glowRadius * 0.55).fill({ color, alpha: s.glowAlpha });
      g.circle(seed.x, y, s.radius).fill(color);
      g.circle(seed.x, y, s.radius * 0.45).fill(core);
      for (const dir of SWIRL_DIRECTIONS) {
        const a = time * s.swirlSpeed * Math.PI * 2 * dir + seed.id;
        const r = s.swirlRadius * (dir > 0 ? 1 : 0.8);
        // arc() continues the current path: start it at the arc, or it joins the last seed.
        g.moveTo(seed.x + Math.cos(a) * r, y + Math.sin(a) * r)
          .arc(seed.x, y, r, a, a + Math.PI * s.swirlSpan)
          .stroke({ width: s.swirlWidth, color: swirl, alpha: s.swirlAlpha });
      }
    }

    const b = this.beaconStyle;
    const pulse = 1 + Math.sin(time * b.pulseSpeed * Math.PI * 2) * b.pulseAmount;
    const glow = parseHex(b.color);
    const beam = this.beacon.clear();
    if (summit) {
      beam.rect(summit.x - b.width / 2, summit.y - b.height, b.width, b.height).fill(softFill(softBeam(BEAM_FOOT), glow, clamp(b.alpha, 0, 1)));
      beam.circle(summit.x, summit.y, b.ringRadius * pulse).stroke({ width: b.ringWidth, color: glow, alpha: b.ringAlpha });
    }

    const sp = this.burstLayer.clear();
    for (const p of this.sparks) {
      const life = clamp(1 - p.age / Math.max(s.burstTime, 1e-3), 0, 1);
      sp.circle(p.x, p.y, s.burstSize * (0.5 + life)).fill({ color: p.color, alpha: life });
    }
  }

  reset(): void {
    this.sparks.length = 0;
  }
}
