/**
 * How hard the climb is at an altitude (survival.config.json `difficulty`), pure:
 * - classic: four tiers up the tree, one per biome, blending over `blend` px;
 * - endless: every factor grows with altitude, `perThousand` per 1000 px up to `max`.
 */
import type { DifficultyConfig } from '../config';
import { clamp, lerp } from '../core/MathUtils';

export type ClimbMode = 'classic' | 'endless';

/** All factors on what the configs say; 1 leaves it as it is. */
export interface Difficulty {
  /** Space between branches. */
  spacing: number;
  /** Gusts. */
  wind: number;
  /** How many hazards there are. */
  hazards: number;
  damage: number;
  /** Stamina that holding on costs. */
  drain: number;
}

const FACTORS = ['spacing', 'wind', 'hazards', 'damage', 'drain'] as const;

export function difficultyAt(altitude: number, mode: ClimbMode, c: DifficultyConfig): Difficulty {
  const a = Number.isFinite(altitude) ? Math.max(altitude, 0) : 0;
  const out: Difficulty = { spacing: 1, wind: 1, hazards: 1, damage: 1, drain: 1 };
  if (mode === 'endless') {
    for (const f of FACTORS) out[f] = Math.min(1 + (Math.max(c.endless[f].perThousand, 0) * a) / 1000, Math.max(c.endless[f].max, 1));
    return out;
  }
  const tiers = [...c.tiers].sort((p, q) => p.fromAltitude - q.fromAltitude);
  const half = Math.max(c.blend, 1) / 2;
  for (const f of FACTORS) {
    let value = tiers[0]?.[f] ?? 1;
    for (const t of tiers.slice(1)) value = lerp(value, t[f], clamp((a - t.fromAltitude + half) / (2 * half), 0, 1));
    out[f] = value;
  }
  return out;
}

/** The number (from 1) and name of the classic tier at an altitude. */
export function tierAt(altitude: number, c: DifficultyConfig): { index: number; name: string } {
  const tiers = [...c.tiers].sort((p, q) => p.fromAltitude - q.fromAltitude);
  const index = Math.max(tiers.filter((t) => t.fromAltitude <= altitude).length - 1, 0);
  return { index: index + 1, name: tiers[index]?.name ?? '' };
}
