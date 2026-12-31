import { describe, expect, it } from 'vitest';
import { createConfig } from '../../../src/config';
import { AutoAim, type AutoAimView } from '../../../src/entities/player/AutoAim';
import { pickAnchor } from '../../../src/entities/player/Grapple';

const { physics, touch } = createConfig();
const range = { minRange: physics.swing.minLength, maxRange: physics.grapple.maxRange };
/** The climber at (0, 0), looking right, in the air, everything in sight. */
const climber = (over: Partial<AutoAimView> = {}): AutoAimView => ({
  pos: { x: 0, y: 0 }, facing: 1, push: 0, inSight: () => true, ...over,
});
const at = (id: number, degrees: number, distance: number) => {
  const a = (degrees * Math.PI) / 180;
  return { id, x: Math.cos(a) * distance, y: -Math.sin(a) * distance };
};
const pick = (anchors: ReturnType<typeof at>[], over: Partial<AutoAimView> = {}) => new AutoAim(touch.aim).pick(anchors, climber(over), range)?.id ?? null;

describe('AutoAim', () => {
  it('finds nothing where there is nothing to hook', () => {
    expect(pick([])).toBeNull();
    expect(pick([at(1, 90, range.maxRange + 1)])).toBeNull(); // out of reach
    expect(pick([at(1, 90, range.minRange - 1)])).toBeNull(); // too short a vine
  });

  it('never takes a hold below the climber: the way is up', () => {
    expect(pick([at(1, -90, 300), at(2, -30, 300), at(3, -150, 300)])).toBeNull();
  });

  it('goes up when nothing is pushed', () => {
    expect(pick([at(1, 90, 300), at(2, 20, 300), at(3, 160, 300)])).toBe(1);
  });

  it('goes where the stick points', () => {
    const both = [at(1, 135, 400), at(2, 45, 400)];
    expect(pick(both, { push: -1 })).toBe(1);
    expect(pick(both, { push: 1 })).toBe(2);
  });

  it('takes a hold on the other side rather than none: the stick only sets the order', () => {
    for (const degrees of [100, 135, 170]) {
      expect(pick([at(1, degrees, 400)], { push: 1 }), `${degrees} degrees`).toBe(1);
      expect(pick([at(1, 180 - degrees, 400)], { push: -1 }), `${180 - degrees} degrees`).toBe(1);
    }
  });

  it('leans the way the climber looks when all else is equal', () => {
    const both = [at(1, 135, 400), at(2, 45, 400)];
    expect(pick(both, { facing: -1 })).toBe(1);
    expect(pick(both, { facing: 1 })).toBe(2);
  });

  it('takes the higher of two holds in the same direction', () => {
    expect(pick([at(1, 80, 200), at(2, 80, 550)])).toBe(2);
  });

  it('prefers a hold that can be seen, but takes a hidden one rather than none', () => {
    const inSight = (a: { x: number; y: number }) => Math.abs(a.x) < 340;
    expect(pick([at(1, 40, 560), at(2, 110, 300)], { push: 1, inSight })).toBe(2);
    expect(pick([at(1, 40, 560)], { push: 1, inSight })).toBe(1);
  });

  it('does not go back to the vine just let go of while there is another', () => {
    const aim = new AutoAim(touch.aim);
    const anchors = [at(1, 90, 400), at(2, 40, 300)];
    expect(aim.pick(anchors, climber(), range)?.id).toBe(1);
    aim.note(1, false); // hanging from it, however it was hooked
    aim.note(null, false);
    expect(aim.pick(anchors, climber(), range)?.id).toBe(2);
    expect(aim.pick([anchors[0]!], climber(), range)?.id).toBe(1); // the only one: better than falling
  });

  it('forgets the last vine after a landing', () => {
    const aim = new AutoAim(touch.aim);
    const anchors = [at(1, 90, 400), at(2, 40, 300)];
    aim.note(1, false);
    aim.note(null, true);
    expect(aim.pick(anchors, climber(), range)?.id).toBe(1);
  });

  it('stays with its choice while two holds are as good, so the mark does not flicker', () => {
    const aim = new AutoAim(touch.aim);
    const level = (nudge: number) => [at(1, 90, 400 + nudge), at(2, 90, 400 - nudge)];
    const first = aim.pick(level(1), climber(), range)?.id;
    for (const nudge of [-1, 1, -2, 2]) expect(aim.pick(level(nudge), climber(), range)?.id).toBe(first);
  });

  it('starts fresh after reset', () => {
    const aim = new AutoAim(touch.aim);
    const anchors = [at(1, 90, 400), at(2, 40, 300)];
    aim.note(1, false);
    aim.reset();
    expect(aim.pick(anchors, climber(), range)?.id).toBe(1);
  });

  it('names the anchor that the vine then hooks', () => {
    const anchors = [at(1, 135, 400), at(2, 45, 400), at(3, 60, 500), at(4, 95, 250)];
    for (const push of [-1, 0, 1] as const) {
      const chosen = new AutoAim(touch.aim).pick(anchors, climber({ push }), range)!;
      expect(pickAnchor(anchors, { x: 0, y: 0 }, chosen, { ...range, aimAssistRadius: physics.grapple.aimAssistRadius })).toBe(chosen);
    }
  });
});
