/**
 * The optional pictures of a tree (assets.config.json `tree`): leaves or needle tiers, aerial
 * roots, bark and hollows, each at the place and size of the part it stands in for. TreeRenderer
 * asks for a part's picture and draws the part itself when there is none.
 *
 * Species pictures are light grey. The game gives them the colour that part has at its altitude,
 * and bark only darkens the trunk drawn under it, so one picture fits every biome. Pictures never
 * change where the climber can stand: they lie behind the branches or on the face of the trunk.
 */
import { Container, Mesh, MeshGeometry, Sprite, type Texture } from 'pixi.js';
import type { PictureSource } from '../assets/AssetLoader';
import { speciesPicture } from '../assets/AssetManifest';
import type { ArchetypeId, AssetsConfig, SpeciesPart } from '../config';
import { lerpColor } from '../core/Color';
import { clamp } from '../core/MathUtils';
import { mainBand, type BandShare } from '../world/BiomeManager';
import type { AerialRoot, Branch, CanopyClump, Hollow, NeedleTier, TrunkSample } from '../world/TreeGenerator';

/** What a tree needs to use pictures. */
export interface TreePictureSource {
  source: PictureSource;
  /** The biome bands at an altitude (BiomeManager.sample(altitude).bands). */
  bandsAt: (altitude: number) => readonly BandShare[];
}

/** A bark picture and its share (0..1) of the trunk. */
export interface BarkShare {
  texture: Texture;
  weight: number;
}

/** Trunk samples `start`..`end` with the same bark. */
export interface BarkSlice {
  start: number;
  end: number;
  bark: readonly BarkShare[];
}

/** A branch and the picture of its wood. `turned`: a trunk's bark, whose grain runs up and not along. */
export interface BranchWood {
  branch: Branch;
  outline: { upper: number[]; lower: number[] };
  texture: Texture;
  turned: boolean;
}

/** Where a picture goes, in world px: its top left corner and its size. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

type TreeLook = AssetsConfig['tree'];

const WHITE = 0xffffff;
/** Px a root's picture starts above the underside of its branch, which hides them. */
const ROOT_TUCK = 6;
/** Safety floor for trunkTile, not a tuning parameter. */
const MIN_TILE = 16;
/** Bark shares closer than this are the same. */
const SAME = 1e-6;

/** `aspect`: the picture's height over its width; a clump keeps it, the others below are fitted. */
export function clumpBox(clump: CanopyClump, look: TreeLook, aspect: number): Box {
  const width = 2 * clump.radius * look.canopyScale;
  return { x: clump.x - width / 2, y: clump.y - (width * aspect) / 2, width, height: width * aspect };
}

/** Stands on the tier's base. */
export function tierBox(tier: NeedleTier, look: TreeLook): Box {
  const width = 2 * tier.halfWidth * look.tierScale;
  const height = tier.height * look.tierScale;
  return { x: tier.x - width / 2, y: tier.y - height, width, height };
}

export function rootBox(root: AerialRoot, look: TreeLook): Box {
  return { x: root.x - look.rootWidth / 2, y: root.y - ROOT_TUCK, width: look.rootWidth, height: root.length + ROOT_TUCK };
}

export function hollowBox(hollow: Hollow, look: TreeLook): Box {
  const width = 2 * hollow.rx * look.hollowScale;
  const height = 2 * hollow.ry * look.hollowScale;
  return { x: hollow.x - width / 2, y: hollow.y - height / 2, width, height };
}

/** Px up the trunk after which the bark repeats, for a picture with this height over width. */
export function barkTileHeight(look: TreeLook, species: ArchetypeId, aspect: number): number {
  return Math.max(look.trunkTile[species], MIN_TILE) * aspect;
}

export class TreePictures {
  readonly canopy = new Container<Sprite>({ label: 'canopy-pictures' });
  readonly roots = new Container<Sprite>({ label: 'root-pictures' });
  readonly trunk = new Container<Mesh<MeshGeometry>>({ label: 'trunk-pictures' });
  readonly hollows = new Container<Sprite>({ label: 'hollow-pictures' });
  /** The wood of the limbs, behind the trunk, and of the crossbars in front of it. */
  readonly branches = new Container<Mesh<MeshGeometry>>({ label: 'branch-pictures' });
  readonly crossbars = new Container<Mesh<MeshGeometry>>({ label: 'crossbar-pictures' });

  constructor(private readonly from: TreePictureSource) {}

  get source(): PictureSource {
    return this.from.source;
  }

  private get look(): TreeLook {
    return this.source.config.tree;
  }

  /** The picture of a species' part at an altitude; null: draw it. */
  at(species: ArchetypeId, part: SpeciesPart, altitude: number): Texture | null {
    return speciesPicture(this.source, species, part, mainBand(this.from.bandsAt(altitude)).id);
  }

  /** The bark at an altitude. Two biomes with their own bark fade into each other at their edge. */
  barkAt(species: ArchetypeId, altitude: number): BarkShare[] {
    const shares = new Map<Texture, number>();
    for (const band of this.from.bandsAt(altitude)) {
      const texture = band.weight > 0 ? speciesPicture(this.source, species, 'trunk', band.id) : null;
      if (texture) shares.set(texture, (shares.get(texture) ?? 0) + band.weight);
    }
    return [...shares].map(([texture, weight]) => ({ texture, weight: Math.min(weight, 1) }));
  }

  /** `color` and `alpha`: how the part would have been drawn; the same for the others below. */
  addClump(texture: Texture, clump: CanopyClump, color: number, alpha: number): void {
    add(this.canopy, texture, clumpBox(clump, this.look, texture.height / texture.width), color, this.look.canopyTint, alpha);
  }

  addTier(texture: Texture, tier: NeedleTier, color: number, alpha: number): void {
    add(this.canopy, texture, tierBox(tier, this.look), color, this.look.canopyTint, alpha);
  }

  addRoot(texture: Texture, root: AerialRoot, color: number, alpha: number): void {
    add(this.roots, texture, rootBox(root, this.look), color, this.look.rootTint, alpha);
  }

  addHollow(texture: Texture, hollow: Hollow, color: number): void {
    add(this.hollows, texture, hollowBox(hollow, this.look), color, this.look.hollowTint, 1);
  }

  /** Cover the trunk with the bark of its slices, given from the bottom up. */
  addBark(species: ArchetypeId, trunk: readonly TrunkSample[], slices: readonly BarkSlice[]): void {
    // Slices with the same bark become one mesh: a whole trunk is usually just one.
    const runs: (BarkShare & { start: number; end: number })[] = [];
    for (const { start, end, bark } of slices) {
      for (const { texture, weight } of bark) {
        const below = runs.find((r) => r.texture === texture && r.end === start && Math.abs(r.weight - weight) < SAME);
        if (below) below.end = end;
        else runs.push({ texture, weight, start, end });
      }
    }
    for (const { texture, weight, start, end } of runs) {
      repeatTexture(texture);
      const aspect = texture.height / texture.width;
      const geometry = barkGeometry(trunk.slice(start, end + 1), barkTileHeight(this.look, species, 1), barkTileHeight(this.look, species, aspect));
      const mesh = this.trunk.addChild(new Mesh({ geometry, texture }));
      mesh.blendMode = 'multiply'; // only darkens: the trunk under it keeps its biome's colours
      mesh.alpha = clamp(this.look.trunkAlpha, 0, 1) * weight;
    }
  }

  /** The wood of a branch at an altitude: the species' own picture, else its bark turned on its side, else null. */
  branchAt(species: ArchetypeId, altitude: number): { texture: Texture; turned: boolean } | null {
    const own = this.at(species, 'branch', altitude);
    if (own) return { texture: own, turned: false };
    const bark = this.at(species, 'trunk', altitude);
    return bark && { texture: bark, turned: true };
  }

  /** Lay wood along branches, `inset` px under their top edge; one mesh for each picture. */
  addWood(root: Container<Mesh<MeshGeometry>>, woods: readonly BranchWood[], inset: number): void {
    const { branchTile, branchAlpha } = this.look;
    for (const texture of new Set(woods.map((w) => w.texture))) {
      repeatTexture(texture);
      const mine = woods.filter((w) => w.texture === texture);
      const mesh = root.addChild(new Mesh({ geometry: woodGeometry(mine, Math.max(branchTile, MIN_TILE), texture.height / texture.width, inset), texture }));
      mesh.blendMode = 'multiply'; // like the bark: only darkens
      mesh.alpha = clamp(branchAlpha, 0, 1);
    }
  }

  /** Remove every picture. The textures stay: other trees use them too. */
  clear(): void {
    for (const root of [this.canopy, this.roots, this.hollows]) {
      for (const sprite of root.removeChildren()) sprite.destroy();
    }
    for (const mesh of [this.trunk, this.branches, this.crossbars].flatMap((root) => root.removeChildren())) {
      const { geometry } = mesh;
      mesh.destroy();
      geometry.destroy(true); // Pixi leaves a mesh's geometry to its maker
    }
  }
}

function repeatTexture({ source: { style } }: Texture): void {
  if (style.addressMode === 'repeat') return;
  style.addressMode = 'repeat';
  style.update();
}

function add(root: Container<Sprite>, texture: Texture, box: Box, color: number, tint: number, alpha: number): void {
  const sprite = root.addChild(new Sprite(texture));
  sprite.position.set(box.x, box.y);
  sprite.setSize(box.width, box.height);
  sprite.tint = lerpColor(WHITE, color, tint);
  sprite.alpha = alpha;
}

/**
 * A strip of quads up the trunk, two vertices per sample. The picture repeats every `tileW` px
 * across and `tileH` px up: its middle follows the trunk's middle, and its height is tied to the
 * world, so it is never stretched where the trunk is wide and runs on across the seam between
 * two chunks.
 */
function barkGeometry(trunk: readonly TrunkSample[], tileW: number, tileH: number): MeshGeometry {
  const positions = new Float32Array(trunk.length * 4);
  const uvs = new Float32Array(trunk.length * 4);
  const indices = new Uint32Array((trunk.length - 1) * 6);
  trunk.forEach((p, k) => {
    const across = p.halfWidth / tileW;
    positions.set([p.x - p.halfWidth, p.y, p.x + p.halfWidth, p.y], k * 4);
    uvs.set([0.5 - across, p.y / tileH, 0.5 + across, p.y / tileH], k * 4);
    if (k === 0) return;
    const v = k * 2;
    indices.set([v - 2, v - 1, v, v - 1, v + 1, v], (k - 1) * 6);
  });
  return new MeshGeometry({ positions, uvs, indices });
}

/**
 * Strips along the branches, two vertices per point. The picture repeats every `tile` px along
 * a branch and keeps its shape across it; each branch starts somewhere else in it.
 */
function woodGeometry(woods: readonly BranchWood[], tile: number, aspect: number, inset: number): MeshGeometry {
  const points = woods.reduce((n, w) => n + w.branch.points.length, 0);
  const positions = new Float32Array(points * 4);
  const uvs = new Float32Array(points * 4);
  const indices: number[] = [];
  let v = 0;
  for (const { branch, outline: { upper, lower }, turned } of woods) {
    let run = branch.id * 0.37;
    branch.points.forEach((p, i) => {
      const width = Math.max(branch.widths[i]!, 1);
      const down = Math.min(inset / width, 1);
      const [ux, uy] = [upper[i * 2]!, upper[i * 2 + 1]!];
      const [lx, ly] = [lower[i * 2]!, lower[i * 2 + 1]!];
      if (i > 0) run += Math.hypot(p.x - branch.points[i - 1]!.x, p.y - branch.points[i - 1]!.y) / tile;
      positions.set([ux + (lx - ux) * down, uy + (ly - uy) * down, lx, ly], v * 2);
      // Turned: along the branch is up the picture. Its own height over width keeps the bark's shape.
      const across = width / (turned ? tile * aspect : tile * Math.max(aspect, 1e-3));
      const [a, b] = [across * down, across];
      uvs.set(turned ? [a, run / Math.max(aspect, 1e-3), b, run / Math.max(aspect, 1e-3)] : [run, a, run, b], v * 2);
      if (i > 0) indices.push(v - 2, v - 1, v, v - 1, v + 1, v);
      v += 2;
    });
  }
  return new MeshGeometry({ positions, uvs, indices: new Uint32Array(indices) });
}
