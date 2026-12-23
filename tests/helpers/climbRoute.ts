/**
 * Conservative route search shared by the tree tests (one finite tree) and the endless tests
 * (stacked chunks with id offsets: ids are looked up by Map, never as array indices).
 *
 * How high a climber gets: grapple only within maxRange minus a margin, from where it hangs
 * reeled all the way in (swing.minLength under an anchor), or from a footing (the swamp, or the
 * branch of an anchor it reached, swung up onto it): standing there, body centre half a height
 * over the top, or at the top of a jump. With `glide`, it may also glide into a gap updraft it
 * is beside, ride it to the top of its unfaded part, and from there glide down onto any branch
 * in reach below (it rose up through them: tops are one-way).
 * It starts from the swamp, or from `start` (a point to stand at). Returns the highest anchor
 * reached and the top anchor's altitude.
 *
 * It never counts on momentum, while the real player also pumps its swings and dashes. So being
 * stuck here means there is no easy way up, not that the player cannot climb the tree.
 */
import { createConfig } from '../../src/config';
import type { TreeData } from '../../src/world/TreeGenerator';

/** The route test only counts anchors this much closer than the grapple's full range. */
export const ROUTE_MARGIN = 60;

export function climbRoute(tree: TreeData, glide: boolean, start?: { x: number; y: number }): { highest: number; top: number; reach: number } {
  const { grapple, player, swing, wind } = createConfig().physics;
  const reach = grapple.maxRange - ROUTE_MARGIN;
  /** How far a standing jump lifts the climber. */
  const jump = player.jumpSpeed ** 2 / (2 * player.gravity);
  const alt = (a: { y: number }) => tree.groundY - a.y;
  const anchorById = new Map(tree.anchors.map((a) => [a.id, a]));
  const branchById = new Map(tree.branches.map((b) => [b.id, b]));
  const top = Math.max(...tree.anchors.map(alt));
  const reached = new Set<number>();
  const queue: number[] = [];
  const ridden = new Set<number>();
  const landed = new Set<number>();
  const standOn = (branchId: number) => {
    if (landed.has(branchId)) return;
    landed.add(branchId);
    for (const p of branchById.get(branchId)!.points) {
      hookFrom({ x: p.x, y: p.y - player.height / 2 });
      hookFrom({ x: p.x, y: p.y - player.height / 2 - jump });
    }
  };
  const hookFrom = (from: { x: number; y: number }) => {
    for (const b of tree.anchors) {
      if (reached.has(b.id) || b.y >= from.y || Math.hypot(b.x - from.x, b.y - from.y) > reach) continue;
      reached.add(b.id);
      queue.push(b.id);
    }
    if (!glide) return;
    tree.terrain.updrafts.forEach((u, i) => {
      const fade = wind.thermalEdgeFade * u.height;
      const a = alt(from);
      if (ridden.has(i) || u.strength <= 0 || Math.abs(from.x - u.x) > reach || a < u.baseAltitude + fade || a > u.baseAltitude + u.height - fade) return;
      ridden.add(i);
      const up = { x: u.x, y: tree.groundY - (u.baseAltitude + u.height - fade) };
      hookFrom(up);
      for (const b of tree.branches) {
        if (b.points.some((q) => q.y > up.y && Math.hypot(q.x - up.x, q.y - up.y) <= reach)) standOn(b.id);
      }
    });
  };
  if (start) {
    hookFrom(start);
  } else {
    // From the swamp, walk under any anchor low enough to hook, jumping if need be.
    for (const a of tree.anchors) {
      if (alt(a) - player.height / 2 - jump <= reach) {
        reached.add(a.id);
        queue.push(a.id);
      }
    }
  }
  while (queue.length > 0) {
    const a = anchorById.get(queue.pop()!)!;
    hookFrom({ x: a.x, y: a.y + swing.minLength });
    standOn(a.branchId);
  }
  const highest = reached.size > 0 ? Math.max(...[...reached].map((id) => alt(anchorById.get(id)!))) : -Infinity;
  return { highest, top, reach };
}
