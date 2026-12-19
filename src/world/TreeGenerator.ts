/**
 * Procedural greatwood: a tapering, swaying trunk with branches whose tips (and mid
 * points on long branches) are grapple anchors.
 *
 * Pure data, no rendering: the same output will feed TreeRenderer now and
 * CollisionSystem / the grapple later. Coordinates are world pixels with Pixi's
 * y-down convention; altitude = groundY - y.
 */
import type { BranchConfig, TrunkConfig, WorldConfig } from '../config';
import { DEG_TO_RAD, TAU, clamp, lerp } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';

export interface Vec2 {
  x: number;
  y: number;
}

export interface TrunkSample {
  altitude: number;
  x: number;
  y: number;
  halfWidth: number;
}

export type AnchorKind = 'tip' | 'mid';

export interface Anchor {
  id: number;
  branchId: number;
  kind: AnchorKind;
  x: number;
  y: number;
}

export interface Branch {
  id: number;
  /** -1 grows to the left of the trunk, 1 to the right. */
  side: -1 | 1;
  /** Altitude where the branch leaves the trunk. */
  altitude: number;
  /** Straight-line distance from base to tip. */
  length: number;
  /** Centre line from base (inside the trunk) to tip. */
  points: Vec2[];
  /** Full width at each point. */
  widths: number[];
  anchorIds: number[];
}

export interface TreeData {
  seed: number;
  groundY: number;
  height: number;
  trunk: TrunkSample[];
  branches: Branch[];
  anchors: Anchor[];
}

export type TreeGenConfig = Pick<WorldConfig, 'seed' | 'groundY' | 'trunk' | 'branches'>;

// Safety floors against degenerate DevPanel values, not tuning parameters.
const MIN_SAMPLE_SPACING = 4;
const MIN_BRANCH_STEP = 20;
const MAX_SPACING_JITTER = 0.95;
const CLEARANCE_GROWTH = 1.2;
const MAX_CLEARANCE_ATTEMPTS = 8;

interface TrunkProfile {
  height: number;
  at(altitude: number): { x: number; halfWidth: number };
}

export function generateTree(cfg: TreeGenConfig): TreeData {
  const rng = new SeededRandom(cfg.seed);
  const profile = createTrunkProfile(cfg.trunk, rng);
  const trunk = sampleTrunk(profile, cfg.trunk.sampleSpacing, cfg.groundY);
  const { branches, anchors } = growBranches(cfg.branches, profile, cfg.groundY, rng);
  return { seed: cfg.seed, groundY: cfg.groundY, height: profile.height, trunk, branches, anchors };
}

/** Trunk centre x and half-width at an altitude, interpolated from the samples. */
export function trunkAt(tree: Pick<TreeData, 'trunk'>, altitude: number): { x: number; halfWidth: number } {
  const s = tree.trunk;
  const first = s[0];
  const last = s[s.length - 1];
  if (!first || !last) throw new Error('trunkAt: tree has no trunk samples');
  if (altitude <= first.altitude) return { x: first.x, halfWidth: first.halfWidth };
  if (altitude >= last.altitude) return { x: last.x, halfWidth: last.halfWidth };

  let lo = 0;
  let hi = s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid]!.altitude <= altitude) lo = mid;
    else hi = mid;
  }
  const a = s[lo]!;
  const b = s[hi]!;
  const t = (altitude - a.altitude) / (b.altitude - a.altitude);
  return { x: lerp(a.x, b.x, t), halfWidth: lerp(a.halfWidth, b.halfWidth, t) };
}

function createTrunkProfile(t: TrunkConfig, rng: SeededRandom): TrunkProfile {
  const height = Math.max(t.height, 1);
  const swayPhase = rng.range(0, TAU);
  const wobblePhase = rng.range(0, TAU);
  const swayK = TAU / Math.max(t.swayWavelength, 1);
  const wobbleK = TAU / Math.max(t.wobbleWavelength, 1);
  const flareHeight = Math.max(t.rootFlareHeight, 1);

  const wave = (a: number) =>
    t.swayAmplitude * Math.sin(swayK * a + swayPhase) + t.wobbleAmplitude * Math.sin(wobbleK * a + wobblePhase);
  const rootOffset = wave(0);

  return {
    height,
    at(altitude) {
      const a = clamp(altitude, 0, height);
      const taper = lerp(t.baseHalfWidth, t.topHalfWidth, a / height);
      const flare = t.rootFlare * Math.exp(-a / flareHeight);
      return { x: wave(a) - rootOffset, halfWidth: Math.max(taper + flare, 1) };
    },
  };
}

function sampleTrunk(profile: TrunkProfile, sampleSpacing: number, groundY: number): TrunkSample[] {
  const spacing = Math.max(sampleSpacing, MIN_SAMPLE_SPACING);
  const count = Math.ceil(profile.height / spacing);
  const samples: TrunkSample[] = [];
  const push = (altitude: number) => {
    const { x, halfWidth } = profile.at(altitude);
    samples.push({ altitude, x, y: groundY - altitude, halfWidth });
  };
  for (let i = 0; i < count; i++) push(i * spacing);
  push(profile.height);
  return samples;
}

function growBranches(
  b: BranchConfig,
  profile: TrunkProfile,
  groundY: number,
  rng: SeededRandom,
): { branches: Branch[]; anchors: Anchor[] } {
  const branches: Branch[] = [];
  const anchors: Anchor[] = [];

  const minLength = Math.max(Math.min(b.minLength, b.maxLength), 1);
  const maxLength = Math.max(b.minLength, b.maxLength, 1);
  const minAngle = Math.min(b.minAngleDeg, b.maxAngleDeg) * DEG_TO_RAD;
  const maxAngle = Math.max(b.minAngleDeg, b.maxAngleDeg) * DEG_TO_RAD;
  const jitter = clamp(b.spacingJitter, 0, MAX_SPACING_JITTER);
  const segments = Math.max(1, Math.round(b.segments));
  const topAltitude = profile.height - b.topMargin;

  let side: -1 | 1 = rng.chance(0.5) ? 1 : -1;
  let altitude = b.startAltitude;

  while (altitude <= topAltitude) {
    // Draw every random number up front so a rejected branch does not shift the rest of the tree.
    const angle = rng.range(minAngle, maxAngle);
    const bend = rng.range(-1, 1) * b.curvature;
    const lengthRoll = rng.range(minLength, maxLength);

    const shape = shapeBranch(b, profile, groundY, { altitude, side, angle, bend, lengthRoll, segments });
    if (shape) {
      const id = branches.length;
      const anchorIds: number[] = [];
      for (const [kind, p] of shape.anchorPoints) {
        const anchor: Anchor = { id: anchors.length, branchId: id, kind, x: p.x, y: p.y };
        anchors.push(anchor);
        anchorIds.push(anchor.id);
      }
      branches.push({ id, side, altitude, length: shape.length, points: shape.points, widths: shape.widths, anchorIds });
    }

    altitude += Math.max(b.spacing * (1 + rng.range(-jitter, jitter)), MIN_BRANCH_STEP);
    if (!rng.chance(b.sameSideChance)) side = side === 1 ? -1 : 1;
  }

  return { branches, anchors };
}

interface BranchRoll {
  altitude: number;
  side: -1 | 1;
  angle: number;
  bend: number;
  lengthRoll: number;
  segments: number;
}

interface BranchShape {
  length: number;
  points: Vec2[];
  widths: number[];
  anchorPoints: [AnchorKind, Vec2][];
}

/** Geometry for one branch, or null when it cannot clear the trunk or would dip into the swamp. */
function shapeBranch(b: BranchConfig, profile: TrunkProfile, groundY: number, roll: BranchRoll): BranchShape | null {
  const { altitude, side, angle, bend, segments } = roll;
  let length = roll.lengthRoll * lerp(1, b.topLengthScale, altitude / profile.height);

  const trunkHere = profile.at(altitude);
  const base: Vec2 = { x: trunkHere.x + side * trunkHere.halfWidth * b.embedRatio, y: groundY - altitude };
  const dirX = side * Math.cos(angle);
  const dirY = -Math.sin(angle);
  const tipFor = (len: number): Vec2 => ({ x: base.x + dirX * len, y: base.y + dirY * len });
  const clearanceOf = (p: Vec2) => {
    const atP = profile.at(groundY - p.y);
    return side * (p.x - atP.x) - atP.halfWidth;
  };

  // The trunk sways, so a short branch can end up hugging the trunk at its tip's altitude.
  let tip = tipFor(length);
  for (let i = 0; i < MAX_CLEARANCE_ATTEMPTS && clearanceOf(tip) < b.minTipClearance; i++) {
    length *= CLEARANCE_GROWTH;
    tip = tipFor(length);
  }
  if (clearanceOf(tip) < b.minTipClearance) return null;

  // Quadratic Bezier with a vertical bend: x stays monotonic, so the branch never folds back.
  const control: Vec2 = { x: (base.x + tip.x) / 2, y: (base.y + tip.y) / 2 + bend * length };
  const curve = (t: number): Vec2 => quadraticBezier(base, control, tip, t);
  const points: Vec2[] = [];
  const widths: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    points.push(curve(t));
    widths.push(Math.max(lerp(b.baseThickness, b.tipThickness, t), 1));
  }
  if (points.some((p) => p.y > groundY)) return null;

  const anchorPoints: [AnchorKind, Vec2][] = [];
  if (length >= b.midAnchorMinLength) {
    const mid = curve(clamp(b.midAnchorT, 0, 1));
    if (clearanceOf(mid) >= b.minTipClearance) anchorPoints.push(['mid', mid]);
  }
  anchorPoints.push(['tip', tip]);

  return { length, points, widths, anchorPoints };
}

function quadraticBezier(p0: Vec2, p1: Vec2, p2: Vec2, t: number): Vec2 {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}
