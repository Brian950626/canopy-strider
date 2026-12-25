/**
 * Healing potions waiting on the branches (render.config.json `potionView`): a round glass flask
 * with a cork, red inside with a white cross and rising bubbles, in a soft glow that breathes.
 * It stands still where buffs float and turn, so the two are told apart from afar.
 */
import { Container, Graphics, GraphicsContext, GraphicsPath } from 'pixi.js';
import type { RenderConfig } from '../config';
import { lerpColor, parseHex } from '../core/Color';
import { TAU, clamp } from '../core/MathUtils';
import type { PotionSpot } from '../world/Potions';
import type { ViewRect } from './AmbientParticles';
import { softEllipse, softFill, softShapes } from './SoftShapes';

export type PotionStyle = RenderConfig['potionView'];

/** The box the flask is drawn in, px; `size` is its height in the world. */
const BOX = 24;
const GLASS = 'M9.6 4.6 L9.6 8.7 C6.7 9.7 4.6 12.4 4.6 15.6 C4.6 19.7 7.9 23 12 23 C16.1 23 19.4 19.7 19.4 15.6 C19.4 12.4 17.3 9.7 14.4 8.7 L14.4 4.6 Z';
const LIQUID = 'M6.6 13.2 L17.4 13.2 C17.8 13.9 18 14.7 18 15.6 C18 18.9 15.3 21.6 12 21.6 C8.7 21.6 6 18.9 6 15.6 C6 14.7 6.2 13.9 6.6 13.2 Z';
const SHINE = 'M7.4 14 C6.9 16 7.3 18.1 8.7 19.7 L9.5 19 C8.5 17.7 8.1 16 8.5 14.3 Z';
/** Where the bubbles rise, in the same box. */
const [BUBBLES_FROM, BUBBLES_TO, BUBBLES_REACH] = [20.6, 13.8, 3.6];
const WHITE = 0xffffff;

export class PotionRenderer {
  readonly view = new Container({ label: 'potions' });
  private readonly glow = new Graphics({ label: 'potion-glow' });
  private readonly bubbles = new Graphics({ label: 'potion-bubbles' });
  /** By spot, not by its id: another tree has other potions under the same ids. */
  private readonly flasks = new Map<PotionSpot, Graphics>();
  /** One drawing, shared by every flask. */
  private flask: GraphicsContext | null = null;

  constructor(private readonly style: PotionStyle) {
    this.view.addChild(this.glow, this.bubbles);
  }

  render(spots: readonly PotionSpot[], isTaken: (id: number) => boolean, view: ViewRect, time: number): void {
    const s = this.style;
    const margin = Math.max(s.glowRadius, s.size);
    const unit = s.size / BOX;
    const [glow, bubbles] = [this.glow.clear(), this.bubbles.clear()];
    const soft = softShapes(1);
    const shown = new Set<PotionSpot>();
    for (const spot of spots) {
      if (isTaken(spot.id) || spot.x < view.left - margin || spot.x > view.right + margin || spot.y < view.top - margin || spot.y > view.bottom + margin) continue;
      shown.add(spot);
      const phase = time * s.pulseSpeed + spot.id * 0.37;
      const breath = 1 + Math.sin(phase * TAU) * s.pulseAmount;
      (this.flasks.get(spot) ?? this.add(spot)).position.set(spot.x, spot.y);
      softEllipse(glow, soft, spot.x, spot.y, s.glowRadius * breath, s.glowRadius * breath);
      glow.fill(softFill(soft.disc, parseHex(s.liquidColor), clamp(s.glowAlpha * breath, 0, 1)));
      for (let i = 0; i < Math.round(s.bubbleCount); i++) {
        const t = (time * s.bubbleSpeed + i / s.bubbleCount + spot.id * 0.21) % 1;
        const x = Math.sin((i + 1) * 2.4 + t * 5) * BUBBLES_REACH;
        const y = BUBBLES_FROM + (BUBBLES_TO - BUBBLES_FROM) * t - BOX / 2;
        bubbles.circle(spot.x + x * unit, spot.y + y * unit, (0.35 + 0.35 * t) * unit).fill({ color: WHITE, alpha: 0.75 * Math.sin(Math.PI * t) });
      }
    }
    for (const [spot, flask] of this.flasks) {
      if (shown.has(spot)) continue;
      flask.destroy();
      this.flasks.delete(spot);
    }
  }

  /** Draw every flask again (after a DevPanel edit). */
  restyle(): void {
    for (const flask of this.flasks.values()) flask.destroy();
    this.flasks.clear();
    this.flask?.destroy();
    this.flask = null;
  }

  private add(spot: PotionSpot): Graphics {
    this.flask ??= this.draw();
    const flask = new Graphics({ context: this.flask, label: 'potion' });
    this.flasks.set(spot, flask);
    this.view.addChildAt(flask, this.view.getChildIndex(this.bubbles)); // the bubbles are inside it
    return flask;
  }

  private draw(): GraphicsContext {
    const s = this.style;
    const [glass, liquid, cork] = [s.glassColor, s.liquidColor, s.corkColor].map(parseHex) as [number, number, number];
    const unit = s.size / BOX;
    const line = 1.1;
    const g = new GraphicsContext().setTransform(unit, 0, 0, unit, (-BOX / 2) * unit, (-BOX / 2) * unit);
    g.path(new GraphicsPath(GLASS)).fill({ color: lerpColor(glass, 0x000000, 0.55), alpha: 0.55 });
    g.path(new GraphicsPath(LIQUID)).fill(liquid);
    g.ellipse(12, 13.2, 5.4, 0.9).fill(lerpColor(liquid, WHITE, 0.4));
    g.rect(11.05, 14.9, 1.9, 5.4).rect(9.3, 16.65, 5.4, 1.9).fill(WHITE);
    g.path(new GraphicsPath(SHINE)).fill({ color: WHITE, alpha: 0.6 });
    g.path(new GraphicsPath(GLASS)).stroke({ width: line, color: glass, join: 'round' });
    g.roundRect(8.7, 3.6, 6.6, 1.9, 0.8).fill(glass);
    g.roundRect(9.7, 0.7, 4.6, 3.1, 0.8).fill(cork);
    return g.resetTransform();
  }
}
