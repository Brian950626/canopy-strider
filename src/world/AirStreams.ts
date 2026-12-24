/**
 * Air streams: ribbons of wind that rise from one side of the trunk to the other
 * (survival.config.json `streams`). Inside one, holding on costs next to nothing, the glider is
 * carried along and up, and the dash is ready sooner (SurvivalSystem applies that).
 *
 * placeStreams is deterministic for a tree; streamAt finds the one around a point. Pure.
 */
import type { StreamsConfig } from '../config';
import { clamp, lerp, type Vec2 } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import { trunkAt, type TreeData } from './TreeGenerator';

export interface AirStream {
  id: number;
  /** Centre line, in the direction it blows. */
  points: Vec2[];
  /** Half its width at the middle; it narrows to both ends. */
  radius: number;
  top: number;
  bottom: number;
}

/** Where a point is in a stream. */
export interface StreamHit {
  stream: AirStream;
  /** 1 on the centre line, 0 at the edge. */
  depth: number;
  /** The way it blows there (unit vector). */
  dirX: number;
  dirY: number;
}

const STREAM_SALT = 0x57ea;
const SEGMENTS = 20;
const MIN_SPACING = 200;
/** Share of the length over which a stream narrows, at each end. */
const TAPER = 0.18;

/** Streams between two altitudes of a tree, one per `spacing`, none where an open gap has its own updraft. */
export function placeStreams(tree: TreeData, s: StreamsConfig, from: number, to: number, seed: number): AirStream[] {
  const rng = new SeededRandom(seed ^ STREAM_SALT);
  const spacing = Math.max(s.spacing, MIN_SPACING);
  const lo = Math.max(from, s.minAltitude);
  const out: AirStream[] = [];
  for (let i = 0; lo + (i + 1) * spacing <= to; i++) {
    // Every number is drawn each time, so that one stream never moves the next.
    const start = lo + (i + rng.range(0.15, 0.6)) * spacing;
    const side = rng.chance(0.5) ? 1 : -1;
    const reach = s.reach * rng.range(0.8, 1.15);
    const end = start + s.rise;
    if (tree.terrain.gaps.some((g) => end > g.from && start < g.to)) continue;
    const [low, high] = [trunkAt(tree, start), trunkAt(tree, end)];
    const p0 = { x: low.x - side * (low.halfWidth + reach), y: tree.groundY - start };
    const p2 = { x: high.x + side * (high.halfWidth + reach), y: tree.groundY - end };
    const p1 = { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 + s.sag };
    const points = Array.from({ length: SEGMENTS + 1 }, (_, k) => {
      const t = k / SEGMENTS;
      return { x: lerp(lerp(p0.x, p1.x, t), lerp(p1.x, p2.x, t), t), y: lerp(lerp(p0.y, p1.y, t), lerp(p1.y, p2.y, t), t) };
    });
    const ys = points.map((p) => p.y);
    const radius = Math.max(s.width / 2, 1);
    out.push({ id: i, points, radius, top: Math.min(...ys) - radius, bottom: Math.max(...ys) + radius });
  }
  return out;
}

/** Half the width at a share of the length. */
export function streamRadius(stream: AirStream, t: number): number {
  return stream.radius * clamp(Math.min(t, 1 - t) / TAPER, 0, 1) ** 0.5;
}

/** The stream around a point, the one it is deepest in; null: still air. */
export function streamAt(streams: readonly AirStream[], x: number, y: number): StreamHit | null {
  let best: StreamHit | null = null;
  for (const stream of streams) {
    if (y < stream.top || y > stream.bottom) continue;
    for (let i = 1; i < stream.points.length; i++) {
      const [a, b] = [stream.points[i - 1]!, stream.points[i]!];
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const length = Math.hypot(dx, dy);
      if (length === 0) continue;
      const u = clamp(((x - a.x) * dx + (y - a.y) * dy) / length ** 2, 0, 1);
      const radius = streamRadius(stream, (i - 1 + u) / (stream.points.length - 1));
      const depth = radius > 0 ? 1 - Math.hypot(x - a.x - dx * u, y - a.y - dy * u) / radius : 0;
      if (depth > (best?.depth ?? 0)) best = { stream, depth, dirX: dx / length, dirY: dy / length };
    }
  }
  return best;
}
