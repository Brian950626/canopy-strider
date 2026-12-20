/**
 * Debug view of the WindField (DevPanel -> Wind -> show wind): thermal columns as tinted
 * bands and a grid of arrows showing the wind at the current simulation time.
 *
 * Redrawn every frame while visible, only over the part of the world on screen, so it
 * stays cheap; hidden it costs nothing.
 */
import { Container, Graphics } from 'pixi.js';
import type { RenderConfig } from '../config';
import type { Vec2 } from '../core/MathUtils';
import type { WindField } from '../physics/WindField';

export interface WorldRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Arrow head length as a fraction of the arrow, and its half-angle in radians. */
const HEAD_FRACTION = 0.3;
const HEAD_ANGLE = 0.45;
/** Never draw more than this many arrows per axis, whatever the grid spacing. */
const MAX_ARROWS_PER_AXIS = 80;

export class WindRenderer {
  readonly view = new Container({ label: 'wind-debug' });
  private readonly thermalLayer = new Graphics({ label: 'thermals' });
  private readonly arrowLayer = new Graphics({ label: 'wind-arrows' });
  private readonly sample: Vec2 = { x: 0, y: 0 };

  constructor(private readonly style: RenderConfig['wind']) {
    this.view.addChild(this.thermalLayer, this.arrowLayer);
    this.view.visible = false;
  }

  set visible(visible: boolean) {
    this.view.visible = visible;
  }

  render(field: WindField, groundY: number, time: number, rect: WorldRect): void {
    if (!this.view.visible) return;
    const s = this.style;

    const t = this.thermalLayer;
    t.clear();
    for (const column of field.thermals) {
      const top = groundY - (column.baseAltitude + column.height);
      if (top > rect.bottom || groundY - column.baseAltitude < rect.top) continue;
      t.rect(column.x - column.radius, top, column.radius * 2, column.height);
    }
    t.fill({ color: s.thermalColor, alpha: s.thermalAlpha });

    const a = this.arrowLayer;
    a.clear();
    const spacing = Math.max(
      s.gridSpacing,
      (rect.right - rect.left) / MAX_ARROWS_PER_AXIS,
      (rect.bottom - rect.top) / MAX_ARROWS_PER_AXIS,
      1,
    );
    const x0 = Math.floor(rect.left / spacing) * spacing;
    const y0 = Math.floor(rect.top / spacing) * spacing;
    for (let y = y0; y <= rect.bottom; y += spacing) {
      for (let x = x0; x <= rect.right; x += spacing) {
        const w = field.sample(x, y, time, this.sample);
        const ex = x + w.x * s.arrowScale;
        const ey = y + w.y * s.arrowScale;
        const length = Math.hypot(ex - x, ey - y);
        if (length < 1) continue;
        const angle = Math.atan2(ey - y, ex - x);
        const head = length * HEAD_FRACTION;
        a.moveTo(x, y).lineTo(ex, ey);
        a.moveTo(ex, ey).lineTo(ex - head * Math.cos(angle - HEAD_ANGLE), ey - head * Math.sin(angle - HEAD_ANGLE));
        a.moveTo(ex, ey).lineTo(ex - head * Math.cos(angle + HEAD_ANGLE), ey - head * Math.sin(angle + HEAD_ANGLE));
      }
    }
    a.stroke({ width: s.arrowWidth, color: s.arrowColor, alpha: s.alpha, cap: 'round' });
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
