/**
 * Draws the wind-walker, its glider, grapple vine, afterimages and the aim reticle with
 * PixiJS v8 Graphics.
 *
 * The body and glider shapes are rebuilt only when their style or size changes (rebuild());
 * each frame only moves them and redraws the few dynamic lines (vine, scarf, reticle,
 * ghosts), all at the interpolated render position so they stay smooth at any refresh rate.
 *
 * With her pictures loaded (PlayerPictures), Aoi takes the place of the body, scarf, glider and
 * ghosts drawn here; the vine and the reticle stay. Without them nothing here changes.
 */
import { Container, Graphics } from 'pixi.js';
import type { PictureSource } from '../assets/AssetLoader';
import type { GrappleConfig, PlayerConfig, RenderConfig } from '../config';
import type { Vec2 } from '../core/MathUtils';
import type { PlayerEntity } from '../entities/player/PlayerEntity';
import type { Ghost, Squash } from './JuicyEffects';
import { PlayerPictures } from './PlayerPictures';

export interface PlayerRenderSettings {
  player: Pick<PlayerConfig, 'width' | 'height' | 'runSpeed'>;
  grapple: Pick<GrappleConfig, 'maxRange'>;
}

export class PlayerRenderer {
  readonly view = new Container({ label: 'player' });

  private readonly rangeLayer = new Graphics({ label: 'grapple-range' });
  private readonly ropeLayer = new Graphics({ label: 'vine' });
  /** figure (at the squash pivot) > axis (θ) > scale (along, across) > unaxis (-θ) > offset > mirror. */
  private readonly figure = new Container({ label: 'figure' });
  private readonly squashAxis = new Container({ label: 'squash-axis' });
  private readonly squashScale = new Container({ label: 'squash-scale' });
  private readonly squashUnaxis = new Container({ label: 'squash-unaxis' });
  private readonly mirror = new Container({ label: 'mirror' });
  private readonly scarfLayer = new Graphics({ label: 'scarf' });
  private readonly bodyLayer = new Graphics({ label: 'body' });
  private readonly gliderLayer = new Graphics({ label: 'glider' });
  private readonly trailLayer = new Graphics({ label: 'afterimages' });
  private readonly aimLayer = new Graphics({ label: 'aim' });
  private readonly pictures: PlayerPictures | null;
  private readonly scratch: Vec2 = { x: 0, y: 0 };

  constructor(
    private readonly style: RenderConfig,
    private readonly settings: PlayerRenderSettings,
    pictures?: PictureSource,
  ) {
    this.pictures = pictures ? new PlayerPictures(pictures, settings.player) : null;
    // Squash and stretch act in world orientation, outside the facing mirror, so diagonal
    // stretches do not flip when the player turns.
    this.mirror.addChild(this.scarfLayer, this.bodyLayer, this.gliderLayer);
    if (this.pictures) this.mirror.addChild(this.pictures.view);
    this.squashUnaxis.addChild(this.mirror);
    this.squashScale.addChild(this.squashUnaxis);
    this.squashAxis.addChild(this.squashScale);
    this.figure.addChild(this.squashAxis);
    // Afterimages sit behind the figure; the vine is drawn over it so it ends in the hands.
    this.view.addChild(this.rangeLayer, this.trailLayer, this.figure, this.ropeLayer, this.aimLayer);
    if (this.pictures) this.view.addChildAt(this.pictures.trail, this.view.getChildIndex(this.figure));
    this.rebuild();
  }

  /** Whether Aoi is on screen or the drawn figure, for the DevPanel. */
  get figureInfo(): string {
    return this.pictures?.info ?? '程式繪圖';
  }

  /** After a respawn or teleport: she starts from rest. */
  reset(): void {
    this.pictures?.reset();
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
    this.rebuildGlider();
  }

  /** Canopy above the head with two struts down to the shoulders, in figure space. */
  private rebuildGlider(): void {
    const s = this.style.glider;
    const g = this.gliderLayer;
    const half = s.span / 2;
    const base = -this.settings.player.height / 2 - s.lift;
    const shoulderY = -this.settings.player.height / 2 + this.style.player.headRadius * 2;
    g.clear();
    g.moveTo(-half, base).quadraticCurveTo(0, base - s.depth * 2, half, base).quadraticCurveTo(0, base - s.depth * 0.6, -half, base);
    g.fill(s.canopy);
    g.moveTo(0, base - s.depth * 0.6).quadraticCurveTo(half * 0.5, base - s.depth * 0.9, half, base).quadraticCurveTo(half * 0.5, base - s.depth * 0.5, 0, base - s.depth * 0.6);
    g.fill(s.canopyShade);
    g.moveTo(-half * 0.8, base).lineTo(0, shoulderY).lineTo(half * 0.8, base);
    g.stroke({ width: s.strutWidth, color: s.strut, cap: 'round', join: 'round' });
  }

  /** `fit`: how far a small touch screen steps back (TouchLayer); the reticle keeps its size on the screen. */
  render(entity: PlayerEntity, alpha: number, time: number, ghosts: readonly Ghost[] = [], squash?: Readonly<Squash>, fit = 1): void {
    const pos = entity.renderPosition(alpha, this.scratch);
    const { vel, facing } = entity.body;

    const painted = this.pictures?.update(entity, pos) ?? false;
    // Pivot: the feet for landings (the soles stay on the ground), the centre for dashes.
    // On the vine the point where it ends must not move, so pivot there: Aoi's hands or the centre.
    const atFeet = !entity.anchor && (!squash || squash.pivot === 'feet');
    const pivot = this.pictures?.hand ?? { x: 0, y: atFeet ? this.settings.player.height / 2 : 0 };
    this.figure.position.set(pos.x + pivot.x, pos.y + pivot.y);
    this.mirror.position.set(-pivot.x, -pivot.y);
    this.mirror.scale.x = facing;
    const angle = squash?.angle ?? 0;
    this.squashAxis.rotation = angle;
    this.squashUnaxis.rotation = -angle;
    this.squashScale.scale.set(squash?.along ?? 1, squash?.across ?? 1);
    this.bodyLayer.visible = this.scarfLayer.visible = !painted;
    const gliding = entity.state === 'gliding' && !painted;
    this.gliderLayer.visible = gliding;
    // Pitch the canopy with the flight path (mirrored figure space, so |vx|), within maxPitch:
    // rising straight up in a thermal must not stand the wing on its side.
    if (gliding) {
      const max = this.style.glider.maxPitch;
      this.gliderLayer.rotation = Math.max(-max, Math.min(max, Math.atan2(vel.y, Math.abs(vel.x))));
    }
    this.drawTrail(painted ? [] : ghosts);
    if (painted) this.pictures?.drawTrail(ghosts, this.style.juice.trailLifetime, this.style.juice.trailAlpha, this.style.player.cloak);
    else this.drawScarf(vel, facing, time);
    this.drawRange(pos, entity);
    this.drawVine(entity, alpha);
    this.drawAim(entity, fit);
  }

  destroy(): void {
    this.view.destroy({ children: true });
    this.pictures?.destroy();
  }

  private drawTrail(ghosts: readonly Ghost[]): void {
    const g = this.trailLayer;
    g.clear();
    const j = this.style.juice;
    if (ghosts.length === 0 || j.trailLifetime <= 0) return;
    const { width, height } = this.settings.player;
    const head = this.style.player.headRadius;
    for (const ghost of ghosts) {
      const fade = 1 - ghost.age / j.trailLifetime;
      if (fade <= 0) continue;
      const alpha = j.trailAlpha * fade;
      g.roundRect(ghost.x - width / 2, ghost.y - height / 2 + head, width, height - head, this.style.player.cornerRadius);
      g.fill({ color: this.style.player.cloak, alpha });
      g.circle(ghost.x, ghost.y - height / 2 + head, head * 1.15);
      g.fill({ color: this.style.player.cloak, alpha });
    }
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
    // It ends at the body's centre, or in Aoi's hands a little nearer the anchor.
    const hand = this.pictures?.hand ?? null;
    const end = rope.point(rope.pointCount - 1, alpha);
    const reach = hand ? Math.hypot(hand.x, hand.y) : 0;
    const trace = () => {
      for (let i = 0; i < rope.pointCount; i++) {
        rope.point(i, alpha, p);
        if (i === 0) g.moveTo(p.x, p.y);
        else if (!hand || Math.hypot(p.x - end.x, p.y - end.y) > reach) g.lineTo(p.x, p.y);
      }
      if (hand) g.lineTo(end.x + hand.x, end.y + hand.y);
    };
    if (r.shadeWidth > 0) {
      trace();
      g.stroke({ width: r.shadeWidth, color: r.shade, alpha: r.alpha, cap: 'round', join: 'round' });
    }
    trace();
    g.stroke({ width: r.width, color: r.color, alpha: r.alpha, cap: 'round', join: 'round' });
  }

  private drawAim(entity: PlayerEntity, fit: number): void {
    const a = this.style.aim;
    const radius = a.radius / fit;
    const g = this.aimLayer;
    g.clear();
    const target = entity.aimTarget;
    if (!target || entity.anchor) return;
    g.circle(target.x, target.y, radius);
    const tick = radius * 0.45;
    for (const [ux, uy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      g.moveTo(target.x + ux * radius, target.y + uy * radius);
      g.lineTo(target.x + ux * (radius + tick), target.y + uy * (radius + tick));
    }
    g.stroke({ width: a.width / fit, color: a.color, alpha: a.alpha, cap: 'round' });
  }
}
