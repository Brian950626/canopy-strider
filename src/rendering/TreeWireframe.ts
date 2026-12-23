/**
 * Debug view of a tree (render mode "wireframe"): what counts, without the looks. Outlines only,
 * in the colours of assets.config.json `wireframe`:
 * - collision: the surfaces the climber stands on, just as CollisionSystem has them;
 * - shape: the outline of everything the game draws;
 * - picture: the place of each picture the species has a slot for, and how often bark repeats.
 */
import type { Graphics } from 'pixi.js';
import type { ArchetypeId, AssetsConfig, GroundConfig, SpeciesPart } from '../config';
import { parseHex } from '../core/Color';
import { trunkAt, type TreeData } from '../world/TreeGenerator';
import { barkTileHeight, clumpBox, hollowBox, rootBox, tierBox, type Box } from './TreePictures';

/** `ground`: null on a chunk without the swamp. */
export function drawWireframe(g: Graphics, tree: TreeData, assets: AssetsConfig, ground: GroundConfig | null): void {
  const { wireframe: s, tree: look, specs } = assets;
  const { trunk, branches, decor, groundY } = tree;
  const { alpha } = s;

  // Shapes.
  for (const side of [-1, 1]) line(g, trunk.map((p) => [p.x + side * p.halfWidth, p.y]));
  for (const b of branches) {
    for (const side of [-0.5, 0.5]) line(g, b.points.map((p, i) => [p.x, p.y + side * b.widths[i]!]));
  }
  for (const c of decor.canopy) g.circle(c.x, c.y, c.radius);
  for (const t of decor.tiers) g.poly([t.x - t.halfWidth, t.y, t.x + t.halfWidth, t.y, t.x, t.y - t.height]);
  for (const r of decor.roots) line(g, [[r.x, r.y], [r.x, r.y + r.length]]);
  for (const h of decor.hollows) g.ellipse(h.x, h.y, h.rx, h.ry);
  g.stroke({ width: s.shapeWidth, color: parseHex(s.shape), alpha });

  // Pictures.
  const boxes: Box[] = [];
  if (hasSlot(assets, tree.archetype, 'canopy')) {
    const aspect = specs.species.canopy.height / specs.species.canopy.width;
    boxes.push(...decor.canopy.map((c) => clumpBox(c, look, aspect)), ...decor.tiers.map((t) => tierBox(t, look)));
  }
  if (hasSlot(assets, tree.archetype, 'aerialRoot')) boxes.push(...decor.roots.map((r) => rootBox(r, look)));
  if (hasSlot(assets, tree.archetype, 'hollow')) boxes.push(...decor.hollows.map((h) => hollowBox(h, look)));
  for (const { x, y, width, height } of boxes) g.rect(x, y, width, height);
  const bark = hasSlot(assets, tree.archetype, 'trunk') && trunk.length > 0;
  if (bark) {
    const { width, height } = specs.species.trunk;
    const step = barkTileHeight(look, tree.archetype, height / width);
    const top = trunk[trunk.length - 1]!.y;
    for (let k = Math.floor(trunk[0]!.y / step); k * step >= top; k--) {
      const at = trunkAt(tree, groundY - k * step);
      line(g, [[at.x - at.halfWidth, k * step], [at.x + at.halfWidth, k * step]]);
    }
  }
  if (bark || boxes.length > 0) g.stroke({ width: s.shapeWidth, color: parseHex(s.picture), alpha });

  // Surfaces last, over everything else.
  for (const b of branches) line(g, b.points.map((p, i) => [p.x, p.y - b.widths[i]! / 2]));
  if (ground) line(g, [[-ground.halfWidth, groundY], [ground.halfWidth, groundY]]);
  if (ground || branches.length > 0) g.stroke({ width: s.collisionWidth, color: parseHex(s.collision), alpha });
}

/** Whether the species has a picture slot for a part, in every biome or in just one. */
function hasSlot(assets: AssetsConfig, species: ArchetypeId, part: SpeciesPart): boolean {
  const pictures = assets.species[species];
  return Boolean(pictures[part]) || Object.values(pictures.byBiome).some((own) => own[part]);
}

function line(g: Graphics, points: readonly (readonly [number, number])[]): void {
  points.forEach(([x, y], k) => (k === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
}
