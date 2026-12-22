import { describe, expect, it } from 'vitest';
import { createConfig, type DashConfig, type EnergyConfig, type GlideConfig, type PhysicsConfig } from '../../../src/config';
import { EventBus } from '../../../src/core/EventBus';
import type { GameEvents } from '../../../src/core/GameEvents';
import { InputManager } from '../../../src/core/InputManager';
import type { Vec2 } from '../../../src/core/MathUtils';
import type { AnchorPoint } from '../../../src/entities/player/Grapple';
import { PlayerEntity } from '../../../src/entities/player/PlayerEntity';
import { CollisionSystem, GROUND_ID, type CollisionSource } from '../../../src/physics/CollisionSystem';
import type { WindSampler } from '../../../src/physics/WindField';

const DT = 1 / 60;

/** Flat branch, top edge at y = -310 from x = 100 to 400. */
const LEDGE = { id: 0, points: [{ x: 100, y: -300 }, { x: 400, y: -300 }], widths: [20, 20] };
/** Low flat branch, top edge at y = -60 from x = -500 to -100 (well under any tuned jump apex). */
const LOW = { id: 1, points: [{ x: -500, y: -55 }, { x: -100, y: -55 }], widths: [10, 10] };

type Settings = PhysicsConfig & { glide: GlideConfig; dash: DashConfig; energy: EnergyConfig };

interface RigOptions {
  anchors?: AnchorPoint[];
  branches?: CollisionSource['branches'];
  tweak?: (settings: Settings) => void;
  wind?: WindSampler;
  events?: EventBus<GameEvents>;
}

function rig(options: RigOptions = {}) {
  const config = createConfig();
  const physics: Settings = {
    ...config.physics,
    glide: config.abilities.glide,
    dash: config.abilities.dash,
    energy: config.abilities.energy,
  };
  options.tweak?.(physics);
  const input = new InputManager(physics.input);
  const world = new CollisionSystem({ groundY: 0, branches: options.branches ?? [LEDGE, LOW] }, { halfWidth: 2000 });
  const player = new PlayerEntity(physics, world, options.anchors ?? [], { wind: options.wind, events: options.events });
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

  it('lets go when the button is released and pressed again inside one step', () => {
    const r = rig({ anchors: [PIVOT] });
    startSwing(r);
    r.step(5);
    r.input.release('grapple');
    r.input.press('grapple');
    r.step();
    expect(r.player.state).toBe('airborne');
    r.step();
    expect(r.player.state).toBe('swinging'); // the new press hooks again
  });

  it('lets go when jump is pressed', () => {
    const r = rig({ anchors: [PIVOT] });
    startSwing(r);
    r.step(10);
    r.input.press('jump');
    r.step();
    expect(r.player.state).toBe('airborne');
  });

  it('holds its pose and its vine for a frozen step', () => {
    const r = rig({ anchors: [PIVOT] });
    startSwing(r);
    r.step(5);
    r.player.hold();
    expect(r.player.renderPosition(0)).toEqual(r.player.renderPosition(1));
    const last = r.player.rope.pointCount - 1;
    expect(r.player.rope.point(last, 0)).toEqual(r.player.rope.point(last, 1));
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

/** Steps of holding jump while falling before the glider opens. */
function deploySteps(r: ReturnType<typeof rig>): number {
  return Math.ceil(r.physics.glide.deployDelay / DT - 1e-9);
}

/** Spawn high in the air at rest, hold jump and open the glider. */
function startGlide(r: ReturnType<typeof rig>, x = 0, feetY = -3000): void {
  r.player.spawn(x, feetY);
  r.input.press('jump');
  r.step(deploySteps(r));
  expect(r.player.state).toBe('gliding');
}

const UPDRAFT: WindSampler = {
  sample: (_x, _y, _t, out = { x: 0, y: 0 }) => {
    out.x = 0;
    out.y = -600;
    return out;
  },
  thermalLift: () => 600,
};

describe('PlayerEntity gliding', () => {
  it('opens the glider after jump is held for deployDelay while falling', () => {
    const r = rig();
    r.player.spawn(0, -3000);
    r.input.press('jump');
    r.step(deploySteps(r) - 1);
    expect(r.player.state).toBe('airborne');
    r.step();
    expect(r.player.state).toBe('gliding');
  });

  it('does not open while a held jump is still rising, only after the apex', () => {
    const r = rig();
    r.player.spawn(0, 0);
    r.input.press('jump');
    let openedWhileRising = false;
    let opened = false;
    r.step(60, () => {
      if (r.player.state !== 'gliding') return;
      opened = true;
      if (r.player.body.vel.y < 0) openedWhileRising = true;
    });
    expect(openedWhileRising).toBe(false);
    expect(opened).toBe(true);
  });

  it('opens while still rising after letting go of the vine with jump held', () => {
    const r = rig({ anchors: [PIVOT] });
    startSwing(r);
    // Swing through the bottom until the player rises fast on the far side (up to ~775 px/s
    // for this pendulum), so it is still rising after the deploy delay.
    for (let i = 0; i < 120 && !(r.player.body.pos.x > 0 && r.player.body.vel.y < -650); i++) r.step();
    expect(r.player.body.vel.y).toBeLessThan(-650);
    r.input.press('jump'); // lets go of the vine, and stays held
    r.step();
    expect(r.player.state).toBe('airborne');
    r.step(deploySteps(r));
    expect(r.player.state).toBe('gliding');
    expect(r.player.body.vel.y).toBeLessThan(0);
  });

  it('folds the glider when jump is released', () => {
    const r = rig();
    startGlide(r);
    r.input.release('jump');
    r.step();
    expect(r.player.state).toBe('airborne');
  });

  it('sinks like a parachute when it has no forward speed', () => {
    const r = rig();
    startGlide(r);
    r.step(120);
    const g = r.physics.glide;
    const terminal = Math.sqrt((r.physics.player.gravity * g.gravityScale) / (g.drag + g.stallDrag));
    expect(r.player.body.vel.y).toBeGreaterThan(terminal * 0.9);
    expect(r.player.body.vel.y).toBeLessThan(terminal * 1.1);
  });

  it('settles into a shallow forward glide with no input', () => {
    const r = rig();
    startGlide(r, -1900);
    r.player.body.vel.x = 500;
    r.player.body.vel.y = 0;
    r.step(240); // let the speed/height oscillation die down
    let vx = 0;
    let vy = 0;
    r.step(120, () => {
      vx += r.player.body.vel.x / 120;
      vy += r.player.body.vel.y / 120;
    });
    expect(r.player.state).toBe('gliding');
    expect(vx).toBeGreaterThan(300);
    expect(vy).toBeGreaterThan(0);
    expect(vy / vx).toBeLessThan(0.25); // glide ratio better than 4:1
  });

  it('cannot climb for ever by holding forward in still air', () => {
    const r = rig();
    startGlide(r, -1900);
    r.player.body.vel.x = 500;
    r.player.body.vel.y = 0;
    const startFeet = r.player.feetY;
    r.input.press('right');
    r.step(360);
    expect(r.player.body.pos.x).toBeLessThan(2000); // never stopped by the edge of the swamp
    expect(r.player.feetY).toBeGreaterThan(startFeet);
  });

  it('turns horizontal speed into height', () => {
    const r = rig();
    startGlide(r);
    r.player.body.vel.x = 1200;
    r.player.body.vel.y = 0;
    const startFeet = r.player.feetY;
    let highest = startFeet;
    r.step(60, () => (highest = Math.min(highest, r.player.feetY)));
    expect(startFeet - highest).toBeGreaterThan(40);
    expect(r.player.body.vel.x).toBeLessThan(1200);
  });

  it('rises in an updraft', () => {
    const r = rig({ wind: UPDRAFT });
    startGlide(r);
    const startFeet = r.player.feetY;
    r.step(120);
    expect(r.player.feetY).toBeLessThan(startFeet - 100);
  });

  it('lands on a branch it glides onto', () => {
    const r = rig();
    startGlide(r, 250, -400);
    r.step(60);
    expect(r.player.state).toBe('grounded');
    expect(r.player.feetY).toBeCloseTo(-310, 9);
  });

  it('can hook an anchor while gliding', () => {
    const r = rig({ anchors: [PIVOT] });
    startGlide(r, -300, -900);
    r.setAim(PIVOT.x, PIVOT.y);
    r.input.press('grapple');
    r.step();
    expect(r.player.state).toBe('swinging');
  });

  it('forgets coyote time once the glider opens', () => {
    // Space is already held when the player walks off the ledge, so no jump is buffered.
    const r = rig({
      tweak: (p) => {
        p.player.coyoteTime = 1;
        p.input.bufferTime = 0;
      },
    });
    r.player.spawn(390, -312);
    r.input.press('jump');
    r.step(5);
    expect(r.player.state).toBe('grounded');
    r.input.press('right');
    for (let i = 0; i < 30 && r.player.state === 'grounded'; i++) r.step();
    r.input.release('right');
    r.step(deploySteps(r) + 10);
    expect(r.player.state).toBe('gliding');
    r.input.release('jump');
    r.step();
    r.input.press('jump');
    r.step();
    expect(r.player.body.vel.y).toBeGreaterThan(0);
  });
});

describe('PlayerEntity events', () => {
  it('emits grapple:hit once when the vine hooks an anchor', () => {
    const events = new EventBus<GameEvents>();
    const hits: GameEvents['grapple:hit'][] = [];
    events.on('grapple:hit', (e) => hits.push(e));
    const r = rig({ anchors: [PIVOT], events });
    startSwing(r);
    r.step(10);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ x: PIVOT.x, y: PIVOT.y });
  });

  it('emits player:state on every transition', () => {
    const events = new EventBus<GameEvents>();
    const seen: string[] = [];
    events.on('player:state', (e) => seen.push(`${e.from}->${e.to}`));
    const r = rig({ events });
    r.player.spawn(0, -100);
    r.step(60);
    expect(seen).toContain('airborne->grounded');
  });
});

/** Mechanical energy per unit mass: kinetic plus potential (altitude = -y). */
function energy(r: ReturnType<typeof rig>): number {
  const { vel } = r.player.body;
  return 0.5 * (vel.x * vel.x + vel.y * vel.y) + r.physics.player.gravity * -r.player.feetY;
}

describe('PlayerEntity gliding, review fixes', () => {
  it('never gains energy in still air, even with extreme lift and one substep', () => {
    const r = rig({
      tweak: (p) => {
        p.glide.substeps = 1;
        p.glide.liftCoefficient = 0.05;
        p.glide.maxLift = 20000;
      },
    });
    startGlide(r, -1900);
    // Start at this wing's cruise speed: a faster start stalls and bleeds energy, hiding any gain.
    const g = r.physics.glide;
    r.player.body.vel.x = Math.sqrt((r.physics.player.gravity * g.gravityScale) / g.liftCoefficient);
    r.player.body.vel.y = 0;
    const start = energy(r);
    r.step(600);
    expect(r.player.state).toBe('gliding');
    expect(energy(r)).toBeLessThan(start);
  });

  it('cannot climb by steering against a steady side wind', () => {
    const SIDE_WIND: WindSampler = {
      sample: (_x, _y, _t, out = { x: 0, y: 0 }) => {
        out.x = 600;
        out.y = 0;
        return out;
      },
      thermalLift: () => 0,
    };
    const r = rig({ wind: SIDE_WIND });
    startGlide(r, -1900);
    const startFeet = r.player.feetY;
    r.input.press('left');
    r.step(240);
    expect(r.player.body.pos.x).toBeLessThan(2000); // never pinned by the edge of the swamp
    expect(r.player.feetY).toBeGreaterThan(startFeet);
  });

  it('keeps moving on the step the glider opens', () => {
    const r = rig();
    r.player.spawn(-1500, -3000);
    r.player.body.vel.x = 800;
    r.input.press('jump');
    r.step(deploySteps(r) - 1);
    expect(r.player.state).toBe('airborne');
    const x = r.player.body.pos.x;
    r.step();
    expect(r.player.state).toBe('gliding');
    expect(r.player.body.pos.x - x).toBeGreaterThan(5);
  });

  it('keeps moving on the step the glider folds', () => {
    const r = rig();
    startGlide(r, -1500);
    r.player.body.vel.x = 800;
    r.input.release('jump');
    const x = r.player.body.pos.x;
    r.step();
    expect(r.player.state).toBe('airborne');
    expect(r.player.body.pos.x - x).toBeGreaterThan(5);
  });

  it('forgets a jump pressed just before the vine hooked', () => {
    const r = rig({ anchors: [HIGH] });
    r.player.spawn(0, -1); // a pixel above the swamp, under HIGH
    r.setAim(HIGH.x, HIGH.y);
    r.input.press('jump');
    r.input.release('jump'); // buffered: no coyote time in mid-air
    r.step();
    r.input.press('grapple');
    r.step();
    expect(r.player.state).toBe('swinging');
    r.input.press('down'); // reel out until the feet touch the swamp
    for (let i = 0; i < 3 && r.player.body.supportId !== GROUND_ID; i++) r.step();
    expect(r.player.body.supportId).toBe(GROUND_ID);
    r.input.release('down');
    r.input.release('grapple');
    r.step();
    expect(r.player.state).toBe('grounded');
    r.step(); // still inside bufferTime of the old press
    expect(r.player.body.vel.y).toBeGreaterThanOrEqual(0);
  });
});

/** Steps a dash lasts once started. */
function dashSteps(r: ReturnType<typeof rig>): number {
  return Math.ceil(r.physics.dash.duration / DT - 1e-9);
}

function withEvents(options: RigOptions = {}) {
  const events = new EventBus<GameEvents>();
  const log: { type: keyof GameEvents; payload: unknown }[] = [];
  for (const type of ['dash:start', 'dash:impact', 'dash:denied', 'energy:refill', 'player:land'] as const) {
    events.on(type, (payload) => log.push({ type, payload }));
  }
  const r = rig({ ...options, events });
  const seen = (type: keyof GameEvents) => log.filter((e) => e.type === type).map((e) => e.payload);
  return { r, seen };
}

describe('PlayerEntity dashing', () => {
  it('dashes the held way at dash.speed with no gravity, then keeps exitSpeedScale of it', () => {
    const r = rig();
    r.player.spawn(-1500, -3000);
    r.input.press('right');
    r.input.press('dash');
    r.step();
    expect(r.player.state).toBe('dashing');
    expect(r.player.body.vel).toEqual({ x: r.physics.dash.speed, y: 0 });
    r.step(dashSteps(r) - 1);
    expect(r.player.state).toBe('dashing');
    expect(r.player.body.vel.y).toBe(0);
    r.step();
    expect(r.player.state).toBe('airborne');
    expect(r.player.body.vel.x).toBeCloseTo(r.physics.dash.speed * r.physics.dash.exitSpeedScale, 6);
  });

  it('normalizes a diagonal dash', () => {
    const r = rig();
    r.player.spawn(-1500, -3000);
    r.input.press('right');
    r.input.press('up');
    r.input.press('dash');
    r.step();
    const s = r.physics.dash.speed * Math.SQRT1_2;
    expect(r.player.body.vel.x).toBeCloseTo(s, 9);
    expect(r.player.body.vel.y).toBeCloseTo(-s, 9);
  });

  it('dashes toward the cursor when no direction is held', () => {
    const r = rig();
    r.player.spawn(0, -3000);
    const { x, y } = r.player.body.pos;
    r.input.setPointer(1, 1); // the pointer has moved, so the cursor counts
    r.setAim(x + 300, y - 400);
    r.input.press('dash');
    r.step();
    expect(r.player.body.vel.x).toBeCloseTo(r.physics.dash.speed * 0.6, 9);
    expect(r.player.body.vel.y).toBeCloseTo(-r.physics.dash.speed * 0.8, 9);
  });

  it('does not dash on the ground or while swinging', () => {
    const r = rig({ anchors: [PIVOT] });
    r.player.spawn(0, 0);
    r.input.press('dash');
    r.step();
    expect(r.player.state).toBe('grounded');
    r.input.release('dash');
    startSwing(r);
    r.input.press('dash');
    r.step();
    expect(r.player.state).toBe('swinging');
    expect(r.player.energy.value).toBe(r.physics.energy.max);
  });

  it('spends dashCost and holds a press made during the cooldown until it ends', () => {
    const r = rig({ tweak: (p) => (p.dash.airDashes = 2) });
    r.player.spawn(-1500, -6000);
    r.input.press('dash');
    r.step();
    r.input.release('dash');
    expect(r.player.energy.value).toBe(r.physics.energy.max - r.physics.energy.dashCost);
    r.step(dashSteps(r));
    expect(r.player.state).toBe('airborne');
    while (r.player.energy.cooldown > 0.05) r.step();
    r.input.press('dash');
    r.step();
    expect(r.player.state).toBe('airborne'); // still cooling down: the press waits in the buffer
    r.step(4);
    expect(r.player.state).toBe('dashing');
  });

  it('refuses to dash without enough energy and says so', () => {
    const { r, seen } = withEvents({
      tweak: (p) => {
        p.energy.dashCost = 60;
        p.dash.airDashes = 2;
      },
    });
    r.player.spawn(-1500, -6000);
    r.input.press('dash');
    r.step();
    r.input.release('dash');
    r.step(dashSteps(r));
    while (r.player.energy.cooldown > 0) r.step();
    r.input.press('dash');
    r.step(3);
    expect(r.player.state).toBe('airborne');
    expect(seen('dash:denied')).toHaveLength(1);
  });

  it('refills energy on landing and reports the landing speed', () => {
    const { r, seen } = withEvents();
    r.player.spawn(0, -400);
    r.player.energy.spendDash(0);
    r.step(60);
    expect(r.player.state).toBe('grounded');
    expect(r.player.energy.value).toBe(r.physics.energy.max);
    expect(seen('energy:refill')).toContainEqual({ amount: r.physics.energy.dashCost, source: 'land' });
    const [land] = seen('player:land') as { speed: number }[];
    expect(land!.speed).toBeGreaterThan(500);
  });

  it('pays the thermal entry bonus when it rides into a thermal', () => {
    const COLUMN: WindSampler = {
      sample: (_x, _y, _t, out = { x: 0, y: 0 }) => ((out.x = out.y = 0), out),
      thermalLift: (x) => (x > 0 ? 400 : 0),
    };
    const { r, seen } = withEvents({ wind: COLUMN });
    r.player.spawn(-30, -3000);
    r.player.energy.spendDash(0);
    r.player.energy.spendDash(0);
    r.player.body.vel.x = 600;
    r.step(10);
    expect(seen('energy:refill')).toContainEqual({ amount: r.physics.energy.thermalEntryRefill, source: 'thermal' });
    expect(r.player.energy.value).toBeGreaterThan(r.physics.energy.thermalEntryRefill);
  });

  it('can hook an anchor in the middle of a dash', () => {
    const r = rig({ anchors: [PIVOT] });
    r.player.spawn(-300, -900);
    r.input.press('right');
    r.input.press('dash');
    r.step(3);
    expect(r.player.state).toBe('dashing');
    r.setAim(PIVOT.x, PIVOT.y);
    r.input.press('grapple');
    r.step();
    expect(r.player.state).toBe('swinging');
  });

  it('lands and reports an impact when a dash hits a branch', () => {
    const { r, seen } = withEvents();
    r.player.spawn(250, -450); // 140 px above LEDGE: about 7 dash steps after the wind-up
    r.input.press('down');
    r.input.press('dash');
    r.step();
    r.input.release('down'); // still holding down on a branch would drop through it
    r.step(9);
    expect(r.player.state).toBe('grounded');
    expect(r.player.feetY).toBeCloseTo(-310, 9);
    expect(seen('dash:impact')).toHaveLength(1);
  });

  it('announces the dash with its direction', () => {
    const { r, seen } = withEvents();
    r.player.spawn(-1500, -3000);
    r.input.press('left');
    r.input.press('dash');
    r.step();
    expect(seen('dash:start')).toEqual([{ x: r.player.body.pos.x, y: r.player.body.pos.y, dirX: -1, dirY: 0 }]);
  });

  it('can dash out of a glide', () => {
    const r = rig();
    startGlide(r, -1500);
    r.input.press('right');
    r.input.press('dash');
    r.step();
    expect(r.player.state).toBe('dashing');
  });

  it('starts full again after a respawn', () => {
    const r = rig();
    r.player.energy.spendDash(5);
    r.player.spawn(0, 0);
    expect(r.player.energy.value).toBe(r.physics.energy.max);
    expect(r.player.energy.cooldown).toBe(0);
  });
});

describe('PlayerEntity dashing, review rules', () => {
  it('allows airDashes dashes per air stint, refreshed by landing or hooking a vine', () => {
    const { r, seen } = withEvents({ anchors: [PIVOT] });
    r.player.spawn(-300, -900);
    r.input.press('dash');
    r.step();
    r.input.release('dash');
    expect(r.player.state).toBe('dashing');
    r.step(dashSteps(r));
    while (r.player.energy.cooldown > 0) r.step();
    r.input.press('dash');
    r.step();
    r.input.release('dash');
    expect(r.player.state).toBe('airborne'); // no air dash left
    expect(seen('dash:denied')).toHaveLength(1);
    r.setAim(PIVOT.x, PIVOT.y);
    r.input.press('grapple');
    r.step();
    expect(r.player.state).toBe('swinging');
    r.input.release('grapple');
    r.step();
    r.input.press('dash');
    r.step();
    expect(r.player.state).toBe('dashing'); // the vine refreshed it
  });

  it('gives one more air dash per stint once double dash is unlocked (extraAirDashes)', () => {
    const { r, seen } = withEvents();
    r.player.extraAirDashes = 1;
    r.player.spawn(-300, -900);
    for (let i = 0; i < 2; i++) {
      r.input.press('dash');
      r.step();
      r.input.release('dash');
      expect(r.player.state).toBe('dashing');
      r.step(dashSteps(r));
      while (r.player.energy.cooldown > 0) r.step();
    }
    expect(seen('dash:start')).toHaveLength(2);
    expect(seen('dash:denied')).toHaveLength(0);
  });

  it('applies a double dash unlocked in mid-air at once, and a removed one too', () => {
    const { r, seen } = withEvents();
    r.player.spawn(-300, -900); // airborne, 1 dash left
    r.player.extraAirDashes = 1; // unlocked by an air seed: 2 now
    for (let i = 0; i < 2; i++) {
      r.input.press('dash');
      r.step();
      r.input.release('dash');
      r.step(dashSteps(r));
      while (r.player.energy.cooldown > 0) r.step();
    }
    expect(seen('dash:start')).toHaveLength(2);
    r.player.energy.reset();
    r.player.extraAirDashes = 0;
    r.input.press('dash');
    r.step();
    expect(seen('dash:start')).toHaveLength(2); // none left
  });

  it('starts a fresh climb with only the base dashes after extraAirDashes is cleared', () => {
    const { r, seen } = withEvents();
    r.player.extraAirDashes = 1;
    r.player.spawn(-300, -900);
    r.player.extraAirDashes = 0; // a new climb clears the unlock after respawning
    for (let i = 0; i < 2; i++) {
      r.input.press('dash');
      r.step();
      r.input.release('dash');
      r.step(dashSteps(r));
      while (r.player.energy.cooldown > 0) r.step();
    }
    expect(seen('dash:start')).toHaveLength(1);
  });

  it('keeps only exitSpeedScale of the dash when it is cancelled into a swing', () => {
    const r = rig({ anchors: [PIVOT] });
    r.player.spawn(-300, -900);
    r.input.press('right');
    r.input.press('dash');
    r.step(3);
    r.setAim(PIVOT.x, PIVOT.y);
    r.input.press('grapple');
    r.step();
    expect(r.player.state).toBe('swinging');
    const speed = Math.hypot(r.player.body.vel.x, r.player.body.vel.y);
    expect(speed).toBeLessThan(r.physics.dash.speed * r.physics.dash.exitSpeedScale + 50);
  });

  it('ends a dash early at the edge of the swamp', () => {
    const r = rig();
    r.player.spawn(1980, -3000);
    r.input.press('right');
    r.input.press('dash');
    r.step(3);
    expect(r.player.state).toBe('airborne');
  });

  it('dashes the way it faces when the pointer never moved or sits on the player', () => {
    const r = rig();
    r.player.spawn(0, -3000);
    r.player.body.facing = -1;
    r.setAim(500, -3500); // ignored: the pointer has not moved
    r.input.press('dash');
    r.step();
    expect(r.player.body.vel).toEqual({ x: -r.physics.dash.speed, y: 0 });
  });

  it('faces the way it dashes', () => {
    const r = rig();
    r.player.spawn(0, -3000);
    r.player.body.facing = 1;
    r.input.setPointer(1, 1);
    r.setAim(r.player.body.pos.x - 400, r.player.body.pos.y); // cursor to the left, no keys held
    r.input.press('dash');
    r.step();
    expect(r.player.body.facing).toBe(-1);
  });

  it('forgets a dash pressed on the ground', () => {
    const r = rig();
    r.player.spawn(0, 0);
    r.input.press('dash');
    r.step();
    r.input.press('jump');
    r.step(2);
    expect(r.player.state).toBe('airborne');
  });

  it('does not report a landing or refill on respawn or when letting go of the vine on the swamp', () => {
    const { r, seen } = withEvents({ anchors: [HIGH] });
    r.player.energy.spendDash(0);
    r.player.spawn(0, 0);
    r.setAim(HIGH.x, HIGH.y);
    r.input.press('grapple');
    r.step(3);
    r.input.release('grapple');
    r.step(2);
    expect(r.player.state).toBe('grounded');
    expect(seen('player:land')).toHaveLength(0);
    expect(seen('energy:refill')).toHaveLength(0);
  });

  it('reports a dash landing as an impact, not also as a plain landing', () => {
    const { r, seen } = withEvents();
    r.player.spawn(250, -450); // 140 px above LEDGE: about 7 dash steps after the wind-up
    r.input.press('down');
    r.input.press('dash');
    r.step();
    r.input.release('down'); // still holding down on a branch would drop through it
    r.step(9);
    expect(seen('dash:impact')).toHaveLength(1);
    expect(seen('player:land')).toHaveLength(0);
  });
});

describe('PlayerEntity dashing, code review fixes', () => {
  it('keeps only exitSpeedScale of a dash that lands', () => {
    const r = rig();
    r.player.spawn(-1500, -60);
    r.input.press('right');
    r.input.press('down');
    r.input.press('dash');
    r.step();
    r.input.release('down');
    r.input.release('right');
    for (let i = 0; i < 10 && r.player.state === 'dashing'; i++) r.step();
    expect(r.player.state).toBe('grounded');
    const d = r.physics.dash;
    expect(Math.abs(r.player.body.vel.x)).toBeLessThanOrEqual(d.speed * Math.SQRT1_2 * d.exitSpeedScale + 1);
  });

  it('passes through a branch on a level dash', () => {
    const r = rig();
    r.player.spawn(40, -305); // feet just below LEDGE's top (-310), left of it
    r.input.press('right');
    r.input.press('dash');
    r.step(7); // the wind-up step plus 6 moving steps (~115 px)
    expect(r.player.state).toBe('dashing');
    expect(r.player.body.pos.x).toBeGreaterThan(150);
  });

  it('dashes the way it faces when the cursor sits on the player', () => {
    const r = rig();
    r.player.spawn(0, -3000);
    r.player.body.facing = -1;
    r.input.setPointer(5, 5);
    r.setAim(r.player.body.pos.x + 3, r.player.body.pos.y);
    r.input.press('dash');
    r.step();
    expect(r.player.body.vel).toEqual({ x: -r.physics.dash.speed, y: 0 });
  });

  it('gets its air dash back on landing', () => {
    const r = rig();
    r.player.spawn(-1500, -200);
    r.input.press('dash');
    r.step();
    r.input.release('dash');
    for (let i = 0; i < 120 && r.player.state !== 'grounded'; i++) r.step();
    while (r.player.energy.cooldown > 0) r.step();
    r.input.press('jump');
    r.step(3);
    r.input.press('dash');
    r.step();
    expect(r.player.state).toBe('dashing');
  });
});

describe('PlayerEntity footing', () => {
  it('slides much further on a slippery (low grip) surface', () => {
    const slide = (grip: number) => {
      const r = rig();
      r.player.spawn(0, 0);
      r.player.grip = grip;
      r.input.press('right');
      r.step(90);
      r.input.release('right');
      const x0 = r.player.body.pos.x;
      r.step(90);
      return r.player.body.pos.x - x0;
    };
    expect(slide(0.35)).toBeGreaterThan(slide(1) * 2);
  });
});

describe('PlayerEntity lightning knockback', () => {
  const STUN = 0.35;
  const stunSteps = Math.round(STUN / DT);

  it('flings a grounded player up and away', () => {
    const r = rig();
    r.player.spawn(0, 0);
    expect(r.player.state).toBe('grounded');
    r.player.knockback(520, -380, STUN);
    expect(r.player.state).toBe('airborne');
    expect(r.player.body.vel).toEqual({ x: 520, y: -380 });
    r.step();
    expect(r.player.state).toBe('airborne');
    expect(r.player.body.pos.x).toBeGreaterThan(0);
    expect(r.player.feetY).toBeLessThan(0);
  });

  it('knocks a swinging player off the vine', () => {
    const r = rig({ anchors: [HIGH] });
    r.player.spawn(0, 0);
    r.step();
    r.setAim(10, -390);
    r.input.press('grapple');
    r.step();
    expect(r.player.state).toBe('swinging');
    r.player.knockback(-520, -380, STUN);
    expect(r.player.state).toBe('airborne');
    expect(r.player.anchor).toBeNull();
    r.step(5);
    expect(r.player.state).toBe('airborne'); // grapple still held, but stunned: no re-hook
  });

  it('cuts a dash short at the given speed (not the dash exit speed)', () => {
    const r = rig();
    r.player.spawn(-1500, -3000);
    r.input.press('right');
    r.input.press('dash');
    r.step();
    expect(r.player.state).toBe('dashing');
    r.player.knockback(-300, -200, STUN);
    expect(r.player.state).toBe('airborne');
    expect(r.player.body.vel).toEqual({ x: -300, y: -200 });
  });

  it('folds the glider', () => {
    const r = rig();
    r.player.spawn(-1500, -3000);
    r.input.press('jump');
    r.step(30);
    expect(r.player.state).toBe('gliding');
    r.player.knockback(300, -200, STUN);
    expect(r.player.state).toBe('airborne');
    r.step(stunSteps - 1);
    expect(r.player.state).toBe('airborne'); // jump still held, but no glider while stunned
  });

  it('ignores the controls while stunned, then listens again', () => {
    const r = rig();
    r.player.spawn(-1500, -3000);
    r.player.knockback(0, 0, STUN);
    expect(r.player.stunned).toBe(true);
    r.input.press('right');
    r.step(stunSteps);
    expect(r.player.body.vel.x).toBe(0); // no air control
    expect(r.player.stunned).toBe(false);
    r.step(3);
    expect(r.player.body.vel.x).toBeGreaterThan(0);
  });

  it('shows no grapple target while stunned', () => {
    const r = rig({ anchors: [HIGH] });
    r.player.spawn(0, 0);
    r.setAim(10, -390);
    r.step();
    expect(r.player.aimTarget?.id).toBe(HIGH.id);
    r.player.knockback(0, -100, STUN);
    expect(r.player.aimTarget).toBeNull(); // at once: hitstop freezes the next steps
    r.step();
    expect(r.player.aimTarget).toBeNull();
  });

  it('is not left dropping through a branch by a knockback', () => {
    // A long drop-through window, still open when the throw brings the player back down.
    const r = rig({ tweak: (p) => (p.player.dropThroughTime = 2) });
    r.player.spawn(250, -310); // on LEDGE
    r.input.press('down');
    r.step();
    r.input.release('down');
    expect(r.player.state).toBe('airborne'); // dropping through LEDGE
    r.player.knockback(0, -400, STUN); // thrown back up over it
    r.step(60);
    expect(r.player.state).toBe('grounded');
    expect(r.player.feetY).toBeCloseTo(-310, 6); // landed on LEDGE, not the swamp
  });

  it('ends the stun on respawn', () => {
    const r = rig();
    r.player.spawn(0, 0);
    r.player.knockback(100, -100, STUN);
    r.player.spawn(0, 0);
    expect(r.player.stunned).toBe(false);
  });
});

describe('PlayerEntity special anchor hooks', () => {
  it('setAnchors swaps what can be hooked without respawning', () => {
    const r = rig({ anchors: [HIGH] });
    r.player.spawn(0, 0);
    r.setAim(10, -390);
    r.step();
    expect(r.player.aimTarget?.id).toBe(HIGH.id);
    const before = { ...r.player.body.pos };
    r.player.setAnchors([]);
    expect(r.player.aimTarget).toBeNull(); // no reticle on an anchor that is gone
    expect(r.player.body.pos).toEqual(before);
    r.input.press('grapple');
    r.step();
    expect(r.player.state).not.toBe('swinging');
  });

  it('dropVine lets go now, keeping the swing velocity', () => {
    const r = rig({ anchors: [PIVOT] });
    startSwing(r);
    r.step(10);
    const vel = { ...r.player.body.vel };
    r.player.dropVine();
    expect(r.player.state).toBe('airborne');
    expect(r.player.anchor).toBeNull();
    expect(r.player.body.vel).toEqual(vel);
    r.player.dropVine(); // not swinging: nothing happens
    expect(r.player.state).toBe('airborne');
  });

  it('refreshAirDashes gives back the air dashes of an air stint', () => {
    const r = rig();
    r.player.spawn(0, -800);
    r.input.press('dash');
    r.step(2);
    expect(r.player.state).toBe('dashing');
    r.step(30);
    r.player.refreshAirDashes();
    r.player.energy.reset();
    r.input.release('dash');
    r.step();
    r.input.press('dash');
    r.step(2);
    expect(r.player.state).toBe('dashing');
  });
});
