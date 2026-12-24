import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { PlayerAnimator, type Motion } from '../../src/rendering/PlayerAnimator';

const DT = 1 / 60;
const RUN = 340;

function rig() {
  const { character } = createConfig().assets;
  const animator = new PlayerAnimator(character, { runSpeed: RUN });
  /** `seconds` of the same motion; 0 is a single step. */
  const play = (motion: Partial<Motion>, seconds = 0) => {
    const full: Motion = { state: 'grounded', supported: motion.state === undefined || motion.state === 'grounded', vel: { x: 0, y: 0 }, facing: 1, toAnchor: null, ...motion };
    for (let i = 0; i < Math.max(1, Math.round(seconds / DT)); i++) animator.update(DT, full);
    return animator;
  };
  return { character, animator, play };
}

const up = (radians: number) => ({ x: Math.sin(radians), y: -Math.cos(radians) });

describe('which clip plays', () => {
  it('follows what the climber does', () => {
    const { play } = rig();
    expect(play({}).clip).toBe('idle');
    expect(play({ vel: { x: RUN, y: 0 } }).clip).toBe('run');
    expect(play({ state: 'airborne', vel: { x: 0, y: -500 } }).clip).toBe('run'); // a leap
    expect(play({ state: 'dashing', vel: { x: 900, y: 0 } }).clip).toBe('run');
    expect(play({ state: 'swinging', toAnchor: up(0) }).clip).toBe('swing');
    expect(play({ state: 'gliding', vel: { x: 300, y: 60 } }).clip).toBe('glide');
    expect(play({}).clip).toBe('idle');
  });

  it('stands or runs while holding a vine with the feet on the swamp', () => {
    const { play } = rig();
    expect(play({ state: 'swinging', supported: true, toAnchor: up(0) }).clip).toBe('idle');
    expect(play({ state: 'swinging', supported: true, vel: { x: RUN, y: 0 }, toAnchor: up(0) }).clip).toBe('run');
  });

  it('does not flicker between standing and running at walking pace', () => {
    const { play, character } = rig();
    const { runFrom, runTo } = character.look;
    const between = (runFrom + runTo) / 2;
    expect(play({ vel: { x: between, y: 0 } }).clip).toBe('idle'); // speeding up
    expect(play({ vel: { x: -(runFrom + 1), y: 0 }, facing: -1 }).clip).toBe('run');
    expect(play({ vel: { x: between, y: 0 } }).clip).toBe('run'); // slowing down
    expect(play({ vel: { x: runTo - 1, y: 0 } }).clip).toBe('idle');
  });
});

describe('which frame shows', () => {
  /** The frames in the order they show, for `seconds`. */
  const order = (motion: Partial<Motion>, seconds: number, count: number) => {
    const { animator, play } = rig();
    const seen: number[] = [];
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      play(motion);
      const frame = animator.frame(count);
      if (seen[seen.length - 1] !== frame) seen.push(frame);
    }
    return seen;
  };

  it('goes there and back where the frames do not close into a loop', () => {
    expect(order({}, 2, 4).slice(0, 8)).toEqual([0, 1, 2, 3, 2, 1, 0, 1]);
  });

  it('starts over where they do', () => {
    expect(order({ vel: { x: RUN, y: 0 } }, 1, 4).slice(0, 6)).toEqual([0, 1, 2, 3, 0, 1]);
  });

  it('makes do with the frames there are', () => {
    expect(order({}, 2, 1)).toEqual([0]);
    expect(order({}, 2, 2).slice(0, 4)).toEqual([0, 1, 0, 1]);
  });

  it('runs as fast as the feet move, and holds a leap', () => {
    const changes = (motion: Partial<Motion>) => order(motion, 2, 4).length;
    expect(changes({ vel: { x: RUN, y: 0 } })).toBeGreaterThan(1.8 * changes({ vel: { x: RUN / 2, y: 0 } }));
    expect(changes({ state: 'airborne', vel: { x: RUN, y: -200 } })).toBe(1);
  });

  it('leaps in the first frame, whichever one the run was at', () => {
    const { animator, play } = rig();
    play({ vel: { x: RUN, y: 0 } }, 0.25);
    expect(animator.frame(4)).toBeGreaterThan(0);
    play({ state: 'airborne', vel: { x: RUN, y: -700 } });
    expect(animator.frame(4)).toBe(0);
  });

  it('starts a clip from its first frame', () => {
    const { animator, play } = rig();
    play({}, 0.6);
    expect(animator.frame(4)).toBeGreaterThan(0);
    play({ state: 'gliding', vel: { x: 300, y: 0 } });
    expect(animator.frame(4)).toBe(0);
  });
});

describe('how the figure moves', () => {
  it('hops and rocks while running, and stands still otherwise', () => {
    const { animator, play, character } = rig();
    let highest = 0;
    for (let i = 0; i < 60; i++) {
      play({ vel: { x: RUN, y: 0 } });
      expect(animator.hop).toBeGreaterThanOrEqual(0); // never into the branch
      highest = Math.max(highest, animator.hop);
    }
    expect(highest).toBeCloseTo(character.look.hop, 1);
    play({}, 1);
    expect(animator.hop).toBe(0);
    expect(animator.tilt).toBeCloseTo(0, 3);
  });

  it('hangs along the vine, on both sides and facing either way', () => {
    const { character } = rig();
    const { ropeAngle, swingFollow } = character.look;
    for (const angle of [-0.8, 0, 0.8]) {
      const right = rig().play({ state: 'swinging', toAnchor: up(angle) }, 1);
      expect(right.tilt).toBeCloseTo((angle - ropeAngle) * swingFollow, 3);
      const left = rig().play({ state: 'swinging', facing: -1, toAnchor: up(-angle) }, 1);
      expect(left.tilt).toBeCloseTo(right.tilt, 3); // mirrored
    }
  });

  it('never turns head over heels, not even over the anchor', () => {
    const { play, character } = rig();
    expect(play({ state: 'swinging', toAnchor: up(3) }, 1).tilt).toBeCloseTo(character.look.swingMaxTilt, 3);
  });

  it('eases into a new pose, but turns around at once', () => {
    const { animator, play } = rig();
    play({}, 0.5);
    play({ state: 'swinging', toAnchor: up(1) });
    const first = animator.tilt;
    expect(first).toBeGreaterThan(0);
    expect(play({ state: 'swinging', toAnchor: up(1) }, 1).tilt).toBeGreaterThan(2 * first);
    play({ state: 'swinging', facing: -1, toAnchor: up(1) });
    expect(animator.tilt).toBeLessThan(-0.8); // mirrored: the same way along the vine
  });

  it('pitches with the flight path, within bounds', () => {
    const { play, character } = rig();
    const max = character.look.glidePitch;
    expect(play({ state: 'gliding', vel: { x: 300, y: 40 } }, 1).tilt).toBeCloseTo(Math.atan2(40, 300), 3);
    expect(play({ state: 'gliding', vel: { x: 0, y: -400 } }, 1).tilt).toBeCloseTo(-max, 3);
  });
});

describe('the cape', () => {
  it('lags behind a sudden start, then settles', () => {
    const { animator, play } = rig();
    play({}, 0.5);
    play({ state: 'dashing', vel: { x: 900, y: 0 } });
    play({ state: 'dashing', vel: { x: 900, y: 0 } }, 0.05);
    expect(animator.sway.x).toBeLessThan(-0.01); // left behind
    play({ state: 'dashing', vel: { x: 900, y: 0 } }, 3);
    expect(animator.sway.x).toBeCloseTo(0, 3);
  });

  it('lags behind the same way facing left', () => {
    const { animator, play } = rig();
    play({ facing: -1 }, 0.5);
    play({ state: 'dashing', facing: -1, vel: { x: -900, y: 0 } }, 0.05);
    expect(animator.sway.x).toBeLessThan(-0.01);
  });

  it('is blown up by a fall and hangs again after it', () => {
    const { animator, play } = rig();
    play({ state: 'airborne', vel: { x: 0, y: 700 } }, 3);
    expect(animator.sway.y).toBeLessThan(-0.01);
    play({}, 3);
    expect(animator.sway.y).toBeCloseTo(0, 3);
  });

  it('flutters harder the faster the climber goes', () => {
    const { play, character } = rig();
    const { calm } = character.cloth;
    expect(play({}).flutter).toBeCloseTo(calm, 6);
    const run = play({ vel: { x: RUN, y: 0 } }).flutter;
    expect(run).toBeGreaterThan(calm);
    expect(play({ state: 'dashing', vel: { x: 5000, y: 0 } }).flutter).toBe(1);
  });

  it('stays in one piece whatever is asked of it', () => {
    const { animator, play, character } = rig();
    Object.assign(character.cloth, { stiffness: 5000, damping: 0, lag: 1 });
    for (let i = 0; i < 200; i++) {
      play({ state: 'airborne', vel: { x: i % 2 ? 4000 : -4000, y: i % 3 ? 3000 : -3000 } });
      expect(Math.abs(animator.sway.x)).toBeLessThanOrEqual(character.cloth.maxSway);
      expect(Math.abs(animator.sway.y)).toBeLessThanOrEqual(character.cloth.maxSway);
    }
  });
});

describe('time', () => {
  it('stands still with the game (hitstop)', () => {
    const { animator, play } = rig();
    play({ vel: { x: RUN, y: 0 } }, 0.33);
    const pose = () => [animator.frame(4), animator.hop, animator.tilt, animator.sway.x, animator.sway.y, animator.wave];
    const before = pose();
    animator.update(0, { state: 'grounded', supported: true, vel: { x: RUN, y: 0 }, facing: 1, toAnchor: null });
    expect(pose()).toEqual(before);
  });

  it('copes with a DevPanel run speed of 0', () => {
    const { character } = createConfig().assets;
    const animator = new PlayerAnimator(character, { runSpeed: 0 });
    animator.update(DT, { state: 'grounded', supported: true, vel: { x: 100, y: 0 }, facing: 1, toAnchor: null });
    expect(Number.isFinite(animator.hop) && Number.isInteger(animator.frame(4))).toBe(true);
  });
});
