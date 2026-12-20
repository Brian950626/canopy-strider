/**
 * Grapple targeting: which anchor the vine would hook if fired now.
 *
 * The player aims with the mouse; the hook takes the anchor nearest the cursor, as long
 * as it is within aim-assist distance of the cursor and within reach of the player.
 * Anchors closer than the vine's minimum length are skipped: hooking the branch tip
 * you are standing on would give a zero-length, jittery rope.
 */
import type { Vec2 } from '../../core/MathUtils';

export interface AnchorPoint {
  id: number;
  x: number;
  y: number;
}

export interface AimSettings {
  /** Farthest anchor from the player that can be hooked. */
  maxRange: number;
  /** Nearest anchor from the player that can be hooked. */
  minRange: number;
  /** How far from the cursor an anchor may be and still be chosen. */
  aimAssistRadius: number;
}

export function pickAnchor<T extends AnchorPoint>(
  anchors: readonly T[],
  from: Vec2,
  aim: Vec2,
  settings: AimSettings,
): T | null {
  const maxRange2 = settings.maxRange * settings.maxRange;
  const minRange2 = settings.minRange * settings.minRange;
  let best: T | null = null;
  let bestAim2 = settings.aimAssistRadius * settings.aimAssistRadius;
  for (const anchor of anchors) {
    const aim2 = dist2(anchor, aim);
    if (aim2 > bestAim2) continue;
    const reach2 = dist2(anchor, from);
    if (reach2 > maxRange2 || reach2 < minRange2) continue;
    best = anchor;
    bestAim2 = aim2;
  }
  return best;
}

function dist2(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}
