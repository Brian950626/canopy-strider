/**
 * The crown at the top of the classic climb: the trunk runs out to a point, and the boughs that
 * leave it there carry clumps of leaves in layers, dark ones deep inside, lit ones on top. Each
 * species has an outline of its own: the banyan a broad dome, the fir a tall spire of tiers, the
 * wind hollow a flag that the wind has combed out to one side.
 *
 * Only for the eye. Nothing here can be stood on or hooked, and the tree the climber meets stays
 * as it was generated. Leaves before the trunk hang `crown.clearance` px over every hold; all the
 * others lie behind the branches. Endless mode has no top, so it has no crown.
 *
 * Pure data, no drawing: CrownRenderer draws it. Sizes are world px, y down; `up` is px over the
 * last branch.
 */
import type { ArchetypeId, RenderConfig } from '../config';
import { clamp, lerp, type Vec2 } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import { trunkAt, type Branch, type TreeData, type TrunkSample } from '../world/TreeGenerator';
import { smooth } from './Shading';

/** The dark mass at the back, the leaves over it, and those on top, in the sun. */
export type Tone = 'shade' | 'body' | 'lit';

export interface Clump {
  x: number;
  y: number;
  /** Half its width and height. */
  rx: number;
  ry: number;
  tone: Tone;
  /** How much of the light it gets, 0 to 1. */
  light: number;
  /** Which drawing of a clump, and whether it is turned round from left to right. */
  kind: number;
  mirrored: boolean;
  /** Before the trunk, or behind the branches. */
  before: boolean;
}

/** From the trunk outward; `widths` at each point. */
export interface Bough {
  points: Vec2[];
  widths: number[];
}

export interface Crown {
  /** The tree's own trunk up to its last branch, then a taper to a point. */
  trunk: TrunkSample[];
  boughs: Bough[];
  /** In the order to draw them. */
  clumps: Clump[];
  /** The middle of its leaves, the tip of the trunk, and the middle of the last branch, where the climber arrives. */
  heart: Vec2;
  apex: Vec2;
  perch: Vec2;
  /** The altitude its leaves begin at. */
  from: number;
}

export type CrownStyle = RenderConfig['crownBanyan'];

const SECTIONS = { banyan: 'crownBanyan', spiralFir: 'crownSpiralFir', windHollow: 'crownWindHollow' } as const satisfies Record<ArchetypeId, keyof RenderConfig>;

export function crownStyle(render: RenderConfig, archetype: ArchetypeId): CrownStyle {
  return render[SECTIONS[archetype]];
}

/** Behind the leaves of a clump lies a darker copy of it, this much bigger: the gap of shade that sets it off from the clump behind. The tiers of a spire have none. */
export const FRINGE_GROW = 1.13;

/** Decorrelates the crown from the tree, so that it never moves anything the climber meets. */
const SEED_SALT = 0xc207;
/** Px between two trunk samples on the way to the tip. */
const TIP_STEP = 20;
/** How far the tip of a leaning crown bends over, in shares of its rise. */
const TIP_BEND = 0.16;
/** Safety floors against degenerate DevPanel values, not tuning parameters. */
const MIN_RISE = 40;
const MIN_SIZE = 1;
const MAX_CLUMPS = 160;
/** Points along a bough. */
const BOUGH_STEPS = 8;
/** Px between the spots of a branch that leaves are kept clear of. */
const HOLD_STEP = 16;
/** Share of the rise over which the trunk stands free, so that one sees it narrow. */
const OPEN = 0.24;
/** Px the tip of the trunk stands out over a spire. */
const LEADER = 14;
/** Px the small boughs at a spire's hem hang down under the big ones. */
const HEM = 44;
/** Tiers at the foot of a spire that get no sun, and how wide the lowest ones are against the rest. */
const DARK_TIERS = 2;
const SKIRT: readonly number[] = [0.5, 0.74, 0.93];
/** Golden angle: clumps spread evenly, in no pattern that shows. */
const GOLDEN = 2.39996;

/** Where a crown grows, and what it is grown with. */
interface Site {
  style: CrownStyle;
  rng: SeededRandom;
  rise: number;
  /** The trunk's middle and half its width, `up` px over the last branch. */
  trunk: (up: number) => { x: number; halfWidth: number };
  y: (up: number) => number;
  /** The lowest y that leaves before the trunk may reach down to over x - rx to x + rx. */
  floor: (x: number, rx: number) => number;
}
type Leaves = { clumps: Clump[]; boughs: Bough[]; heart: Vec2 };

const GROW: Record<ArchetypeId, (site: Site) => Leaves> = { banyan: growDome, spiralFir: growSpire, windHollow: growFlag };

export function growCrown(tree: TreeData, render: RenderConfig): Crown {
  const style = crownStyle(render, tree.archetype);
  const rise = Math.max(style.rise, MIN_RISE);
  const highest = tree.branches.reduce<Branch | null>((a, b) => (a && a.altitude >= b.altitude ? a : b), null);
  const last = highest?.altitude ?? Math.max(tree.height - rise, 0);
  if (tree.trunk.length === 0) {
    const nowhere = { x: 0, y: 0 };
    return { trunk: [], boughs: [], clumps: [], heart: nowhere, apex: nowhere, perch: nowhere, from: last };
  }

  const trunk = taper(tree, last, rise, render.crown, style.lean);
  const holds = floorOver(tree, render.crown.clearance);
  const open = tree.groundY - last - rise * OPEN;
  const site: Site = {
    style,
    rng: new SeededRandom(tree.seed ^ SEED_SALT),
    rise,
    trunk: (up) => trunkAt({ trunk }, last + up),
    y: (up) => tree.groundY - last - up,
    floor: (x, rx) => Math.min(holds(x, rx), open),
  };
  const { clumps, boughs, heart } = GROW[tree.archetype](site);
  for (const c of clumps) clear(c, site.floor, tree.archetype === 'spiralFir' ? 1 : FRINGE_GROW);
  const tip = trunk[trunk.length - 1]!;
  const perch = highest?.points[Math.floor(highest.points.length / 2)] ?? tip;
  return { trunk, boughs, clumps, heart, apex: { x: tip.x, y: tip.y }, perch: { x: perch.x, y: perch.y }, from: last - style.skirt };
}

/** The trunk up to the last branch as it is, and from there out to a point, bent over a little where the crown leans. */
function taper(tree: TreeData, last: number, rise: number, s: RenderConfig['crown'], lean: number): TrunkSample[] {
  const out = tree.trunk.filter((p) => p.altitude <= last);
  const [a, b] = [trunkAt(tree, tree.height - TIP_STEP).x, trunkAt(tree, tree.height).x];
  const start = Math.min(s.taperFrom, rise - TIP_STEP);
  let width = out.at(-1)?.halfWidth ?? trunkAt(tree, last).halfWidth;
  const steps = Math.ceil(rise / TIP_STEP);
  for (let i = 1; i <= steps; i++) {
    const up = (rise * i) / steps;
    const altitude = last + up;
    const over = Math.max(altitude - tree.height, 0);
    const own = trunkAt(tree, altitude);
    // Over the generated top it goes on the way it was heading, and straightens out.
    const t = clamp((up - start) / (rise - start), 0, 1);
    const x = own.x + ((b - a) / TIP_STEP) * rise * (1 - Math.exp(-over / rise)) + clamp(lean, -1, 1) * TIP_BEND * rise * t * t;
    // Wood goes off into the boughs from the first fork on: thinner fast, then slower toward the tip.
    width = Math.min(width, Math.max(lerp(s.tipHalfWidth, own.halfWidth, (1 - t) ** Math.max(s.taperCurve, 0.1)), 0.5));
    out.push({ altitude, x, y: tree.groundY - altitude, halfWidth: width });
  }
  return out;
}

/** The lowest y that leaves before the trunk may reach down to over x - rx to x + rx. */
function floorOver(tree: TreeData, clearance: number): (x: number, rx: number) => number {
  const holds: Vec2[] = tree.anchors.map(({ x, y }) => ({ x, y }));
  for (const b of tree.branches) {
    b.points.forEach((p, i) => {
      const from = b.points[i - 1] ?? p;
      const steps = Math.max(Math.ceil(Math.abs(p.x - from.x) / HOLD_STEP), 1);
      for (let k = 1; k <= steps; k++) holds.push({ x: lerp(from.x, p.x, k / steps), y: lerp(from.y, p.y, k / steps) - Math.max(b.widths[i] ?? 0, b.widths[i - 1] ?? 0) / 2 });
    });
  }
  // One step further than asked: a branch that comes in at the edge has its nearest point outside.
  return (x, rx) => holds.reduce((y, p) => (Math.abs(p.x - x) < rx + HOLD_STEP ? Math.min(y, p.y) : y), Infinity) - clearance;
}

/** Lift leaves before the trunk, drawn `grow` times their size, off the holds under them; those it would take too far up go behind it. */
function clear(c: Clump, floor: Site['floor'], grow = 1): void {
  if (!c.before) return;
  const y = Math.min(c.y, floor(c.x, c.rx * grow) - c.ry * grow);
  if (c.y - y > c.ry * 1.6) c.before = false;
  else c.y = y;
}

const count = (n: number, site: Site) => clamp(Math.round(n * site.style.density), 0, MAX_CLUMPS);

/** `light` 0 to 1 before a little chance; `size` in shares of the species' clump. */
function clump(site: Site, x: number, y: number, tone: Tone, light: number, size: number, flat: number, before = false): Clump {
  const { rng, style } = site;
  const rx = Math.max(style.clumpSize * size * rng.range(0.88, 1.12), MIN_SIZE);
  return { x, y, rx, ry: Math.max(rx * flat, MIN_SIZE), tone, light: clamp(light + rng.range(-0.07, 0.07), 0, 1), kind: Math.floor(rng.range(0, 1000)), mirrored: rng.chance(0.5), before };
}

/** A bough from the trunk at `up`, out to (x, y): it leaves steeply and bends over. */
function bough(site: Site, up: number, x: number, y: number, width: number, steep: number): Bough {
  const root = { x: site.trunk(up).x, y: site.y(up) };
  const points: Vec2[] = [];
  const widths: number[] = [];
  for (let i = 0; i <= BOUGH_STEPS; i++) {
    const t = i / BOUGH_STEPS;
    points.push({ x: lerp(root.x, x, t), y: lerp(root.y, y, t ** steep) });
    widths.push(Math.max(width * (1 - 0.8 * t), MIN_SIZE));
  }
  return { points, widths };
}

/** A broad dome on boughs that fork out like the ribs of an umbrella: open below, so that the sky shows under it. */
function growDome(site: Site): Leaves {
  const { style, rng, rise } = site;
  const axis = (up: number) => site.trunk(clamp(up, 0, rise)).x;
  const base = -style.skirt;
  const high = Math.max(rise - base, MIN_SIZE);
  // Not a plain half circle: a few lobes, each over a bough of its own.
  const lobes = [3, 5].map((n) => ({ n, at: rng.range(0, Math.PI * 2), deep: 0.2 / n }));
  /** The spot `r` (0 middle, 1 rim) of the way out at angle `a` (0 right, half a turn left). */
  const at = (a: number, r: number): Vec2 => {
    const swell = 1 + lobes.reduce((sum, l) => sum + l.deep * Math.sin(a * l.n + l.at), 0);
    const up = base + Math.sin(a) * r * high * swell;
    return { x: axis(up) + Math.cos(a) * r * style.spread * swell, y: site.y(up) };
  };
  /** 0 deep at the foot of the dome, 1 on the shoulder toward the sun, which stands to the upper left. */
  const sun = (a: number, r: number) => smooth((r * (Math.sin(a) * 0.92 - Math.cos(a) * 0.26) + 0.14) / 1.04);
  const clumps: Clump[] = [];
  const ring = (n: number, from: number, to: number, r0: number, r1: number, tone: Tone, light: number, gain: number, size: number) => {
    const total = count(n, site);
    for (let i = 0; i < total; i++) {
      const a = lerp(from, to, (i + rng.range(0.15, 0.85)) / total) * Math.PI;
      const r = lerp(r0, r1, (i * 0.618034 + rng.range(0, 0.2)) % 1);
      const { x, y } = at(a, r);
      clumps.push(clump(site, x, y, tone, light + gain * sun(a, r), size, 0.66));
    }
  };
  ring(18, 0.02, 0.98, 0.3, 0.86, 'shade', 0.02, 0.18, 1.3);
  ring(30, -0.01, 1.01, 0.45, 0.94, 'body', 0.1, 0.62, 1);
  ring(24, 0.07, 0.93, 0.7, 1.02, 'lit', 0.26, 0.74, 0.74);
  // Highest first: every clump shows its lit back before the dark underside of the one over it.
  const order: Record<Tone, number> = { shade: 0, body: 1, lit: 1 };
  clumps.sort((p, q) => order[p.tone] - order[q.tone] || p.y - q.y);

  const front: Clump[] = [];
  const inner = count(20, site);
  for (let i = 0; i < inner; i++) {
    const t = (i + 0.5) / inner;
    // Not down to the foot of the dome: there the trunk shows, and how it goes up into its boughs.
    const up = lerp(rise * 0.98, base + high * 0.32, t);
    const wide = (site.trunk(up).halfWidth + style.clumpSize * 0.9) * (0.4 + 0.6 * t);
    const lit = i % 3 === 0;
    const aside = Math.sin(i * GOLDEN) * wide;
    const bright = smooth(1 - t) * 0.6 - (aside / Math.max(style.spread, MIN_SIZE)) * 0.3;
    front.push(clump(site, axis(up) + aside, site.y(up), lit ? 'lit' : 'body', (lit ? 0.34 : 0.16) + bright, lit ? 0.72 : 0.92, 0.66, true));
  }

  const boughs: Bough[] = [];
  const ribs = count(style.boughs, { ...site, style: { ...style, density: 1 } });
  for (let i = 0; i < ribs; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const t = (i + 0.5) / ribs;
    const end = at(side > 0 ? Math.PI * lerp(0.08, 0.36, t) : Math.PI * lerp(0.92, 0.64, t), 0.78);
    boughs.push(bough(site, lerp(0.02, 0.5, t) * rise, end.x, end.y, style.boughWidth * lerp(1, 0.6, t), 0.72));
  }
  return { clumps: [...clumps, ...front], boughs, heart: at(Math.PI / 2, 0.62) };
}

/** A spire of tiers, each over the next one down, narrower and lighter toward the tip. */
function growSpire(site: Site): Leaves {
  const { style, rng, rise } = site;
  const base = -style.skirt;
  const tiers = Math.max(count(11, site), 1);
  // The last tier's peak ends just under the tip of the trunk, which shows over it as the leader.
  const step = Math.max(rise - LEADER - base, MIN_SIZE) / (tiers + 0.9);
  const clumps: Clump[] = [];
  const boughs: Bough[] = [];
  /** A tier's needles reach from its peak down to its base: the clump's middle is half way. */
  const tier = (x: number, foot: number, half: number, high: number, tone: Tone, light: number, before: boolean): Clump => ({
    x: x + rng.range(-0.04, 0.04) * half,
    y: site.y(foot + high / 2),
    rx: Math.max(half, MIN_SIZE),
    ry: Math.max(high / 2, MIN_SIZE),
    tone,
    light: clamp(light + rng.range(-0.05, 0.05), 0, 1),
    kind: Math.floor(rng.range(0, 1000)),
    mirrored: rng.chance(0.5),
    before,
  });
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const aside = 1 - t * t; // toward the top everything gathers round the leader
    const foot = base + step * i;
    const high = step * lerp(2.5, 1.9, t);
    // Round the trunk at the tier's middle low down, and at its peak near the top, where all meet the leader.
    const axis = site.trunk(foot + high * lerp(0.4, 1, t)).x;
    // The lowest boughs get little light and stay short: no straight hem where the crown begins.
    // One long, one short: the edge of a wild fir is ragged.
    const half = style.spread * (1 - t) ** 0.8 * (SKIRT[i] ?? 1) * (i % 2 === 0 ? rng.range(1.02, 1.14) : rng.range(0.84, 0.94)) + style.clumpSize * 0.16;
    const light = 0.2 + 0.48 * t;
    if (i < DARK_TIERS) {
      // Single boughs that hang to different heights, on both sides.
      for (const [side, drop, wide] of [[-0.62, 0.9, 0.62], [0.58, 0.45, 0.7], [-0.3, 0.2, 0.74], [0.34, 1.2, 0.5]] as const) {
        clumps.push(tier(axis + side * half, foot - step * drop, half * wide, high * rng.range(0.75, 0.95), 'shade', light * 0.4, false));
      }
    }
    clumps.push(tier(axis, foot - step * 0.25, half * 1.06, high * 1.08, 'shade', light * 0.45, false), tier(axis, foot, half * 0.94, high, 'body', light, false));
    // The sun comes from the upper left: lighter boughs on that side, but none deep down, where the tiers over it keep it off.
    const sunny = i >= DARK_TIERS;
    if (sunny) clumps.push(tier(axis - half * 0.36 * aside, foot + step * 0.12, half * 0.56, high * 0.72, 'lit', light + 0.3, false));
    clumps.push(tier(axis + half * 0.05 * aside, foot + step * 0.05, half * 0.72, high * 0.92, 'body', light + 0.06, true));
    if (sunny) clumps.push(tier(axis - half * 0.18 * aside, foot + step * 0.18, half * 0.42, high * 0.7, 'lit', light + 0.34, true));
    if (i < style.boughs) {
      const side = i % 2 === 0 ? 1 : -1;
      const up = Math.max(foot + high * 0.55, base);
      boughs.push(bough(site, up, axis + side * half * 0.5, site.y(foot + high * 0.24), style.boughWidth * (1 - 0.6 * t), 1.25));
    }
  }
  // Where the trunk goes in under the needles, small boughs of uneven height hang lower than the
  // big ones: one straight hem would look like the end of the trunk.
  for (const c of clumps) clear(c, (x, rx) => site.floor(x, rx) - HEM);
  const hem = Math.max(...clumps.filter((c) => c.before).map((c) => c.y + c.ry));
  if (Number.isFinite(hem)) {
    const root = site.trunk(site.y(0) - hem);
    for (const [aside, drop, wide] of [[-0.75, 1, 1.5], [0.85, 0.55, 1.6], [0.05, 0.8, 1.25]] as const) {
      const half = Math.max(root.halfWidth, MIN_SIZE) * wide;
      clumps.push(tier(root.x + aside * root.halfWidth, site.y(0) - hem - drop * HEM, half, half * rng.range(1.9, 2.3), 'body', 0.24, true));
    }
  }
  return { clumps, boughs, heart: { x: site.trunk(rise * 0.4).x, y: site.y(rise * 0.4) } };
}

/** Tongues of leaves that all stream away from the wind: close together at the trunk, frayed at their ends. */
function growFlag(site: Site): Leaves {
  const { style, rng, rise } = site;
  const down = style.lean < 0 ? -1 : 1;
  const share = clamp(Math.abs(style.lean), 0, 1);
  const base = -style.skirt;
  const tongues = clamp(Math.round(style.boughs), 1, MAX_CLUMPS);
  const [size, clumps, front, boughs]: [number, Clump[], Clump[], Bough[]] = [style.clumpSize, [], [], []];
  const combed = (c: Clump): Clump => ({ ...c, mirrored: down < 0 });
  for (let p = tongues - 1; p >= 0; p--) {
    const t = tongues > 1 ? p / (tongues - 1) : 0.5;
    const up = lerp(base + size * 0.35, rise * 0.92, t) + rng.range(-0.06, 0.06) * size;
    const axis = site.trunk(clamp(up, 0, rise)).x;
    // The wind has broken the top ones short; no two are alike.
    const long = style.spread * lerp(1, 0.46, t ** 1.4) * (p % 2 === 0 ? rng.range(0.78, 0.9) : rng.range(0.98, 1.1));
    const [lee, luff] = [(long * (1 + share)) / 2, (long * (1 - share)) / 2];
    const [part, wave] = [(t - 0.3) * rise * 0.14, rng.range(0, Math.PI * 2)];
    /** The spot `s` of the way from the windward end to the lee end, `over` px above the tongue's middle. */
    const at = (s: number, over = 0): Vec2 => {
      const out = lerp(-luff, lee, s);
      return { x: axis + down * out, y: site.y(up + part * s * s + Math.sin(s * 5 + wave) * size * 0.1 + over) };
    };
    const clusters = clamp(count(long / Math.max(size * 1.25, MIN_SIZE), site), 1, Math.max(Math.floor(MAX_CLUMPS / tongues), 1));
    for (let i = 0; i < clusters; i++) {
      const s = clamp((i + rng.range(0.3, 0.7)) / clusters, 0, 1);
      const big = lerp(1.12, 0.6, s ** 1.3) * rng.range(0.88, 1.1);
      // The sun stands to the upper left, and the tongues over it keep it off the lower ones.
      const sun = 0.2 + 0.42 * t - (down * lerp(-luff, lee, s) * 0.16) / Math.max(style.spread, MIN_SIZE);
      const put = (aside: number, over: number, tone: Tone, light: number, of: number, flat: number) => {
        const spot = at(s, over * size * big);
        clumps.push(combed(clump(site, spot.x + down * aside * size * big, spot.y, tone, light, of * big, flat)));
      };
      put(-0.1, -0.16, 'shade', sun * 0.4, 1.15, 0.44);
      put(-0.42, 0.02, 'body', sun + 0.1, 0.86, 0.46);
      put(0.4, -0.02, 'body', sun + 0.12, 0.9, 0.44);
      put(-0.12, 0.2, 'lit', sun + 0.36, 0.7, 0.46);
      put(0.52, 0.12, 'lit', sun + 0.3, 0.5, 0.44);
    }
    // The lowest tongue passes behind the trunk, which shows up to the one over it.
    for (const [aside, over, tone, light, of] of p === 0 && tongues > 1 ? [] : [[-0.25, -0.05, 'body', 0.14, 0.8], [0.55, 0, 'body', 0.18, 0.95], [0.15, 0.16, 'lit', 0.42, 0.72]] as const) {
      front.push(combed(clump(site, axis + down * aside * size, site.y(up + over * size), tone, light + 0.2 + 0.42 * t, of, 0.46, true)));
    }
    // Out to its last cluster, and well over the last branch: it must not look like one more to stand on.
    const end = at((clusters - 0.6) / clusters);
    boughs.push(bough(site, Math.max(up - size * 0.4, 0), end.x, end.y, style.boughWidth * lerp(1, 0.5, t), 0.7));
  }
  // Dark clusters first, whatever tongue they belong to: the sky shall not show through the heart.
  clumps.sort((a, b) => Number(b.tone === 'shade') - Number(a.tone === 'shade'));
  const heartUp = lerp(base, rise, 0.42);
  return { clumps: [...clumps, ...front], boughs, heart: nearestThick(clumps, { x: site.trunk(heartUp).x + down * style.spread * 0.2, y: site.y(heartUp) }) };
}

/** The clump whose middle the most others cover, near `wish`. */
function nearestThick(clumps: readonly Clump[], wish: Vec2): Vec2 {
  const depth = (p: Vec2) => clumps.filter((c) => ((p.x - c.x) / c.rx) ** 2 + ((p.y - c.y) / c.ry) ** 2 < 1).length;
  let best: { score: number; at: Vec2 } | null = null;
  for (const c of clumps) {
    const score = Math.min(depth(c), 4) - Math.hypot(c.x - wish.x, c.y - wish.y) / 200;
    if (!best || score > best.score) best = { score, at: { x: c.x, y: c.y } };
  }
  return best?.at ?? wish;
}

/** 0 to 1: how much of the rim's light a clump shows. */
export function rimOf(light: number, from: number): number {
  return smooth((light - from) / Math.max(1 - from, 1e-3));
}
