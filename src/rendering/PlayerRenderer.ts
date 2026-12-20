/**
 * Draws the wind-walker, its grapple vine and the aim reticle with PixiJS v8 Graphics.
 *
 * The body shape is rebuilt only when its style or size changes (rebuild()); each frame
 * only moves it and redraws the few dynamic lines (vine, scarf, reticle), all at the
 * interpolated render position so they stay smooth on high refresh rate displays.
 */
import { Container, Graphics } from 'pixi.js';
import type { GrappleConfig, PlayerConfig, RenderConfig } from '../config';
import type { Vec2 } from '../core/MathUtils';
import type { PlayerEntity } from '../entities/player/PlayerEntity';

export interface PlayerRenderSettings {
  player: Pick<PlayerConfig, 'width' | 'height'>;
  grapple: Pick<GrappleConfig, 'maxRange'>;
}

export class PlayerRenderer {
  readonly view = new Container({ label: 'player' });

  private readonly rangeLayer = new Graphics({ label: 'grapple-range' });
  private readonly ropeLayer = new Graphics({ label: 'vine' });
  private readonly figure = new Container({ label: 'figure' });
  private readonly scarfLayer = new Graphics({ label: 'scarf' });
  private readonly bodyLayer = new Graphics({ label: 'body' });
  private readonly aimLayer = new Graphics({ label: 'aim' });
  private readonly scratch: Vec2 = { x: 0, y: 0 };

  constructor(
    private readonly style: RenderConfig,
    private readonly settings: PlayerRenderSettings,
  ) {
    this.figure.addChild(this.scarfLayer, this.bodyLayer);
    // The vine is drawn over the figure so it visibly ends in the player's hands.
    this.view.addChild(this.rangeLayer, this.figure, this.ropeLayer, this.aimLayer);
    this.rebuild();
  }

  /** Redraw the body shape after a colour or size change. */
  rebuild(): void {
    const s = this.style.player;
    const { width, height } = this.settings.player;
    const g = this.bodyLayer;
    const top = -height / 2;
    const headY = top + s.headRadius;
    g.clear();
    // Cloak, with its back half in shade (the figure is mirrored to face left).
    g.roundRect(-width / 2, headY, width, height - s.headRadius, s.cornerRadius).fill(s.cloak);
    g.roundRect(-width / 2, headY, width / 2, height - s.headRadius, s.cornerRadius).fill(s.cloakShade);
    // Hood and face.
    g.circle(0, headY, s.headRadius * 1.15).fill(s.cloak);
    g.circle(s.headRadius * 0.25, headY + s.headRadius * 0.1, s.headRadius * 0.8).fill(s.skin);
    g.circle(s.headRadius * 0.55, headY, s.headRadius * 0.16).fill(s.eye);
  }

  render(entity: PlayerEntity, alpha: number, time: number): void {
    const pos = entity.renderPosition(alpha, this.scratch);
    const { vel, facing } = entity.body;

    this.figure.position.set(pos.x, pos.y);
    this.figure.scale.x = facing;
    this.drawScarf(vel, facing, time);
    this.drawRange(pos, entity);
    this.drawVine(entity, alpha);
    this.drawAim(entity);
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }

  private drawScarf(vel: Vec2, facing: -1 | 1, time: number): void {
    const s = this.style.player;
    const g = this.scarfLayer;
    g.clear();
    if (s.scarfLength <= 0 || s.scarfWidth <= 0) return;

    const neckY = -this.settings.player.height / 2 + s.headRadius * 1.9;
    // Local space is mirrored by `facing`, so mirror the velocity too.
    const speed = Math.hypot(vel.x, vel.y);
    let dx = -0.35;
    let dy = 1;
    if (speed > s.scarfTrailSpeed) {
      dx = (-vel.x * facing) / speed;
      dy = -vel.y / speed;
    }
    const len = Math.hypot(dx, dy);
    dx /= len;
    dy /= len;
    const wave = Math.sin(time * s.scarfFlutterSpeed) * s.scarfFlutterAmount * s.scarfLength;
    const endX = dx * s.scarfLength - dy * wave;
    const endY = neckY + dy * s.scarfLength + dx * wave;
    const ctrlX = dx * s.scarfLength * 0.5 + dy * wave;
    const ctrlY = neckY + dy * s.scarfLength * 0.5 - dx * wave;
    g.moveTo(0, neckY).quadraticCurveTo(ctrlX, ctrlY, endX, endY);
    g.stroke({ width: s.scarfWidth, color: s.scarf, cap: 'round', join: 'round' });
  }

  private drawRange(pos: Vec2, entity: PlayerEntity): void {
    const a = this.style.aim;
    const g = this.rangeLayer;
    g.clear();
    if (entity.anchor || a.rangeAlpha <= 0) return;
    g.circle(pos.x, pos.y, this.settings.grapple.maxRange).stroke({ width: a.width, color: a.color, alpha: a.rangeAlpha });
  }

  private drawVine(entity: PlayerEntity, alpha: number): void {
    const r = this.style.rope;
    const g = this.ropeLayer;
    g.clear();
    const rope = entity.rope;
    if (!entity.anchor || rope.pointCount < 2) return;

    const p = this.scratch;
    const trace = () => {
      for (let i = 0; i < rope.pointCount; i++) {
        rope.point(i, alpha, p);
        if (i === 0) g.moveTo(p.x, p.y);
        else g.lineTo(p.x, p.y);
      }
    };
    if (r.shadeWidth > 0) {
      trace();
      g.stroke({ width: r.shadeWidth, color: r.shade, alpha: r.alpha, cap: 'round', join: 'round' });
    }
    trace();
    g.stroke({ width: r.width, color: r.color, alpha: r.alpha, cap: 'round', join: 'round' });
  }

  private drawAim(entity: PlayerEntity): void {
    const a = this.style.aim;
    const g = this.aimLayer;
    g.clear();
    const target = entity.aimTarget;
    if (!target || entity.anchor) return;
    g.circle(target.x, target.y, a.radius);
    const tick = a.radius * 0.45;
    for (const [ux, uy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      g.moveTo(target.x + ux * a.radius, target.y + uy * a.radius);
      g.lineTo(target.x + ux * (a.radius + tick), target.y + uy * (a.radius + tick));
    }
    g.stroke({ width: a.width, color: a.color, alpha: a.alpha, cap: 'round' });
  }
}
