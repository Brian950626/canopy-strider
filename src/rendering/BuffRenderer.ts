/**
 * Buffs waiting on the tree (render.config.json `buffView`): a dark round plate with a turning
 * ring and the buff's own sign in its own colour, bobbing in a soft glow. The signs are the
 * HUD's (src/ui/icons.ts), so what is picked up is what shows up there.
 */
import { Container, Graphics, GraphicsContext, GraphicsPath } from 'pixi.js';
import type { BuffId, BuffsConfig, RenderConfig } from '../config';
import { lerpColor, parseHex } from '../core/Color';
import { TAU, clamp } from '../core/MathUtils';
import { ICONS } from '../ui/icons';
import type { BuffSpot } from '../world/Buffs';
import type { ViewRect } from './AmbientParticles';
import { softEllipse, softFill, softShapes } from './SoftShapes';

export type BuffStyle = RenderConfig['buffView'];

/** The icons' box, px. */
const ICON_SIZE = 24;
const RING_PARTS = 3;

export class BuffRenderer {
  readonly view = new Container({ label: 'buffs' });
  /** One drawing per kind, shared by all of it. */
  private readonly plates = new Map<BuffId, GraphicsContext>();
  /** By spot, not by its id: another tree has other buffs under the same ids. */
  private readonly badges = new Map<BuffSpot, { root: Container; ring: Graphics }>();
  private readonly glow = new Graphics({ label: 'buff-glow' });

  constructor(
    private readonly style: BuffStyle,
    private readonly kinds: BuffsConfig['kinds'],
  ) {
    this.view.addChild(this.glow);
  }

  render(spots: readonly BuffSpot[], isTaken: (id: number) => boolean, view: ViewRect, time: number): void {
    const s = this.style;
    const margin = Math.max(s.glowRadius, s.radius) + s.bobAmount;
    const glow = this.glow.clear();
    const soft = softShapes(1);
    const shown = new Set<BuffSpot>();
    for (const spot of spots) {
      if (isTaken(spot.id) || spot.x < view.left - margin || spot.x > view.right + margin || spot.y < view.top - margin || spot.y > view.bottom + margin) continue;
      shown.add(spot);
      const y = spot.y + Math.sin(time * s.bobSpeed * TAU + spot.id) * s.bobAmount;
      const { root, ring } = this.badges.get(spot) ?? this.add(spot);
      root.position.set(spot.x, y);
      ring.rotation = time * s.turnSpeed * TAU;
      softEllipse(glow, soft, spot.x, y, s.glowRadius, s.glowRadius);
      glow.fill(softFill(soft.disc, parseHex(this.kinds[spot.kind].color), clamp(s.glowAlpha, 0, 1)));
    }
    for (const [spot, badge] of this.badges) {
      if (shown.has(spot)) continue;
      badge.root.destroy({ children: true });
      this.badges.delete(spot);
    }
  }

  /** Draw every badge again (after a DevPanel edit). */
  restyle(): void {
    for (const { root } of this.badges.values()) root.destroy({ children: true });
    this.badges.clear();
    for (const plate of this.plates.values()) plate.destroy();
    this.plates.clear();
  }

  private add(spot: BuffSpot): { root: Container; ring: Graphics } {
    const s = this.style;
    const color = parseHex(this.kinds[spot.kind].color);
    let plate = this.plates.get(spot.kind);
    if (!plate) {
      const scale = ((s.radius * 2) / ICON_SIZE) * 0.62 * s.glyphScale;
      plate = new GraphicsContext()
        .circle(0, 0, s.radius)
        .fill({ color: parseHex(s.plateColor), alpha: clamp(s.plateAlpha, 0, 1) })
        .setTransform(scale, 0, 0, scale, (-ICON_SIZE / 2) * scale, (-ICON_SIZE / 2) * scale)
        .path(new GraphicsPath(ICONS[spot.kind]))
        .fill(lerpColor(color, 0xffffff, 0.25))
        .resetTransform();
      this.plates.set(spot.kind, plate);
    }
    const ring = new Graphics();
    for (let i = 0; i < RING_PARTS; i++) {
      const a = (i / RING_PARTS) * TAU;
      ring.moveTo(Math.cos(a) * s.radius, Math.sin(a) * s.radius).arc(0, 0, s.radius, a, a + (TAU / RING_PARTS) * 0.78);
    }
    ring.stroke({ width: s.ringWidth, color, cap: 'round' });
    const badge = { root: new Container({ label: `buff-${spot.kind}` }), ring };
    badge.root.addChild(new Graphics(plate), ring);
    this.view.addChild(badge.root);
    this.badges.set(spot, badge);
    return badge;
  }
}
