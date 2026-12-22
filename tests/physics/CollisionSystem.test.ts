import { describe, expect, it } from 'vitest';
import { CollisionSystem, GROUND_ID } from '../../src/physics/CollisionSystem';

/**
 * Branch 0 grows right: flat centre line at y = -300 from x = 100 to 400, 20 px thick (top -310).
 * Branch 1 grows left: centre line from (-100, -500) to (-400, -600), 10 px thick (top 5 px above).
 */
const tree = {
  groundY: 0,
  branches: [
    {
      id: 0,
      points: [
        { x: 100, y: -300 },
        { x: 250, y: -300 },
        { x: 400, y: -300 },
      ],
      widths: [20, 20, 20],
    },
    {
      id: 1,
      points: [
        { x: -100, y: -500 },
        { x: -400, y: -600 },
      ],
      widths: [10, 10],
    },
  ],
};

function makeWorld() {
  return new CollisionSystem(tree, { halfWidth: 1000 });
}

describe('CollisionSystem', () => {
  it('gives the top edge of a branch along its length', () => {
    const world = makeWorld();
    expect(world.surfaceY(0, 250)).toBeCloseTo(-310, 9);
    expect(world.surfaceY(1, -250)).toBeCloseTo(-555, 9);
  });

  it('has no surface outside a branch', () => {
    const world = makeWorld();
    expect(world.surfaceY(0, 50)).toBeNull();
    expect(world.surfaceY(0, 401)).toBeNull();
  });

  it('treats the swamp as flat ground everywhere inside its bounds', () => {
    const world = makeWorld();
    expect(world.surfaceY(GROUND_ID, -999)).toBe(0);
    expect(world.surfaceY(GROUND_ID, 1001)).toBeNull();
  });

  it('lands on a branch when the feet cross its top edge moving down', () => {
    const world = makeWorld();
    const hit = world.landing({ x: 250, y: -320 }, { x: 255, y: -300 });
    expect(hit).toEqual({ id: 0, y: -310 });
  });

  it('lets the feet pass up through a branch from below', () => {
    const world = makeWorld();
    expect(world.landing({ x: 250, y: -300 }, { x: 250, y: -320 })).toBeNull();
  });

  it('does not land on a branch the feet started below', () => {
    const world = makeWorld();
    expect(world.landing({ x: 250, y: -305 }, { x: 250, y: -290 })).toBeNull();
  });

  it('stops the feet on the swamp even when they start below it', () => {
    const world = makeWorld();
    expect(world.landing({ x: 0, y: -5 }, { x: 0, y: 12 })).toEqual({ id: GROUND_ID, y: 0 });
    expect(world.landing({ x: 0, y: 3 }, { x: 0, y: 8 })).toEqual({ id: GROUND_ID, y: 0 });
  });

  it('picks the highest surface when one step crosses two', () => {
    const world = makeWorld();
    expect(world.landing({ x: 250, y: -320 }, { x: 250, y: 20 })).toEqual({ id: 0, y: -310 });
  });

  it('ignores the surface it is told to drop through', () => {
    const world = makeWorld();
    expect(world.landing({ x: 250, y: -320 }, { x: 250, y: -300 }, 0)).toBeNull();
  });

  it('keeps feet on a surface within the snap distance', () => {
    const world = makeWorld();
    expect(world.support(0, 250, -302, 12)).toEqual({ id: 0, y: -310 });
    expect(world.support(0, 250, -330, 12)).toBeNull();
    expect(world.support(0, 450, -310, 12)).toBeNull();
  });

  it('clamps x to the swamp bounds', () => {
    const world = makeWorld();
    expect(world.clampX(1500)).toBe(1000);
    expect(world.clampX(-1500)).toBe(-1000);
    expect(world.clampX(12)).toBe(12);
  });
});

describe('CollisionSystem.ceiling (cover overhead)', () => {
  it('finds the branch top above a point within reach', () => {
    expect(makeWorld().ceiling(250, -200, 240)).toEqual({ id: 0, y: -310 });
  });

  it('ignores branches out of reach, beside the point, or below it', () => {
    const world = makeWorld();
    expect(world.ceiling(250, -50, 240)).toBeNull(); // 260 px up: out of reach
    expect(world.ceiling(50, -200, 240)).toBeNull(); // no branch over x = 50
    expect(world.ceiling(250, -320, 240)).toBeNull(); // the branch is under the point
  });

  it('picks the nearest of stacked branches and never the swamp', () => {
    const stacked = new CollisionSystem(
      {
        groundY: 0,
        branches: [
          { id: 7, points: [{ x: 0, y: -440 }, { x: 300, y: -440 }], widths: [20, 20] },
          { id: 8, points: [{ x: 0, y: -300 }, { x: 300, y: -300 }], widths: [20, 20] },
        ],
      },
      { halfWidth: 1000 },
    );
    expect(stacked.ceiling(150, -200, 400)).toEqual({ id: 8, y: -310 });
    expect(stacked.ceiling(150, 100, 50)).toBeNull(); // below the swamp: no cover from the ground
  });
});

describe('CollisionSystem without solid ground (endless mode, swamp recycled)', () => {
  it('lets a fall pass the swamp line and has no ground surface', () => {
    const world = new CollisionSystem(tree, { halfWidth: 1000 }, false);
    expect(world.landing({ x: 900, y: -10 }, { x: 900, y: 40 })).toBeNull();
    expect(world.surfaceY(GROUND_ID, 0)).toBeNull();
    world.rebuild(tree, { halfWidth: 1000 }, true);
    expect(world.landing({ x: 900, y: -10 }, { x: 900, y: 40 })?.id).toBe(GROUND_ID);
  });
});
