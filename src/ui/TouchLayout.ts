/**
 * How a touch screen is shared out (touch.config.json): the controls where the thumbs are, the
 * HUD in what is left, all clear of the notch, the round corners and the home bar. Pure numbers in
 * screen px, so that tests can check many screens; TouchLayer and main.ts put things there.
 *
 *   status            pause mute       Upright, the chain and the banners go under the status panel,
 *   |                                  for want of room beside it. The altitude bar stands between
 *   |  ( )              (vine)         the left edge and the stick.
 *   | (stick)     (dash) (jump)
 */
import type { TouchConfig } from '../config';
import { clamp, type Vec2 } from '../core/MathUtils';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Circle {
  x: number;
  y: number;
  r: number;
}

export interface TouchLayout {
  /** Size of the controls against the numbers in the config. */
  scale: number;
  /** A finger that lands here takes the stick. */
  zone: Box;
  /** The stick at rest. */
  stick: Circle;
  vine: Circle;
  jump: Circle;
  dash: Circle;
  pause: Circle;
  mute: Circle;
  /** The status panel: its top left corner, and its size against the desktop's. */
  panel: Vec2 & { scale: number };
  /** The altitude bar's middle, and its lower end. */
  bar: { x: number; bottom: number };
  /** The opening tip: distances from the sides and the bottom of the screen. */
  tip: { left: number; right: number; bottom: number };
}

/** The vine button stands over jump and dash, this far round from jump: near to both. */
const VINE_ANGLE = Math.PI / 3;

/** How far to step back so that a small screen still shows `view.width` x `view.height` of the world; 1 when it does anyway. */
export function fitZoom(width: number, height: number, view: TouchConfig['view']): number {
  return clamp(Math.min(width / Math.max(view.width, 1), height / Math.max(view.height, 1)), view.minZoom, 1);
}

/** `panelWidth`: the status panel's at full size. */
export function touchLayout(width: number, height: number, insets: Insets, cfg: TouchConfig, panelWidth: number): TouchLayout {
  const { size, hud } = cfg;
  const scale = clamp(Math.min(width, height) / Math.max(size.shortSide, 1), size.min, size.max);
  const px = (v: number) => v * scale;
  // Upright, thumbs reach the lowest corner badly.
  const floor = height - insets.bottom - px(size.edge) - (height > width ? px(size.lift) : 0);

  const radius = px(cfg.stick.radius);
  const stick = { x: insets.left + size.stickEdge + radius, y: floor - radius, r: radius };
  const pad = radius + px(size.zonePad);
  const zone = { left: 0, top: stick.y - pad, right: stick.x + pad, bottom: height };

  const jump = { x: width - insets.right - px(size.edge + size.jump), y: floor - px(size.jump), r: px(size.jump) };
  const dash = { x: jump.x - px(size.jump + size.gap + size.dash), y: floor - px(size.dash), r: px(size.dash) };
  const over = px(size.jump + size.gap + size.vine);
  const vine = { x: jump.x - over * Math.cos(VINE_ANGLE), y: jump.y - over * Math.sin(VINE_ANGLE), r: px(size.vine) };

  const panel = { x: insets.left + hud.edge, y: insets.top + hud.edge, scale: clamp(Math.min(width, height) / Math.max(hud.fullSide, 1), hud.scale, 1) };
  const r = Math.max(px(size.corner), size.corner);
  const pause = { x: width - insets.right - hud.edge - r, y: insets.top + hud.edge + r, r };
  const step = r * 2 + hud.gap;
  const beside = pause.x - step - r > panel.x + panelWidth * panel.scale + hud.gap;
  const mute = beside ? { x: pause.x - step, y: pause.y, r } : { x: pause.x, y: pause.y + step, r };

  const upright = height >= width;
  return {
    scale, zone, stick, vine, jump, dash, pause, mute, panel,
    bar: { x: insets.left + hud.barX, bottom: height - insets.bottom - hud.barBottom },
    tip: upright
      ? { left: insets.left + hud.edge, right: insets.right + hud.edge, bottom: height - Math.min(zone.top, vine.y - vine.r) + hud.gap }
      : { left: zone.right + hud.gap, right: width - dash.x + dash.r + hud.gap, bottom: insets.bottom + hud.edge },
  };
}

export interface HudPlaces {
  /** Middle of the chain and of the banners. */
  x: number;
  /** Upper edge of the chain. */
  comboY: number;
  /** Middle of the banner, and the widest it may be. */
  bannerY: number;
  bannerWidth: number;
  /** The first chip's upper edge, the side of the screen the chips keep to and how far from it. */
  chips: { side: 'left' | 'right'; edge: number; top: number };
}

/** Where the rest of the HUD goes around the status panel, whose height changes with what it says. */
export function hudPlaces(width: number, height: number, insets: Insets, panel: Box, layout: TouchLayout, cfg: TouchConfig): HudPlaces {
  const { hud } = cfg;
  const from = panel.right + hud.gap;
  const to = Math.min(layout.mute.x, layout.pause.x) - layout.pause.r - hud.gap;
  // Upright, or in a window too narrow for anything beside the panel: under it.
  if (height >= width || to - from < hud.comboHalf) {
    const comboY = panel.bottom + hud.gap;
    const below = comboY + hud.comboRoom;
    return {
      x: (insets.left + width - insets.right) / 2, comboY, bannerY: below + hud.bannerRoom / 2, bannerWidth: width - insets.left - insets.right - hud.edge * 2,
      chips: { side: 'left', edge: layout.stick.x - layout.stick.r, top: below + hud.bannerRoom + hud.gap },
    };
  }
  // On its side: between the panel and the corner buttons, in the middle of the screen if that leaves room.
  const half = Math.min(hud.comboHalf, (to - from) / 2);
  const x = clamp(width / 2, from + half, to - half);
  const comboY = insets.top + hud.comboTop;
  return {
    x, comboY, bannerY: comboY + hud.comboRoom + hud.bannerRoom / 2, bannerWidth: Math.min(x - from, to - x) * 2,
    chips: { side: 'right', edge: insets.right + hud.edge, top: Math.max(layout.mute.y, layout.pause.y) + layout.pause.r + hud.gap },
  };
}
