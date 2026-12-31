/**
 * Which hold the vine button of a touch screen takes, where no cursor points at one: the best way
 * on. That is up, leaning where the stick points (with none pushed, a little where the climber
 * looks), rather far than near, and rather one on the screen than one beyond its edge. The vine
 * just let go of comes last until the next landing, so that pressing again goes on and not back.
 * All this only sets the order: any hold in reach above the climber is better than none.
 *
 * The aim reticle marks the choice, as it marks what the mouse points at.
 */
import type { TouchConfig } from '../../config';
import type { Vec2 } from '../../core/MathUtils';
import type { AimSettings, AnchorPoint } from './Grapple';

export interface AutoAimView {
  pos: Readonly<Vec2>;
  facing: -1 | 1;
  /** Where the stick points sideways. */
  push: -1 | 0 | 1;
  /** Whether a point of the world is on the screen. */
  inSight: (at: Vec2) => boolean;
}

export class AutoAim {
  private current: number | null = null;
  private last: number | null = null;

  constructor(private readonly settings: TouchConfig['aim']) {}

  /** Every step: the hold the climber hangs from now, however it was hooked (null: none), and whether she stands. */
  note(anchorId: number | null, grounded: boolean): void {
    if (anchorId !== null) {
      this.last = anchorId;
      this.current = null;
    } else if (grounded) {
      this.last = null;
    }
  }

  /** The hold to mark now; null with none in reach. */
  pick<T extends AnchorPoint>(anchors: readonly T[], view: AutoAimView, range: Pick<AimSettings, 'minRange' | 'maxRange'>): T | null {
    const s = this.settings;
    const lean = view.push === 0 ? view.facing * s.facingLean : view.push * s.lean;
    const length = Math.hypot(lean, 1);
    let best: T | null = null;
    let bestScore = -Infinity;
    for (const anchor of anchors) {
      const dx = anchor.x - view.pos.x;
      const dy = anchor.y - view.pos.y;
      if (dy >= 0) continue; // below: a swing there leads nowhere
      const reach = Math.hypot(dx, dy);
      if (reach > range.maxRange || reach < range.minRange) continue;
      let score = (dx * lean - dy) / (reach * length) + (s.far * reach) / range.maxRange;
      if (!view.inSight(anchor)) score -= s.hidden;
      if (anchor.id === this.last) score -= s.repeat;
      if (anchor.id === this.current) score += s.keep;
      if (score <= bestScore) continue;
      best = anchor;
      bestScore = score;
    }
    this.current = best ? best.id : null;
    return best;
  }

  /** A new climb: nothing was hooked before. */
  reset(): void {
    this.current = this.last = null;
  }
}
