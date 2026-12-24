/**
 * Procedural greatwood: a tapering, swaying trunk with branches whose tips (and mid
 * points on long branches) are grapple anchors, in one of three archetypes
 * (world.config.json `archetypes`, all with the same keys; 0 turns a feature off):
 * - banyan 古榕: thick trunk, long flat branches, two-layer canopy clumps, and aerial roots, some
 *   strong enough to hook (`rootHolds`): a second set of holds under the branches;
 * - spiralFir 螺旋千尋杉: thin S-swaying trunk, short alternating branches whose anchors sit
 *   `anchorReach` past the tips (wide swings), needle tiers up the trunk, and branches
 *   that grow long and short in turns round the trunk (`helixPitch`), so the way up spirals;
 * - windHollow 風洞巨木: a dense short side and a sparse long side, glowing hollows mid-trunk with
 *   a ledge to rest on (`ledgeCount`), and a steady wind across the trunk (`crosswind`).
 * Branches grow on each side in their own slots (spacing x side scale), so the two sides can
 * keep different rhythms. Decor comes from its own random stream, so it never moves branches.
 *
 * Pure data, no rendering: TreeRenderer, CollisionSystem and the grapple read the output.
 * Coordinates are world pixels with Pixi's y-down convention; altitude = groundY - y.
 */
import type { ArchetypeConfig, ArchetypeId, BranchConfig, DecorConfig, TerrainConfig, TrunkConfig, WorldConfig } from '../config';
import type { Updraft } from '../physics/WindField';
import { DEG_TO_RAD, TAU, clamp, lerp, type Vec2 } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';

export type { Vec2 };

export interface TrunkSample {
  altitude: number;
  x: number;
  y: number;
  halfWidth: number;
}

/** root: at the end of an aerial root. */
export type AnchorKind = 'tip' | 'mid' | 'root';

/** Times the branch spacing at an altitude: higher up, the holds are further apart (Difficulty). */
export type SpacingAt = (altitude: number) => number;

export interface Anchor {
  id: number;
  branchId: number;
  kind: AnchorKind;
  x: number;
  y: number;
}

/**
 * limb: grows out of the trunk and up; droop: grows out and down (a lower ledge);
 * crossbar: one long limb across the front of the trunk, reaching past both sides,
 * walkable all the way over (its "base" is its left end, so side is 1).
 */
export type BranchKind = 'limb' | 'droop' | 'crossbar';

export interface Branch {
  id: number;
  kind: BranchKind;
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

/** A root hanging from the underside of a branch at (x, y), `length` px down. */
export interface AerialRoot {
  branchId: number;
  x: number;
  y: number;
  length: number;
}

/** A leafy clump above a branch: layer 0 is the far, bigger one; layer 1 the near one. */
export interface CanopyClump {
  branchId: number;
  x: number;
  y: number;
  radius: number;
  layer: 0 | 1;
}

/** A needle triangle: base centred at (x, y), apex `height` px above it. */
export interface NeedleTier {
  x: number;
  y: number;
  halfWidth: number;
  height: number;
}

/** A hollow in the trunk face: an ellipse centred at (x, y). */
export interface Hollow {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

/** Archetype decoration; empty lists where the archetype has the feature off. */
export interface TreeDecor {
  roots: AerialRoot[];
  canopy: CanopyClump[];
  tiers: NeedleTier[];
  hollows: Hollow[];
  /** 0..1: how far the bark and branches are tinted toward render.treeDecor.barkTintColor. */
  barkTint: number;
}

/** An open band of altitude with nothing to stand on or hook but the decks at its edges. */
export interface Gap {
  from: number;
  to: number;
}

/** The climbing terrain beyond the branches: open gaps and the steady updraft through each. */
export interface TreeTerrain {
  gaps: Gap[];
  /** One per gap, in the same order; WindField adds them as steady columns. */
  updrafts: Updraft[];
}

export interface TreeData {
  seed: number;
  archetype: ArchetypeId;
  groundY: number;
  height: number;
  trunk: TrunkSample[];
  branches: Branch[];
  anchors: Anchor[];
  decor: TreeDecor;
  terrain: TreeTerrain;
}

export type TreeGenConfig = Pick<WorldConfig, 'seed' | 'groundY' | 'archetype' | 'archetypes'>;

// Safety floors against degenerate DevPanel values, not tuning parameters.
const MIN_SAMPLE_SPACING = 4;
const MIN_BRANCH_STEP = 20;
const MAX_SPACING_JITTER = 0.95;
const CLEARANCE_GROWTH = 1.2;
const MAX_CLEARANCE_ATTEMPTS = 8;
const MIN_TIER_SPACING = 40;
/** Decorrelates the decor stream from the trunk and branch stream. */
const DECOR_SEED_SALT = 0xdec0;
/** Decorrelates the hookable roots and the ledges, so that they never move anything else. */
const HOLD_SEED_SALT = 0x401e;
/** Px a ledge keeps from any crossbar and from the edge of a gap. */
const LEDGE_CLEARANCE = 150;
/** Where along a branch its hookable roots hang. */
const HOLD_SPAN: readonly [number, number] = [0.3, 0.85];
/** Decorrelates the terrain stream (gaps, droops, crossbars, updrafts). */
const TERRAIN_SEED_SALT = 0x7e44a;
// Terrain shape constants (proportions, not tuning knobs).
const GAP_SLOT_SPREAD: readonly [number, number] = [0.25, 0.75]; // where in its slot a gap may sit
const CROSSBAR_REACH_SPREAD: readonly [number, number] = [0.85, 1]; // share of crossbarReach per end
const CROSSBAR_SEGMENTS = 12;
const CROSSBAR_END_WIDTH = 0.45; // end thickness as a share of the middle's
const CROSSBAR_MID_ANCHORS: readonly number[] = [0.25, 0.75]; // along the bar, besides both ends
// Shape constants of the decor (proportions, not tuning knobs).
const ROOT_SPAN: readonly [number, number] = [0.25, 0.92]; // where along a branch roots hang
const CANOPY_T = 0.6; // canopy clump centre, along the branch
const CANOPY_BACK_SHIFT = 0.22; // the far clump sits this share of the branch toward the trunk
const HOLLOW_SLOT_JITTER = 0.3;
const HOLLOW_OVER_LEDGE = 0.45; // centre of a hollow over its ledge, in hollow heights
const HOLLOW_OFFSET = 0.4; // share of the free trunk width a hollow may sit off-centre
const TIER_TWIST_STEP = 1.3; // radians per tier: the needle tiers wind round the trunk

interface TrunkProfile {
  height: number;
  at(altitude: number): { x: number; halfWidth: number };
}

/** The configured archetype's id, or the first one when it is unknown. */
export function archetypeIdOf(cfg: Pick<WorldConfig, 'archetype' | 'archetypes'>): ArchetypeId {
  const ids = Object.keys(cfg.archetypes) as ArchetypeId[];
  return (ids as string[]).includes(cfg.archetype) ? (cfg.archetype as ArchetypeId) : ids[0]!;
}

/** The configured archetype's settings (the first archetype's when the id is unknown). */
export function archetypeOf(cfg: Pick<WorldConfig, 'archetype' | 'archetypes'>): ArchetypeConfig {
  return cfg.archetypes[archetypeIdOf(cfg)];
}

/** The archetype after `current`, wrapping round (N on the results screen). */
export function nextArchetype(cfg: Pick<WorldConfig, 'archetypes'>, current: string): ArchetypeId {
  const ids = Object.keys(cfg.archetypes) as ArchetypeId[];
  return ids[((ids as string[]).indexOf(current) + 1) % ids.length]!;
}

export function generateTree(cfg: TreeGenConfig, spacingAt?: SpacingAt): TreeData {
  const archetype = archetypeIdOf(cfg);
  const arch = cfg.archetypes[archetype];
  const rng = new SeededRandom(cfg.seed);
  const profile = createTrunkProfile(arch.trunk, rng);
  const trunk = sampleTrunk(profile, arch.trunk.sampleSpacing, cfg.groundY);
  // Terrain has its own stream: gaps, droops, crossbars and updrafts never move the limbs' rolls.
  const terrainRng = new SeededRandom(cfg.seed ^ TERRAIN_SEED_SALT);
  const gaps = placeGaps(arch.terrain, arch.branches, profile.height, terrainRng);
  const limbs = growLimbs(arch.branches, arch.terrain, gaps, profile, cfg.groundY, rng, terrainRng, spacingAt);
  const bars = layCrossbars(arch.branches, arch.terrain, gaps, profile, cfg.groundY, terrainRng);
  const holdRng = new SeededRandom(cfg.seed ^ HOLD_SEED_SALT);
  hangHolds(arch.terrain, limbs, gaps, cfg.groundY, holdRng);
  const ledges = layLedges(arch.terrain, arch.branches, gaps, bars, profile, cfg.groundY, holdRng);
  const { branches, anchors } = assemble([...limbs, ...bars, ...ledges]);
  const updrafts = raiseUpdrafts(arch.terrain, gaps, profile, terrainRng);
  const decor = growDecor(arch.decor, profile, branches, gaps, cfg.groundY, new SeededRandom(cfg.seed ^ DECOR_SEED_SALT), ledges.map((l) => l.altitude));
  for (const a of anchors) {
    if (a.kind !== 'root') continue;
    const top = undersideAt(branches[a.branchId]!, a.x);
    decor.roots.push({ branchId: a.branchId, x: a.x, y: top, length: a.y - top });
  }
  return { seed: cfg.seed, archetype, groundY: cfg.groundY, height: profile.height, trunk, branches, anchors, decor, terrain: { gaps, updrafts } };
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

/**
 * Open gaps: `gapCount` bands of `gapHeight`, one per equal slot of [gapFrom, gapTo] of the
 * height, each kept in the middle half of its slot so neighbouring gaps never touch.
 */
function placeGaps(t: TerrainConfig, b: BranchConfig, height: number, rng: SeededRandom): Gap[] {
  const count = Math.max(0, Math.round(t.gapCount));
  const gapHeight = Math.max(t.gapHeight, 0);
  if (count === 0 || gapHeight === 0) return [];
  // Inside the branch band, so every gap has room for its decks under and over it.
  const lo = Math.max(clamp(Math.min(t.gapFrom, t.gapTo), 0, 1) * height, b.startAltitude);
  const hi = Math.min(clamp(Math.max(t.gapFrom, t.gapTo), 0, 1) * height, height - b.topMargin);
  const slot = (hi - lo) / count;
  if (slot < gapHeight) return []; // no room for them (a short or edited tree): no gaps at all
  const gaps: Gap[] = [];
  for (let k = 0; k < count; k++) {
    const from = lo + k * slot + (slot - gapHeight) * rng.range(GAP_SLOT_SPREAD[0], GAP_SLOT_SPREAD[1]);
    gaps.push({ from, to: from + gapHeight });
  }
  return gaps;
}

/** True when an altitude is strictly inside any gap. */
function inGap(gaps: readonly Gap[], altitude: number): boolean {
  return gaps.some((g) => altitude > g.from && altitude < g.to);
}

/** A branch's geometry before ids are given out. */
interface Shaped extends BranchShape {
  kind: BranchKind;
  side: -1 | 1;
  altitude: number;
}

/** Ids by altitude: branches in order, anchors in branch order. */
function assemble(shapes: Shaped[]): { branches: Branch[]; anchors: Anchor[] } {
  const branches: Branch[] = [];
  const anchors: Anchor[] = [];
  shapes.sort((p, q) => p.altitude - q.altitude || p.side - q.side);
  for (const s of shapes) {
    const id = branches.length;
    const anchorIds: number[] = [];
    for (const [kind, p] of s.anchorPoints) {
      anchors.push({ id: anchors.length, branchId: id, kind, x: p.x, y: p.y });
      anchorIds.push(anchors.length - 1);
    }
    branches.push({ id, kind: s.kind, side: s.side, altitude: s.altitude, length: s.length, points: s.points, widths: s.widths, anchorIds });
  }
  return { branches, anchors };
}

/** Where a side's branches grow, bottom to top, and how far apart they are there. */
function branchSlots(start: number, offset: number, step: number, top: number, spacingAt?: SpacingAt): { at: number; step: number }[] {
  const slots: { at: number; step: number }[] = [];
  if (!spacingAt) {
    for (let i = 0; start + (i + offset) * step <= top; i++) slots.push({ at: start + (i + offset) * step, step });
    return slots;
  }
  const here = (altitude: number) => Math.max(step * spacingAt(altitude), MIN_BRANCH_STEP);
  for (let at = start + offset * here(start); at <= top; at += here(at)) slots.push({ at, step: here(at) });
  return slots;
}

/**
 * Limbs out of the trunk on each side, `droopChance` of them drooping, but never a side's
 * lowest `droopAfter`. None starts in a gap, and one that would reach into a gap (a point or
 * an anchor) is left out.
 */
function growLimbs(
  b: BranchConfig,
  t: TerrainConfig,
  gaps: readonly Gap[],
  profile: TrunkProfile,
  groundY: number,
  rng: SeededRandom,
  terrainRng: SeededRandom,
  spacingAt?: SpacingAt,
): Shaped[] {
  const out: Shaped[] = [];

  const minLength = Math.max(Math.min(b.minLength, b.maxLength), 1);
  const maxLength = Math.max(b.minLength, b.maxLength, 1);
  const minAngle = Math.min(b.minAngleDeg, b.maxAngleDeg) * DEG_TO_RAD;
  const maxAngle = Math.max(b.minAngleDeg, b.maxAngleDeg) * DEG_TO_RAD;
  const jitter = clamp(b.spacingJitter, 0, MAX_SPACING_JITTER);
  const segments = Math.max(1, Math.round(b.segments));
  const topAltitude = profile.height - b.topMargin;

  // Each side has its own slots, every `spacing x side scale` px; the right side starts
  // `sideOffset` of a slot higher, so equal scales alternate. Jitter moves a branch inside
  // its slot without pushing the rest along, so the two sides never drift out of step.
  const rolls: BranchRoll[] = [];
  for (const side of [-1, 1] as const) {
    const step = Math.max(b.spacing * (side < 0 ? b.leftSpacingScale : b.rightSpacingScale), MIN_BRANCH_STEP);
    const offset = side > 0 ? clamp(b.sideOffset, 0, 1) : 0;
    const lengthScale = Math.max(side < 0 ? b.leftLengthScale : b.rightLengthScale, 0);
    const slots = branchSlots(b.startAltitude, offset, step, topAltitude, spacingAt);
    slots.forEach(({ at, step: here }, i) => {
      // Draw every random number up front so a rejected branch does not shift the rest of the tree.
      const shift = rng.range(-jitter, jitter) / 2;
      const angle = rng.range(minAngle, maxAngle);
      const bend = rng.range(-1, 1) * b.curvature;
      const altitude = clamp(at + shift * here, b.startAltitude, topAltitude);
      // Long on one side while the other is short, and the other way round half a turn up.
      const helix = b.helixPitch > 0 ? 1 + side * clamp(b.helixDepth, 0, 0.9) * Math.sin((TAU * altitude) / b.helixPitch) : 1;
      const lengthRoll = rng.range(minLength, maxLength) * lengthScale * helix;
      // Droop rolls come from the terrain stream, drawn for every slot so one never shifts another.
      const top = i === slots.length - 1; // a side's last slot
      const droop = terrainRng.range(0, 1) < t.droopChance && !top;
      const droopAngle = terrainRng.range(Math.min(t.droopMinDeg, t.droopMaxDeg), Math.max(t.droopMinDeg, t.droopMaxDeg)) * DEG_TO_RAD;
      rolls.push({ altitude, side, angle: droop ? droopAngle : angle, riseAngle: angle, bend, lengthRoll, segments, droop });
    });
  }

  // Up the tree in order: a droop sits lower than its slot, so two in a row (one per side)
  // would leave a band with no rung on either side; the second grows up instead. So do the
  // lowest `droopAfter` of each side, the first rungs a climber sees from the swamp.
  rolls.sort((p, q) => p.altitude - q.altitude || p.side - q.side);
  let lastDroop = false;
  for (const wanted of rolls) {
    if (inGap(gaps, wanted.altitude)) continue;
    const rise = lastDroop || out.filter((s) => s.side === wanted.side).length < t.droopAfter;
    const roll: BranchRoll = wanted.droop && rise ? { ...wanted, droop: false, angle: wanted.riseAngle } : wanted;
    const shape = shapeBranch(b, profile, groundY, roll);
    if (!shape) continue;
    const reachesIn = [...shape.points, ...shape.anchorPoints.map(([, p]) => p)].some((p) => inGap(gaps, groundY - p.y));
    if (reachesIn) continue;
    out.push({ ...shape, kind: roll.droop ? 'droop' : 'limb', side: roll.side, altitude: roll.altitude });
    lastDroop = roll.droop;
  }
  return out;
}

/**
 * Crossbars: per gap, an approach bar `gapApproachDrop` under it (both side ladders meet it,
 * since limbs reaching into the gap are left out), a launch deck at its bottom edge and a
 * landing deck at its top edge; then `crossbarCount` more spread up the climb, moved just
 * above or below a gap they would cut into. Only within the branch band of the trunk.
 */
function layCrossbars(
  b: BranchConfig,
  t: TerrainConfig,
  gaps: readonly Gap[],
  profile: TrunkProfile,
  groundY: number,
  rng: SeededRandom,
): Shaped[] {
  const lo = b.startAltitude;
  const hi = profile.height - b.topMargin;
  const approach = Math.max(t.gapApproachDrop, 0);
  const arch = Math.max(t.crossbarArch, 0);
  // A bar at altitude a spans [a, a + arch]; it cuts into any gap it overlaps inside, but
  // a launch deck may arch into the gap it launches into.
  const overlaps = (a: number, g: Gap) => a < g.to && a + arch > g.from;
  const cutsInto = (a: number, own?: Gap) => gaps.some((g) => g !== own && overlaps(a, g));
  const out: Shaped[] = [];
  const lay = (altitude: number | null) => {
    // Draw both ends' reach every time so a moved or skipped bar never shifts the next one.
    const left = Math.max(t.crossbarReach, 0) * rng.range(CROSSBAR_REACH_SPREAD[0], CROSSBAR_REACH_SPREAD[1]);
    const right = Math.max(t.crossbarReach, 0) * rng.range(CROSSBAR_REACH_SPREAD[0], CROSSBAR_REACH_SPREAD[1]);
    if (altitude === null || altitude < lo || altitude > hi) return;
    out.push({ ...shapeCrossbar(t, profile.at(altitude), groundY, altitude, left, right), kind: 'crossbar', side: 1, altitude });
  };
  for (const g of gaps) {
    if (approach > 0) lay(cutsInto(g.from - approach) ? null : g.from - approach);
    lay(cutsInto(g.from, g) ? null : g.from);
    lay(cutsInto(g.to) ? null : g.to);
  }
  const extra = Math.max(0, Math.round(t.crossbarCount));
  for (let k = 0; k < extra; k++) {
    let altitude = lo + ((hi - lo) * (k + 0.5)) / extra;
    const g = gaps.find((x) => overlaps(altitude, x));
    if (g) {
      // Just above the landing deck, or else below the approach bar; nowhere if both cut in.
      const half = (g.to - g.from) / 2;
      const choices = [g.to + half, g.from - approach - half - arch].filter((a) => a >= lo && a <= hi && !cutsInto(a));
      altitude = choices[0] ?? Number.NaN;
    }
    lay(Number.isNaN(altitude) ? null : altitude);
  }
  return out;
}

/**
 * A crossbar laid on an existing tree at `altitude` (the trunk there is `at`), reaching `reach`
 * px past both trunk edges, with branch id `id` and anchor ids from `firstAnchorId` (endless
 * mode bridges each chunk seam with one). Returns the branch and its four anchors.
 */
export function crossbarAt(
  t: TerrainConfig,
  at: { x: number; halfWidth: number },
  groundY: number,
  altitude: number,
  reach: number,
  id: number,
  firstAnchorId: number,
): { branch: Branch; anchors: Anchor[] } {
  const shape = shapeCrossbar(t, at, groundY, altitude, Math.max(reach, 0), Math.max(reach, 0));
  const anchors = shape.anchorPoints.map(([kind, p], i): Anchor => ({ id: firstAnchorId + i, branchId: id, kind, x: p.x, y: p.y }));
  const branch: Branch = {
    id,
    kind: 'crossbar',
    side: 1,
    altitude,
    length: shape.length,
    points: shape.points,
    widths: shape.widths,
    anchorIds: anchors.map((a) => a.id),
  };
  return { branch, anchors };
}

/** One long, slightly arched limb across the trunk front, `left` and `right` px past its edges. */
function shapeCrossbar(t: TerrainConfig, at: { x: number; halfWidth: number }, groundY: number, altitude: number, left: number, right: number): BranchShape {
  const x0 = at.x - at.halfWidth - left;
  const x1 = at.x + at.halfWidth + right;
  const thickness = Math.max(t.crossbarThickness, 1);
  const point = (u: number): Vec2 => ({ x: lerp(x0, x1, u), y: groundY - altitude - Math.max(t.crossbarArch, 0) * Math.sin(Math.PI * u) });
  const points: Vec2[] = [];
  const widths: number[] = [];
  for (let i = 0; i <= CROSSBAR_SEGMENTS; i++) {
    const u = i / CROSSBAR_SEGMENTS;
    points.push(point(u));
    widths.push(Math.max(lerp(thickness, thickness * CROSSBAR_END_WIDTH, Math.abs(2 * u - 1)), 1));
  }
  const anchorPoints: [AnchorKind, Vec2][] = [['tip', points[0]!], ...CROSSBAR_MID_ANCHORS.map((u): [AnchorKind, Vec2] => ['mid', point(u)]), ['tip', points[points.length - 1]!]];
  return { length: x1 - x0, points, widths, anchorPoints };
}

/** A steady updraft through each gap, `gapLiftOffset` beside the trunk, its faded ends outside. */
function raiseUpdrafts(t: TerrainConfig, gaps: readonly Gap[], profile: TrunkProfile, rng: SeededRandom): Updraft[] {
  const margin = Math.max(t.gapLiftMargin, 0);
  return gaps.map((g) => {
    const side = rng.range(0, 1) < 0.5 ? -1 : 1;
    return {
      x: profile.at((g.from + g.to) / 2).x + side * Math.max(t.gapLiftOffset, 0),
      baseAltitude: g.from - margin,
      height: g.to - g.from + 2 * margin,
      radius: Math.max(t.gapLiftRadius, 1),
      strength: Math.max(t.gapLiftStrength, 0),
      steady: true,
    };
  });
}

interface BranchRoll {
  altitude: number;
  side: -1 | 1;
  angle: number;
  bend: number;
  lengthRoll: number;
  segments: number;
  /** Grows down (a lower ledge) instead of up. */
  droop: boolean;
  /** The upward angle it was rolled, used when a droop is turned back into a limb. */
  riseAngle: number;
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
  anchorPoints.push(['tip', reachPast(tip, control, Math.max(b.anchorReach, 0), groundY)]);

  return { length, points, widths, anchorPoints };
}

/**
 * The tip anchor `reach` px on past the tip, along the branch's own heading there (the
 * Bezier tangent at the tip points from the control point to the tip). Back on the tip
 * when that would sink below the swamp.
 */
function reachPast(tip: Vec2, control: Vec2, reach: number, groundY: number): Vec2 {
  const dx = tip.x - control.x;
  const dy = tip.y - control.y;
  const len = Math.hypot(dx, dy);
  if (reach <= 0 || len === 0) return tip;
  const out = { x: tip.x + (dx / len) * reach, y: tip.y + (dy / len) * reach };
  return out.y > groundY ? tip : out;
}

/** `rootHolds` anchors under each long limb, at the ends of roots; none in or near a gap, or in the swamp. */
function hangHolds(t: TerrainConfig, limbs: readonly Shaped[], gaps: readonly Gap[], groundY: number, rng: SeededRandom): void {
  const count = Math.max(0, Math.round(t.rootHolds));
  for (const limb of limbs) {
    for (let k = 0; k < count; k++) {
      const share = lerp(HOLD_SPAN[0], HOLD_SPAN[1], (k + rng.range(0.25, 0.75)) / count);
      const length = rng.range(Math.min(t.rootHoldMin, t.rootHoldMax), Math.max(t.rootHoldMin, t.rootHoldMax));
      const { p, width } = alongBranch(limb, share);
      const y = p.y + width / 2 + length;
      if (limb.length < t.rootHoldBranch || length <= 0 || y > groundY || inGap(gaps, groundY - y)) continue;
      limb.anchorPoints.push(['root', { x: p.x, y }]);
    }
  }
}

/** The underside of a branch at `x`. */
function undersideAt(b: Pick<Branch, 'points' | 'widths'>, x: number): number {
  const last = b.points.length - 1;
  let i = 0;
  while (i < last - 1 && (b.points[i + 1]!.x - x) * (b.points[0]!.x - x) > 0) i++;
  const [p, q] = [b.points[i]!, b.points[i + 1]!];
  const u = q.x === p.x ? 0 : clamp((x - p.x) / (q.x - p.x), 0, 1);
  return lerp(p.y, q.y, u) + lerp(b.widths[i]!, b.widths[i + 1]!, u) / 2;
}

/** `ledgeCount` short bars across the trunk to rest on, one per equal slot of the band, clear of gaps and crossbars. */
function layLedges(t: TerrainConfig, b: BranchConfig, gaps: readonly Gap[], bars: readonly Shaped[], profile: TrunkProfile, groundY: number, rng: SeededRandom): Shaped[] {
  const count = Math.max(0, Math.round(t.ledgeCount));
  const lo = clamp(t.ledgeFrom, 0, 1) * profile.height;
  const hi = Math.min(clamp(t.ledgeTo, 0, 1) * profile.height, profile.height - b.topMargin);
  const out: Shaped[] = [];
  for (let k = 0; k < count; k++) {
    const altitude = lerp(lo, hi, (k + rng.range(0.3, 0.7)) / count);
    const near = (a: number) => Math.abs(a - altitude) < LEDGE_CLEARANCE;
    if (altitude < b.startAltitude || inGap(gaps, altitude) || gaps.some((g) => near(g.from) || near(g.to)) || bars.some((x) => near(x.altitude))) continue;
    out.push({ ...shapeCrossbar(t, profile.at(altitude), groundY, altitude, t.ledgeReach, t.ledgeReach), kind: 'crossbar', side: 1, altitude });
  }
  return out;
}

/** Decoration for the archetype, from its own stream; every list empty where the feature is off. */
function growDecor(d: DecorConfig, profile: TrunkProfile, branches: Branch[], gaps: readonly Gap[], groundY: number, rng: SeededRandom, ledges: readonly number[]): TreeDecor {
  const decor: TreeDecor = { roots: [], canopy: [], tiers: [], hollows: [], barkTint: clamp(d.barkTint, 0, 1) };
  const rootCount = Math.max(0, Math.round(d.rootsPerBranch));

  for (const b of branches) {
    if (b.kind === 'crossbar') continue; // decor grows on limbs; a bar-long canopy would be a wall
    // Aerial roots hang from the underside of long branches, never into the swamp.
    if (rootCount > 0 && b.length >= d.rootMinBranchLength) {
      for (let i = 0; i < rootCount; i++) {
        const { p, width } = alongBranch(b, rng.range(ROOT_SPAN[0], ROOT_SPAN[1]));
        const y = p.y + width / 2;
        const length = Math.min(rng.range(Math.min(d.rootMinLength, d.rootMaxLength), Math.max(d.rootMinLength, d.rootMaxLength)), groundY - y);
        if (length > 0) decor.roots.push({ branchId: b.id, x: p.x, y, length });
      }
    }
    // Two canopy layers above long branches: a far, bigger clump nearer the trunk, and a near one.
    if (d.canopyRadius > 0 && b.length >= d.canopyMinBranchLength) {
      const { p } = alongBranch(b, CANOPY_T);
      const radius = d.canopyRadius * b.length;
      const lift = Math.max(d.canopyLift, 0) * b.length;
      const back = radius * Math.max(d.canopyBackScale, 0);
      decor.canopy.push({ branchId: b.id, x: p.x - b.side * CANOPY_BACK_SHIFT * b.length, y: p.y - lift - back * 0.5, radius: back, layer: 0 });
      decor.canopy.push({ branchId: b.id, x: p.x, y: p.y - lift, radius, layer: 1 });
    }
  }

  // Needle tiers wind up the trunk, wide at the foot and narrow at the top.
  if (d.tierSpacing > 0 && d.tierHeight > 0) {
    const spacing = Math.max(d.tierSpacing, MIN_TIER_SPACING);
    const phase = rng.range(0, TAU);
    for (let i = 0; (i + 0.5) * spacing < profile.height; i++) {
      const altitude = (i + 0.5) * spacing;
      const halfWidth = Math.max(lerp(d.tierBaseWidth, d.tierTopWidth, altitude / profile.height), 1);
      const twist = clamp(d.tierTwist, 0, halfWidth * 0.9) * Math.sin(i * TIER_TWIST_STEP + phase);
      if (inGap(gaps, altitude + d.tierHeight / 2)) continue; // an open gap shows as a window in the needles
      decor.tiers.push({ x: profile.at(altitude).x + twist, y: groundY - altitude, halfWidth, height: d.tierHeight });
    }
  }

  // Hollows spread through the mid-trunk band, each fully inside the trunk face.
  // The first ones open right over the ledges, so that these are doorsteps.
  // A hollow with no width or no height would be an empty outline: none at all instead.
  const hollows = d.hollowWidth > 0 && d.hollowHeight > 0 ? Math.max(0, Math.round(d.hollowCount)) : 0;
  const from = clamp(Math.min(d.hollowFrom, d.hollowTo), 0, 1) * profile.height;
  const to = clamp(Math.max(d.hollowFrom, d.hollowTo), 0, 1) * profile.height;
  for (let k = 0; k < hollows; k++) {
    const free = clamp(lerp(from, to, (k + 0.5 + rng.range(-HOLLOW_SLOT_JITTER, HOLLOW_SLOT_JITTER)) / hollows), from, to);
    const altitude = ledges[k] === undefined ? free : ledges[k] + d.hollowHeight * HOLLOW_OVER_LEDGE;
    const at = profile.at(altitude);
    const rx = clamp(d.hollowWidth, 0, 1) * at.halfWidth;
    const x = at.x + rng.range(-1, 1) * (at.halfWidth - rx) * HOLLOW_OFFSET;
    decor.hollows.push({ x, y: groundY - altitude, rx, ry: Math.max(d.hollowHeight, 0) / 2 });
  }
  return decor;
}

/** Point and width at fraction t (0 base .. 1 tip) along a branch's polyline. */
function alongBranch(b: Pick<Branch, 'points' | 'widths'>, t: number): { p: Vec2; width: number } {
  const f = clamp(t, 0, 1) * (b.points.length - 1);
  const i = Math.min(Math.floor(f), b.points.length - 2);
  const u = f - i;
  const a = b.points[i]!;
  const c = b.points[i + 1] ?? a;
  return { p: { x: lerp(a.x, c.x, u), y: lerp(a.y, c.y, u) }, width: lerp(b.widths[i]!, b.widths[i + 1] ?? b.widths[i]!, u) };
}

function quadraticBezier(p0: Vec2, p1: Vec2, p2: Vec2, t: number): Vec2 {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}
