/**
 * Endless mode's world (world.config.json `endless`): the greatwood streams in stacked chunks.
 *
 * - Chunk 0 is the classic climb from the swamp to `cycleTop`. Every later chunk is a classic
 *   tree of the next archetype (banyan -> spiral fir -> wind hollow -> ...) cut at `cycleFrom`,
 *   so its part `cycleFrom..cycleTop` sits on top of the chunk below. Each chunk therefore climbs
 *   through the same biomes and weather (mist, then storm) as the classic tree's upper part, and
 *   classicAltitude() maps any endless altitude onto the classic one for biomes, weather and wind.
 * - Seams: a later chunk's trunk starts exactly where the one below ends. Its width is matched by
 *   choosing its base width (it then tapers to its own top width), and the x offset and any width
 *   left over fade out over `seamBlend` px above the seam, so the trunk never drifts sideways.
 *   Open gaps keep `gapMinAbove` px clear of the seam (`gapsPerChunk` of them in a later chunk).
 *   Two trees' branch rhythms never line up, so crossbars bridge each seam: evenly between the
 *   highest anchor below and the lowest one above, at most `seamBarStep` apart (at least one),
 *   each reaching at least `seamBarReach` past the trunk.
 * - Ids: chunk k's branches and anchors get ids k * CHUNK_ID_STRIDE + their own, so they stay
 *   unique (collision, special anchors and seeds key on them) and ids are never array indices.
 * - EndlessStream keeps the chunks from `keepBelow` under the best altitude to `loadAhead` over
 *   the player, with their seeds and special anchors, and the merged world the game runs on.
 *   The floor is the lowest kept chunk's base: the swamp while chunk 0 is kept, else clouds.
 *
 * Pure data, like TreeGenerator: main.ts streams it into collision, wind, rendering and the climb.
 */
import type { AbilitiesConfig, ArchetypeId, EndlessConfig, SpecialAnchorsConfig, TerrainConfig, WorldConfig } from '../config';
import { clamp } from '../core/MathUtils';
import { placeSeeds, type SeedSpot } from './SeedField';
import { placeSpecials, type SpecialSpot, type StormBand } from './SpecialAnchors';
import { archetypeIdOf, crossbarAt, generateTree, trunkAt, type SpacingAt, type TreeData, type TrunkSample } from './TreeGenerator';

/** Id range of one chunk: far more branches, anchors or seeds than any chunk has. */
export const CHUNK_ID_STRIDE = 100000;
/** Ids of a chunk's seam crossbars (and their anchors) within the chunk's id range. */
const SEAM_BAR_ID = 90000;
/** Id step between seam crossbars: each has four anchors. */
const SEAM_BAR_ID_STEP = 10;
/** Most seam crossbars per seam, whatever the DevPanel says. */
const MAX_SEAM_BARS = 12;
/** Cycle bounds whatever the DevPanel says: a top this high at least, a cycle this long at least. */
const MIN_CYCLE_TOP = 2000;
const MIN_CYCLE = 1000;
/** Chunks loaded per update at most (a teleport streams in over a few steps, never in one). */
const MAX_LOADS_PER_UPDATE = 2;
/** Thinnest base a matched trunk may get (px). */
const MIN_HALF_WIDTH = 1;

/**
 * The cycle as used: cycleTop at least MIN_CYCLE_TOP, cycleFrom at least MIN_CYCLE under it
 * (a DevPanel cycleFrom at or over cycleTop would make chunks a pixel tall, endlessly many).
 */
export function endlessCycle(e: EndlessConfig): { from: number; top: number; length: number } {
  const top = Number.isFinite(e.cycleTop) ? Math.max(e.cycleTop, MIN_CYCLE_TOP) : MIN_CYCLE_TOP;
  const from = clamp(Number.isFinite(e.cycleFrom) ? e.cycleFrom : 0, 0, top - MIN_CYCLE);
  return { from, top, length: top - from };
}

/** The classic tree's altitude that an endless altitude looks like (biomes, weather, wind sound). */
export function classicAltitude(altitude: number, e: EndlessConfig): number {
  const c = endlessCycle(e);
  if (altitude < c.top) return altitude;
  return c.from + ((altitude - c.top) % c.length);
}

/** Endless altitude where chunk `index` starts. */
export function chunkBase(index: number, e: EndlessConfig): number {
  const c = endlessCycle(e);
  return index <= 0 ? 0 : c.top + (index - 1) * c.length;
}

export function chunkTop(index: number, e: EndlessConfig): number {
  return index <= 0 ? endlessCycle(e).top : chunkBase(index, e) + endlessCycle(e).length;
}

export function chunkIndexAt(altitude: number, e: EndlessConfig): number {
  const c = endlessCycle(e);
  return altitude < c.top ? 0 : 1 + Math.floor((altitude - c.top) / c.length);
}

/** Archetype of chunk `index`: the configured one first, then on round the list. */
export function chunkArchetype(index: number, world: Pick<WorldConfig, 'archetype' | 'archetypes'>): ArchetypeId {
  const ids = Object.keys(world.archetypes) as ArchetypeId[];
  const start = ids.indexOf(archetypeIdOf(world));
  return ids[(start + Math.max(index, 0)) % ids.length]!;
}

/** A species' part in the view around an altitude; the weights (0..1) add up to 1. */
export interface SpeciesShare {
  id: ArchetypeId;
  weight: number;
}

/** The species around an altitude: the chunk's own, crossfading over seamBlend at a seam as the biomes do. */
export function speciesAt(altitude: number, world: Pick<WorldConfig, 'archetype' | 'archetypes' | 'endless'>): SpeciesShare[] {
  const e = world.endless;
  const half = Math.max(e.seamBlend, 0) / 2;
  const k = chunkIndexAt(altitude + half, e); // the chunk here, or the one whose seam is near
  const t = half > 0 && k >= 1 ? (altitude - (chunkBase(k, e) - half)) / (2 * half) : 1;
  if (t >= 1) return [{ id: chunkArchetype(k, world), weight: 1 }];
  return [
    { id: chunkArchetype(k - 1, world), weight: 1 - t },
    { id: chunkArchetype(k, world), weight: t },
  ];
}

/** Tree seed of chunk `index`: the world seed itself for chunk 0 (the classic tree). */
export function chunkSeed(seed: number, index: number): number {
  return index <= 0 ? seed : (Math.imul(seed ^ 0x5bd1e995, 0x01000193) ^ Math.imul(index, 0x9e3779b1)) >>> 0;
}

/** The storm band inside chunk `index`, in endless altitudes (where its copper blossoms grow). */
export function chunkStormBand(index: number, e: EndlessConfig, storm: StormBand): StormBand {
  if (index <= 0) return { fromAltitude: storm.fromAltitude, toAltitude: storm.toAltitude };
  const shift = chunkBase(index, e) - endlessCycle(e).from;
  return { fromAltitude: storm.fromAltitude + shift, toAltitude: storm.toAltitude + shift };
}

/** Chunk `index` of the endless tree, joined to `below` (the chunk under it; null for chunk 0). `spacingAt` takes endless altitudes. */
export function generateChunk(world: WorldConfig, index: number, below: TreeData | null, spacingAt?: SpacingAt): TreeData {
  const e = world.endless;
  const archetype = chunkArchetype(index, world);
  const cycle = endlessCycle(e);
  const arch = structuredClone(world.archetypes[archetype]);
  arch.trunk.height = cycle.top;
  arch.branches.topMargin = Math.max(e.topMargin, 0); // branches right up to the seam above
  const seamTop = below?.trunk.at(-1) ?? null;
  if (index > 0) {
    arch.trunk.rootFlare = 0;
    // Base width chosen so the trunk is as wide at cycleFrom as the chunk below is at its top.
    const c = clamp(cycle.from / cycle.top, 0, 0.99);
    if (seamTop) arch.trunk.baseHalfWidth = Math.max((seamTop.halfWidth - arch.trunk.topHalfWidth * c) / (1 - c), MIN_HALF_WIDTH);
    arch.terrain.gapCount = Math.max(Math.round(e.gapsPerChunk), 0);
    const lo = Math.min(arch.terrain.gapFrom, arch.terrain.gapTo);
    const hi = Math.max(arch.terrain.gapFrom, arch.terrain.gapTo);
    arch.terrain.gapFrom = Math.max(lo, (cycle.from + Math.max(e.gapMinAbove, 0)) / cycle.top);
    arch.terrain.gapTo = hi;
    if (arch.terrain.gapFrom >= arch.terrain.gapTo) arch.terrain.gapCount = 0;
  }
  const shift = index > 0 ? chunkBase(index, e) - cycle.from : 0;
  const tree = generateTree(
    { seed: chunkSeed(world.seed, index), groundY: world.groundY, archetype, archetypes: { ...world.archetypes, [archetype]: arch } },
    spacingAt && ((altitude) => spacingAt(altitude + shift)),
  );
  if (index <= 0) return tree;
  const stacked = stackChunk(tree, index, e, seamTop);
  return below ? bridgeSeam(stacked, below, index, e, arch.terrain) : stacked;
}

/**
 * Crossbars across the seam between `below` and `upper` (chunk `index`): evenly spaced between the
 * highest anchor below and the lowest anchor above, never more than seamBarStep apart. A bar
 * under the seam stands on the lower chunk's trunk. They belong to the upper chunk.
 */
function bridgeSeam(upper: TreeData, below: TreeData, index: number, e: EndlessConfig, terrain: TerrainConfig): TreeData {
  const seam = chunkBase(index, e);
  const altitudeOf = (a: { y: number }) => upper.groundY - a.y;
  const step = Math.max(e.seamBarStep, 1);
  // The real rungs either side; a step from the seam only when a side has no anchor at all.
  const lowRung = below.anchors.length > 0 ? Math.min(Math.max(...below.anchors.map(altitudeOf)), seam) : seam - step;
  const highRung = upper.anchors.length > 0 ? Math.max(Math.min(...upper.anchors.map(altitudeOf)), seam) : seam + step;
  const count = clamp(Math.ceil((highRung - lowRung) / step) - 1, 1, MAX_SEAM_BARS);
  const reach = Math.max(terrain.crossbarReach, e.seamBarReach);
  const barBranches: TreeData['branches'] = [];
  const barAnchors: TreeData['anchors'] = [];
  for (let i = 1; i <= count; i++) {
    const altitude = lowRung + ((highRung - lowRung) * i) / (count + 1);
    const trunk = altitude < seam ? trunkAt(below, altitude) : trunkAt(upper, altitude);
    const id = index * CHUNK_ID_STRIDE + SEAM_BAR_ID + (i - 1) * SEAM_BAR_ID_STEP;
    const bar = crossbarAt(terrain, trunk, upper.groundY, altitude, reach, id, id);
    barBranches.push(bar.branch);
    barAnchors.push(...bar.anchors);
  }
  // Bottom up, under the chunk's own branches.
  return { ...upper, branches: [...barBranches, ...upper.branches], anchors: [...barAnchors, ...upper.anchors] };
}

/** Cut a classic tree at cycleFrom, lift it onto chunk `index`'s base and join it to `seamTop`. */
function stackChunk(tree: TreeData, index: number, e: EndlessConfig, seamTop: TrunkSample | null): TreeData {
  const cut = endlessCycle(e).from;
  const shift = chunkBase(index, e) - cut; // endless altitude = classic altitude + shift
  const idBase = index * CHUNK_ID_STRIDE;
  const at = trunkAt(tree, cut);
  const dx = seamTop ? seamTop.x - at.x : 0;
  const dw = seamTop ? seamTop.halfWidth - at.halfWidth : 0;
  const blend = Math.max(e.seamBlend, 1e-6);
  const fade = (classic: number) => 1 - smoothstep(clamp((classic - cut) / blend, 0, 1));
  const offsetX = (classic: number) => dx * fade(classic);
  const classicOf = (y: number) => tree.groundY - y;

  const trunk: TrunkSample[] = [];
  const pushSample = (altitude: number, x: number, halfWidth: number) => {
    const f = fade(altitude);
    trunk.push({ altitude: altitude + shift, x: x + dx * f, y: tree.groundY - altitude - shift, halfWidth: Math.max(halfWidth + dw * f, MIN_HALF_WIDTH) });
  };
  pushSample(cut, at.x, at.halfWidth);
  for (const s of tree.trunk) if (s.altitude > cut) pushSample(s.altitude, s.x, s.halfWidth);

  const kept = tree.branches.filter((b) => b.altitude >= cut);
  const keptIds = new Set(kept.map((b) => b.id));
  const branchShift = new Map(kept.map((b) => [b.id, offsetX(b.altitude)]));
  const move = (p: { x: number; y: number }, ox: number) => ({ x: p.x + ox, y: p.y - shift });

  const branches = kept.map((b) => {
    const ox = branchShift.get(b.id)!;
    return {
      ...b,
      id: b.id + idBase,
      altitude: b.altitude + shift,
      points: b.points.map((p) => move(p, ox)),
      anchorIds: b.anchorIds.map((id) => id + idBase),
    };
  });
  const anchors = tree.anchors
    .filter((a) => keptIds.has(a.branchId))
    .map((a) => ({ ...a, ...move(a, branchShift.get(a.branchId)!), id: a.id + idBase, branchId: a.branchId + idBase }));

  const d = tree.decor;
  const decor = {
    roots: d.roots.filter((r) => keptIds.has(r.branchId)).map((r) => ({ ...r, ...move(r, branchShift.get(r.branchId)!), branchId: r.branchId + idBase })),
    canopy: d.canopy.filter((c) => keptIds.has(c.branchId)).map((c) => ({ ...c, ...move(c, branchShift.get(c.branchId)!), branchId: c.branchId + idBase })),
    tiers: d.tiers.filter((t) => classicOf(t.y) >= cut).map((t) => ({ ...t, ...move(t, offsetX(classicOf(t.y))) })),
    hollows: d.hollows.filter((h) => classicOf(h.y) >= cut).map((h) => ({ ...h, ...move(h, offsetX(classicOf(h.y))) })),
    barkTint: d.barkTint,
  };

  const gaps: TreeData['terrain']['gaps'] = [];
  const updrafts: TreeData['terrain']['updrafts'] = [];
  tree.terrain.gaps.forEach((g, i) => {
    if (g.from < cut) return; // never: gaps keep gapMinAbove clear of the cut
    gaps.push({ from: g.from + shift, to: g.to + shift });
    const u = tree.terrain.updrafts[i];
    if (u) updrafts.push({ ...u, x: u.x + offsetX((g.from + g.to) / 2), baseAltitude: u.baseAltitude + shift });
  });

  return { ...tree, height: tree.height + shift, trunk, branches, anchors, decor, terrain: { gaps, updrafts } };
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/** One world from stacked chunks (bottom first): the trunk in order, everything else concatenated. */
export function mergeChunks(chunks: readonly TreeData[]): TreeData {
  const first = chunks[0];
  const last = chunks[chunks.length - 1];
  if (!first || !last) throw new Error('mergeChunks: no chunks');
  const trunk: TrunkSample[] = [];
  for (const c of chunks) {
    for (const s of c.trunk) {
      const prev = trunk[trunk.length - 1];
      if (!prev || s.altitude > prev.altitude) trunk.push(s); // a seam sample repeats the one below
    }
  }
  return {
    seed: first.seed,
    archetype: first.archetype,
    groundY: first.groundY,
    height: last.height,
    trunk,
    branches: chunks.flatMap((c) => c.branches),
    anchors: chunks.flatMap((c) => c.anchors),
    decor: {
      roots: chunks.flatMap((c) => c.decor.roots),
      canopy: chunks.flatMap((c) => c.decor.canopy),
      tiers: chunks.flatMap((c) => c.decor.tiers),
      hollows: chunks.flatMap((c) => c.decor.hollows),
      barkTint: last.decor.barkTint,
    },
    terrain: {
      gaps: chunks.flatMap((c) => c.terrain.gaps),
      updrafts: chunks.flatMap((c) => c.terrain.updrafts),
    },
  };
}

export interface Chunk {
  index: number;
  base: number;
  top: number;
  tree: TreeData;
  seeds: SeedSpot[];
  specials: SpecialSpot[];
}

/** The chunks around the climber, with their seeds and special anchors and the merged world. */
export class EndlessStream {
  chunks: Chunk[] = [];
  /** The loaded chunks as one world (global ids; ids are not array indices). */
  world!: TreeData;
  seeds: SeedSpot[] = [];
  specials: SpecialSpot[] = [];
  /** Seeds placed this run, recycled chunks included. */
  seedsPlaced = 0;
  private best = 0;

  constructor(
    private readonly worldConfig: WorldConfig,
    private readonly seedConfig: AbilitiesConfig['seeds'],
    private readonly specialConfig: SpecialAnchorsConfig,
    private readonly storm: StormBand,
    private readonly spacingAt?: SpacingAt,
  ) {
    this.reset();
  }

  /** The lowest kept chunk's base: 0 (the swamp) while chunk 0 is kept. */
  get floor(): number {
    return this.chunks[0]!.base;
  }

  get hasSwamp(): boolean {
    return this.chunks[0]!.index === 0;
  }

  /** A new run: chunk 0 only (more load at the first update). */
  reset(): void {
    this.chunks = [];
    this.seedsPlaced = 0;
    this.best = 0;
    this.load(0);
    this.rebuild();
  }

  /**
   * The climber is at `altitude`: load chunks until the top is loadAhead above it, and recycle
   * those whose top is keepBelow under the best altitude so far. True when anything changed.
   */
  update(altitude: number): boolean {
    const e = this.worldConfig.endless;
    if (Number.isFinite(altitude)) this.best = Math.max(this.best, altitude);
    let changed = false;
    let loads = 0;
    while (loads < MAX_LOADS_PER_UPDATE && this.chunks[this.chunks.length - 1]!.top < altitude + Math.max(e.loadAhead, 0)) {
      this.load(this.chunks[this.chunks.length - 1]!.index + 1);
      loads++;
      changed = true;
    }
    while (this.chunks.length > 1 && this.chunks[0]!.top < this.best - Math.max(e.keepBelow, 0)) {
      this.chunks.shift();
      changed = true;
    }
    if (changed) this.rebuild();
    return changed;
  }

  /** DevPanel: place the loaded chunks' seeds and special anchors again from the current settings. */
  replant(): void {
    for (const c of this.chunks) {
      const before = c.seeds.length;
      this.plant(c);
      this.seedsPlaced += c.seeds.length - before;
    }
    this.rebuild();
  }

  private load(index: number): void {
    const e = this.worldConfig.endless;
    const below = this.chunks[this.chunks.length - 1]?.tree ?? null;
    const tree = generateChunk(this.worldConfig, index, below, this.spacingAt);
    const chunk: Chunk = { index, base: chunkBase(index, e), top: chunkTop(index, e), tree, seeds: [], specials: [] };
    this.plant(chunk);
    this.seedsPlaced += chunk.seeds.length;
    this.chunks.push(chunk);
  }

  /** A chunk's seeds (ids in its range) and special anchors (copper blossoms in its storm band). */
  private plant(chunk: Chunk): void {
    const e = this.worldConfig.endless;
    const seed = chunkSeed(this.worldConfig.seed, chunk.index);
    const seedCfg = {
      ...this.seedConfig,
      count: Math.max(Math.round(e.seedsPerChunk), 0),
      minAltitude: chunk.index === 0 ? this.seedConfig.minAltitude : chunk.base,
    };
    chunk.seeds = placeSeeds(chunk.tree, seedCfg, chunk.top, seed, this.worldConfig.ground.halfWidth).map((s) => ({ ...s, id: s.id + chunk.index * CHUNK_ID_STRIDE }));
    chunk.specials = placeSpecials(chunk.tree, this.specialConfig, chunkStormBand(chunk.index, e, this.storm), seed);
  }

  private rebuild(): void {
    this.world = mergeChunks(this.chunks.map((c) => c.tree));
    this.seeds = this.chunks.flatMap((c) => c.seeds);
    this.specials = this.chunks.flatMap((c) => c.specials);
  }
}
