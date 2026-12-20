import { describe, expect, it } from 'vitest';
import { pickAnchor } from '../../../src/entities/player/Grapple';

const settings = { maxRange: 600, aimAssistRadius: 160, minRange: 70 };
const player = { x: 0, y: 0 };

describe('pickAnchor', () => {
  it('picks the anchor nearest the cursor', () => {
    const anchors = [
      { id: 0, x: 100, y: -300 },
      { id: 1, x: 160, y: -300 },
    ];
    expect(pickAnchor(anchors, player, { x: 150, y: -290 }, settings)?.id).toBe(1);
  });

  it('skips anchors beyond maxRange of the player', () => {
    const anchors = [
      { id: 0, x: 0, y: -700 }, // nearest the cursor, but 700 px from the player
      { id: 1, x: 60, y: -560 }, // 563 px from the player, 143 px from the cursor
    ];
    expect(pickAnchor(anchors, player, { x: 0, y: -690 }, settings)?.id).toBe(1);
  });

  it('skips anchors closer to the player than minRange', () => {
    const anchors = [
      { id: 0, x: 20, y: -30 },
      { id: 1, x: 100, y: -120 },
    ];
    expect(pickAnchor(anchors, player, { x: 20, y: -30 }, settings)?.id).toBe(1);
  });

  it('skips anchors farther than aimAssistRadius from the cursor', () => {
    const anchors = [{ id: 0, x: 300, y: -300 }];
    expect(pickAnchor(anchors, player, { x: 0, y: -300 }, settings)).toBeNull();
  });

  it('returns null when there are no anchors', () => {
    expect(pickAnchor([], player, { x: 0, y: 0 }, settings)).toBeNull();
  });
});
