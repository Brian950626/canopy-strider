import { describe, expect, it } from 'vitest';
import { createConfig, type PhysicsConfig } from '../../../src/config';
import { InputManager } from '../../../src/core/InputManager';
import type { Vec2 } from '../../../src/core/MathUtils';
import type { AnchorPoint } from '../../../src/entities/player/Grapple';
import { PlayerEntity } from '../../../src/entities/player/PlayerEntity';
import { CollisionSystem, type CollisionSource } from '../../../src/physics/CollisionSystem';

const DT = 1 / 60;

/** Flat branch, top edge at y = -310 from x = 100 to 400. */
const LEDGE = { id: 0, points: [{ x: 100, y: -300 }, { x: 400, y: -300 }], widths: [20, 20] };
/** Low flat branch, top edge at y = -60 from x = -500 to -100 (well under any tuned jump apex). */
const LOW = { id: 1, points: [{ x: -500, y: -55 }, { x: -100, y: -55 }], widths: [10, 10] };

interface RigOptions {
  anchors?: AnchorPoint[];
  branches?: CollisionSource['branches'];
  tweak?: (physics: PhysicsConfig) => void;
}

function rig(options: RigOptions = {}) {
  const physics = createConfig().physics;
  options.tweak?.(physics);
  const input = new InputManager(physics.input);
  const world = new CollisionSystem({ groundY: 0, branches: options.branches ?? [LEDGE, LOW] }, { halfWidth: 2000 });
  const player = new PlayerEntity(physics, world, options.anchors ?? []);
  const aim: Vec2 = { x: 0, y: 0 };
  const step = (n = 1, each?: () => void) => {
    for (let i = 0; i < n; i++) {
      input.beginStep(DT);
      player.update(DT, input, aim);
      each?.();
    }
  };
  const setAim = (x: number, y: number) => {
    aim.x = x;
    aim.y = y;
  };
  return { physics, input, world, player, step, setAim };
}

function jumpApex(physics: PhysicsConfig): number {
  return (physics.player.jumpSpeed * physics.player.jumpSpeed) / (2 * physics.player.gravity);
}

/** Walk right off the end of LEDGE; returns once the player is airborne. */
function walkOffLedge(r: ReturnType<typeof rig>): void {
  r.player.spawn(390, -310);
  r.input.press('right');
  for (let i = 0; i < 30 && r.player.state !== 'airborne'; i++) r.step();
  expect(r.player.state).toBe('airborne');
  r.input.release('right');
}

describe('PlayerEntity on the ground and in the air', () => {
  it('falls onto the swamp and becomes grounded', () => {
    const r = rig();
    r.player.spawn(0, -100);
    expect(r.player.state).toBe('airborne');
    r.step(60);
    expect(r.player.state).toBe('grounded');
    expect(r.player.feetY).toBe(0);
    expect(r.player.body.vel.y).toBe(0);
  });

  it('spawns grounded when its feet are on a surface', () => {
    const r = rig();
    r.player.spawn(250, -310);
    expect(r.player.state).toBe('grounded');
  });

  it('runs up to runSpeed while a direction is held, and stops when released', () => {
    const r = rig();
    r.player.spawn(0, 0);
    r.input.press('right');
    r.step(60);
    expect(r.player.body.vel.x).toBeCloseTo(r.physics.player.runSpeed, 6);
    expect(r.player.body.pos.x).toBeGreaterThan(150);
    r.input.release('right');
    r.step(30);
    expect(r.player.body.vel.x).toBe(0);
  });

  it('jumps to about jumpSpeed^2 / 2g', () => {
    const r = rig();
    r.player.spawn(0, 0);
    r.input.press('jump');
    let apex = 0;
    r.step(60, () => (apex = Math.min(apex, r.player.feetY)));
    const expected = jumpApex(r.physics);
    expect(-apex).toBeGreaterThan(expected * 0.95);
    expect(-apex).toBeLessThan(expected * 1.08);
  });

  it('cuts the jump short when jump is released while rising', () => {
    const r = rig();
    r.player.spawn(0, 0);
    r.input.press('jump');
    r.step(3);
    r.input.release('jump');
    let apex = 0;
    r.step(60, () => (apex = Math.min(apex, r.player.feetY)));
    expect(-apex).toBeLessThan(jumpApex(r.physics) * 0.6);
  });

  it('can still jump during coyote time after walking off a ledge', () => {
    const r = rig();
    walkOffLedge(r);
    r.step(2);
    r.input.press('jump');
    r.step();
    expect(r.player.body.vel.y).toBeLessThan(0);
  });

  it('cannot jump in the air once coyote time has passed', () => {
    const r = rig();
    walkOffLedge(r);
    r.step(Math.ceil(r.physics.player.coyoteTime / DT) + 2);
    r.input.press('jump');
    r.step();
    expect(r.player.body.vel.y).toBeGreaterThan(0);
  });

  it('jumps on touchdown when jump was pressed shortly before landing', () => {
    const r = rig();
    r.player.spawn(0, -40); // lands after 9 steps
    r.step(5);
    r.input.press('jump');
    r.step(6);
    expect(r.player.state).toBe('airborne');
    expect(r.player.body.vel.y).toBeLessThan(0);
  });

  it('forgets a jump pressed long before landing', () => {
    const r = rig();
    r.player.spawn(0, -300); // lands after ~25 steps
    r.step(2);
    r.input.press('jump');
    r.input.release('jump');
    r.step(40);
    expect(r.player.state).toBe('grounded');
    expect(r.player.body.vel.y).toBe(0);
  });

  it('lands on a branch from above', () => {
    const r = rig();
    r.player.spawn(250, -400);
    r.step(40);
    expect(r.player.state).toBe('grounded');
    expect(r.player.feetY).toBeCloseTo(-310, 9);
  });

  it('jumps up through a branch and lands on top of it', () => {
    const r = rig();
    r.player.spawn(-300, 0);
    r.input.press('jump');
    r.step(60);
    expect(r.player.state).toBe('grounded');
    expect(r.player.feetY).toBeCloseTo(-60, 9);
  });

  it('drops through a branch while down is held', () => {
    const r = rig();
    r.player.spawn(250, -310);
    r.input.press('down');
    r.step(10);
    expect(r.player.feetY).toBeGreaterThan(-300);
  });

  it('gives a full coyoteTime, even one shorter than a step', () => {
    const r = rig({ tweak: (p) => (p.player.coyoteTime = DT) });
    walkOffLedge(r);
    r.input.press('jump');
    r.step();
    expect(r.player.body.vel.y).toBeLessThan(0);
  });

  it('drops through a branch even when dropThroughTime is shorter than a step', () => {
    const r = rig({ tweak: (p) => (p.player.dropThroughTime = 0.01) });
    r.player.spawn(250, -310);
    r.input.press('down');
    r.step(10);
    expect(r.player.feetY).toBeGreaterThan(-300);
  });

  it('can land on the dropped branch again once it has fallen through it', () => {
    const r = rig({ tweak: (p) => (p.player.dropThroughTime = 0) });
    r.player.spawn(250, -310);
    r.input.press('down');
    r.step(3);
    r.input.release('down');
    r.player.body.vel.y = -900; // thrown back up through the branch
    r.step(60);
    expect(r.player.state).toBe('grounded');
    expect(r.player.feetY).toBeCloseTo(-310, 9);
  });

  it('forgets coyote time and drop-through when it respawns in the air', () => {
    const r = rig();
    walkOffLedge(r);
    r.player.spawn(0, -500);
    r.input.press('jump');
    r.step();
    expect(r.player.body.vel.y).toBeGreaterThan(0);
  });

  it('stops moving sideways when it reaches the edge of the swamp', () => {
    const r = rig();
    r.player.spawn(1990, -200);
    r.player.body.vel.x = 1200;
    r.step(5);
    expect(r.player.body.pos.x).toBe(2000);
    expect(r.player.body.vel.x).toBe(0);
  });

  it('gets no coyote jump after dropping through a branch', () => {
    const r = rig();
    r.player.spawn(250, -310);
    r.input.press('down');
    r.step(2);
    r.input.press('jump');
    r.step();
    expect(r.player.body.vel.y).toBeGreaterThan(0);
  });
});

const HIGH: AnchorPoint = { id: 7, x: 0, y: -400 };
const PIVOT: AnchorPoint = { id: 3, x: 0, y: -1000 };

/** Hook PIVOT from (x, y) (the player's centre), in mid-air. */
function startSwing(r: ReturnType<typeof rig>, x = -300, y = -1000): void {
  r.player.spawn(x, y + r.physics.player.height / 2);
  r.setAim(PIVOT.x, PIVOT.y);
  r.input.press('grapple');
  r.step();
  expect(r.player.state).toBe('swinging');
}

function distanceToPivot(r: ReturnType<typeof rig>): number {
  return Math.hypot(r.player.body.pos.x - PIVOT.x, r.player.body.pos.y - PIVOT.y);
}

describe('PlayerEntity grapple', () => {
  it('shows the anchor it would hook as its aim target', () => {
    const r = rig({ anchors: [HIGH] });
    r.player.spawn(0, 0);
    r.setAim(10, -390);
    r.step();
    expect(r.player.aimTarget?.id).toBe(HIGH.id);
  });

  it('hooks the anchor under the cursor while the button is held', () => {
    const r = rig({ anchors: [HIGH] });
    r.player.spawn(0, 0);
    r.step();
    const distance = Math.hypot(r.player.body.pos.x - HIGH.x, r.player.body.pos.y - HIGH.y);
    r.setAim(10, -390);
    r.input.press('grapple');
    r.step();
    expect(r.player.state).toBe('swinging');
    expect(r.player.anchor?.id).toBe(HIGH.id);
    expect(r.player.ropeLength).toBeCloseTo(distance, 6);
    expect(r.player.aimTarget).toBeNull();
  });

  it('does not hook an anchor out of range', () => {
    const r = rig({ anchors: [{ id: 1, x: 0, y: -1000 }] });
    r.player.spawn(0, 0);
    r.setAim(0, -1000);
    r.input.press('grapple');
    r.step();
    expect(r.player.state).toBe('grounded');
    expect(r.player.anchor).toBeNull();
  });

  it('does not hook on a click that was already released', () => {
    const r = rig({ anchors: [HIGH] });
    r.player.spawn(0, 0);
    r.setAim(0, -400);
    r.input.press('grapple');
    r.input.release('grapple');
    r.step();
    expect(r.player.state).toBe('grounded');
  });

  it('can reel itself up off the ground', () => {
    const r = rig({ anchors: [HIGH] });
    r.player.spawn(0, 0);
    r.setAim(0, -400);
    r.input.press('grapple');
    r.step();
    r.input.press('up');
    r.step(40);
    expect(r.player.state).toBe('swinging');
    expect(r.player.feetY).toBeLessThan(-20);
  });

  it('becomes grounded when it lets go while standing on the swamp', () => {
    const r = rig({ anchors: [HIGH] });
    r.player.spawn(0, 0);
    r.setAim(0, -400);
    r.input.press('grapple');
    r.step(3);
    r.input.release('grapple');
    r.step();
    expect(r.player.state).toBe('grounded');
  });

  it('drops its vine when the world is replaced', () => {
    const r = rig({ anchors: [PIVOT] });
    startSwing(r);
    r.player.setWorld(r.world, []);
    expect(r.player.anchor).toBeNull();
    expect(r.player.state).toBe('airborne');
  });
});

describe('PlayerEntity swinging', () => {
  it('stays on the rope circle while swinging with a rigid vine', () => {
    const r = rig({ anchors: [PIVOT] });
    startSwing(r);
    let worst = 0;
    r.step(150, () => (worst = Math.max(worst, distanceToPivot(r) - r.player.ropeLength)));
    expect(worst).toBeLessThan(1);
  });

  it('swings back up to nearly its release height (energy is conserved)', () => {
    const r = rig({ anchors: [PIVOT], tweak: (p) => (p.swing.drag = 0) });
    startSwing(r);
    let highestRight = Infinity;
    r.step(120, () => {
      if (r.player.body.pos.x > 0) highestRight = Math.min(highestRight, r.player.body.pos.y);
    });
    const L = r.player.ropeLength;
    expect(highestRight).toBeLessThan(PIVOT.y + 0.03 * L);
    expect(highestRight).toBeGreaterThan(PIVOT.y - 0.01 * L);
  });

  it('keeps its angular momentum while reeling in, so it speeds up', () => {
    const r = rig({
      anchors: [PIVOT],
      tweak: (p) => {
        p.swing.gravityScale = 0;
        p.swing.drag = 0;
      },
    });
    r.player.spawn(-300, -1000 + r.physics.player.height / 2);
    r.player.body.vel.y = -300; // tangential: moving up at the left of the pivot
    r.setAim(PIVOT.x, PIVOT.y);
    r.input.press('grapple');
    r.step();
    expect(r.player.state).toBe('swinging');

    r.input.press('up');
    r.step(33);
    const { pos, vel } = r.player.body;
    const radius = distanceToPivot(r);
    const tangential = Math.abs(((pos.x - PIVOT.x) * vel.y - (pos.y - PIVOT.y) * vel.x) / radius);
    expect(radius).toBeLessThan(160);
    expect((tangential * radius) / (300 * 300)).toBeCloseTo(1, 2);
  });

  it('does not yank the player when reeling in stops at minLength', () => {
    const r = rig({
      anchors: [PIVOT],
      tweak: (p) => {
        p.swing.gravityScale = 0;
        p.swing.drag = 0;
        p.swing.substeps = 1;
        p.swing.stretchDamping = 3;
        p.swing.reelSpeed = 1500;
      },
    });
    const minLength = r.physics.swing.minLength;
    startSwing(r, 0, PIVOT.y + minLength + 0.1); // hanging 0.1 px above the shortest vine
    r.input.press('up');
    r.step();
    const radial = (r.player.body.pos.y - PIVOT.y) / distanceToPivot(r) * r.player.body.vel.y;
    expect(r.player.ropeLength).toBeCloseTo(minLength, 9);
    expect(Math.abs(radial)).toBeLessThan(50);
  });

  it('never exceeds swing.maxSpeed', () => {
    const r = rig({ anchors: [PIVOT], tweak: (p) => (p.swing.maxSpeed = 600) });
    startSwing(r);
    let fastest = 0;
    r.step(120, () => (fastest = Math.max(fastest, Math.hypot(r.player.body.vel.x, r.player.body.vel.y))));
    expect(fastest).toBeLessThanOrEqual(600 + 1e-9);
  });

  it('swings through branches instead of landing on them', () => {
    // LEDGE (top -310, x 100..400) lies across the arc of a swing under PIVOT_LOW.
    const PIVOT_LOW: AnchorPoint = { id: 9, x: 250, y: -600 };
    const r = rig({ anchors: [PIVOT_LOW] });
    r.player.spawn(-50, -600 + r.physics.player.height / 2);
    r.setAim(PIVOT_LOW.x, PIVOT_LOW.y);
    r.input.press('grapple');
    r.step();
    expect(r.player.state).toBe('swinging');
    let lowest = -Infinity;
    r.step(60, () => (lowest = Math.max(lowest, r.player.feetY)));
    expect(lowest).toBeGreaterThan(-310);
    expect(r.player.state).toBe('swinging');
  });

  it('lets a soft vine stretch much further than a rigid one', () => {
    const stretchWith = (tension: number) => {
      const r = rig({ anchors: [PIVOT], tweak: (p) => (p.swing.tension = tension) });
      startSwing(r);
      let worst = 0;
      r.step(90, () => (worst = Math.max(worst, distanceToPivot(r) - r.player.ropeLength)));
      return worst;
    };
    const rigid = stretchWith(1);
    const soft = stretchWith(0.1);
    expect(soft).toBeGreaterThan(8);
    expect(soft).toBeGreaterThan(rigid * 5);
  });

  it('pumps the swing while a direction is held', () => {
    const r = rig({ anchors: [PIVOT] });
    startSwing(r, 0, -700); // hanging straight below the pivot
    let farthest = 0;
    r.input.press('right');
    r.step(180, () => (farthest = Math.max(farthest, r.player.body.pos.x)));
    expect(farthest).toBeGreaterThan(60);
  });

  it('keeps its swing velocity when the button is let go', () => {
    const r = rig({ anchors: [PIVOT] });
    startSwing(r);
    r.step(30);
    const before = { ...r.player.body.vel };
    r.input.release('grapple');
    r.step();
    expect(r.player.state).toBe('airborne');
    expect(r.player.anchor).toBeNull();
    expect(r.player.body.vel.x).toBeCloseTo(before.x, 9);
    expect(r.player.body.vel.y).toBeCloseTo(before.y, 9);
  });

  it('lets go when jump is pressed', () => {
    const r = rig({ anchors: [PIVOT] });
    startSwing(r);
    r.step(10);
    r.input.press('jump');
    r.step();
    expect(r.player.state).toBe('airborne');
  });

  it('drags its vine between the anchor and its hand', () => {
    const r = rig({ anchors: [PIVOT] });
    startSwing(r);
    r.step(20);
    const rope = r.player.rope;
    expect(rope.point(0)).toEqual({ x: PIVOT.x, y: PIVOT.y });
    expect(rope.point(rope.pointCount - 1)).toEqual({ x: r.player.body.pos.x, y: r.player.body.pos.y });
  });
});
