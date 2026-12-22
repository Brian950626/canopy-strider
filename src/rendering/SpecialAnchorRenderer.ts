/**
 * World-space drawing of the special anchors (render.config.json `specialAnchorView`), over
 * the tree's plain anchor dots, which TreeRenderer leaves out for these anchors:
 * - spring bud: a green coil that bobs while ready, an uncoiled dim sprout while it re-coils;
 * - dead twig: a grey forked twig; cracking, it shakes and glowing cracks grow along it;
 *   broken, a faint ghost with a ring filling back in as it regrows;
 * - copper blossom: copper petals round a bright centre, a charge ring filling with the storm,
 *   and flickering arcs once fully charged.
 * Events add short expanding rings (a spring's fling, a snap, a strike drawn, a discharge).
 * specialLook, specialScale and SpecialBursts are the pure parts.
 */
import { Container, Graphics } from 'pixi.js';
import type { RenderConfig, SpecialAnchorsConfig } from '../config';
import { parseHex } from '../core/Color';
import type { EventBus } from '../core/EventBus';
import type { GameEvents } from '../core/GameEvents';
import { TAU, clamp } from '../core/MathUtils';
import type { SpecialState } from '../world/SpecialAnchors';
import type { ViewRect } from './AmbientParticles';

export type SpecialStyle = RenderConfig['specialAnchorView'];

export interface SpecialLook {
  /** 1 normally; deadwoodGhostAlpha for a broken twig. */
  alpha: number;
  /** A cracking twig: 0 just hooked .. 1 about to snap. */
  crack: number;
  /** A cracking twig's sideways shake, px (at most deadwoodShake). */
  shakeX: number;
  /** A broken twig: 0 just snapped .. 1 regrown. */
  regrow: number;
  /** A spring bud is ready to fling. */
  coiled: boolean;
  /** A rod's charge, 0..1. */
  charge: number;
  /** Arcs to flicker round a fully charged rod. */
  arcs: number;
}

// Safety caps against DevPanel typos, not tuning parameters.
const MAX_PETALS = 16;
const MAX_ARCS = 12;
const MAX_COIL_TURNS = 8;
const COIL_SEGMENTS_PER_TURN = 10;
const MAX_BURSTS = 32;
/** Shake frequency of a cracking twig, rising as it nears the snap (rad/s at crack 0 and 1). */
const SHAKE_RATE_MIN = 30;
const SHAKE_RATE_MAX = 70;
/** Spring bob rate, rad/s. */
const BOB_RATE = 4;
/** View culling margin round each special, world px at scale 1. */
const CULL_MARGIN = 80;

/** How one special anchor looks now, from its state (pure). */
export function specialLook(state: SpecialState, cfg: SpecialAnchorsConfig, style: SpecialStyle, time: number): SpecialLook {
  const look: SpecialLook = { alpha: 1, crack: 0, shakeX: 0, regrow: 0, coiled: false, charge: 0, arcs: 0 };
  switch (state.spot.kind) {
    case 'spring':
      look.coiled = state.phase === 'ready';
      break;
    case 'deadwood':
      if (state.phase === 'cracking') {
        look.crack = progress(state.timer, cfg.deadwoodBreakTime);
        const rate = SHAKE_RATE_MIN + (SHAKE_RATE_MAX - SHAKE_RATE_MIN) * look.crack;
        look.shakeX = Math.max(style.deadwoodShake, 0) * look.crack * Math.sin(time * rate);
      } else if (state.phase === 'broken') {
        look.alpha = style.deadwoodGhostAlpha;
        look.regrow = progress(state.timer, cfg.deadwoodRegrowTime);
      }
      break;
    case 'rod':
      look.charge = clamp(state.charge, 0, 1);
      look.arcs = look.charge >= 1 ? clamp(Math.round(style.rodArcs), 0, MAX_ARCS) : 0;
      break;
  }
  return look;
}

/** Share of a timed phase gone by: 1 - timer / duration (1 for a zero duration). */
function progress(timer: number, duration: number): number {
  return duration > 0 ? clamp(1 - timer / duration, 0, 1) : 1;
}

/** Draw scale at camera `zoom`, so a special keeps at least minScreenRadius px on screen. */
export function specialScale(style: SpecialStyle, zoom: number): number {
  const radius = style.springRadius;
  // A zero or broken radius (DevPanel) would scale everything by millions: draw it as configured.
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(zoom) || zoom <= 0) return 1;
  const scale = style.minScreenRadius / (radius * zoom);
  return Number.isFinite(scale) ? Math.max(1, scale) : 1;
}

export interface Burst {
  x: number;
  y: number;
  color: number;
  age: number;
  /** 0 just spawned .. 1 gone. */
  progress: number;
}

/** Short expanding rings (pure state; the renderer draws them). */
export class SpecialBursts {
  readonly list: Burst[] = [];

  spawn(x: number, y: number, color: number): void {
    if (this.list.length >= MAX_BURSTS) this.list.shift();
    this.list.push({ x, y, color, age: 0, progress: 0 });
  }

  step(dt: number, lifetime: number): void {
    const life = Math.max(lifetime, 1e-6);
    for (const b of this.list) {
      b.age += Math.max(dt, 0);
      b.progress = clamp(b.age / life, 0, 1);
    }
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i]!.progress >= 1) this.list.splice(i, 1);
  }

  clear(): void {
    this.list.length = 0;
  }
}

export class SpecialAnchorRenderer {
  readonly view = new Container({ label: 'special-anchors' });
  private readonly glow = new Graphics({ label: 'special-glow' });
  private readonly shapes = new Graphics({ label: 'special-shapes' });
  private readonly bursts = new SpecialBursts();

  constructor(private readonly style: SpecialStyle) {
    this.glow.blendMode = 'add';
    this.view.addChild(this.glow, this.shapes);
  }

  get burstCount(): number {
    return this.bursts.list.length;
  }

  /** Rings for flings, snaps, strikes drawn and discharges; returns a disconnect. */
  connect(bus: EventBus<GameEvents>): () => void {
    const s = this.style;
    const offs = [
      bus.on('spring:launch', (e) => this.bursts.spawn(e.x, e.y, parseHex(s.springColor))),
      bus.on('deadwood:snap', (e) => this.bursts.spawn(e.x, e.y, parseHex(s.deadwoodCrackColor))),
      bus.on('rod:strike', (e) => this.bursts.spawn(e.x, e.y, parseHex(s.rodChargeColor))),
      bus.on('rod:discharge', (e) => this.bursts.spawn(e.x, e.y, parseHex(s.rodChargeColor))),
    ];
    return () => {
      for (const off of offs) off();
    };
  }

  reset(): void {
    this.bursts.clear();
  }

  /** Draw the specials in view; `dt` ages the bursts (simulation seconds). */
  render(specials: readonly SpecialState[], cfg: SpecialAnchorsConfig, view: ViewRect, zoom: number, time: number, dt: number): void {
    const s = this.style;
    const scale = specialScale(s, zoom);
    const margin = CULL_MARGIN * scale;
    const g = this.shapes.clear();
    const glow = this.glow.clear();
    for (const state of specials) {
      const { x, y, kind } = state.spot;
      if (x < view.left - margin || x > view.right + margin || y < view.top - margin || y > view.bottom + margin) continue;
      const look = specialLook(state, cfg, s, time);
      if (kind === 'spring') this.drawSpring(g, x, y, look, scale, time);
      else if (kind === 'deadwood') this.drawDeadwood(g, glow, x, y, look, scale);
      else this.drawRod(g, glow, x, y, look, scale, time, state.spot.anchorId);
    }
    this.bursts.step(dt, s.burstTime);
    for (const b of this.bursts.list) {
      const radius = Math.max(s.burstRadius, 0) * scale * (0.25 + 0.75 * b.progress);
      glow.circle(b.x, b.y, radius).stroke({ width: Math.max(s.burstWidth, 0) * scale, color: b.color, alpha: 1 - b.progress });
    }
  }

  private drawSpring(g: Graphics, x: number, y: number, look: SpecialLook, scale: number, time: number): void {
    const s = this.style;
    const r = Math.max(s.springRadius, 0) * scale;
    const width = Math.max(s.springWidth, 0) * scale;
    if (!look.coiled) {
      // Spent: a limp sprout, re-coiling.
      g.moveTo(x, y + r * 0.6).quadraticCurveTo(x + r * 0.6, y, x + r * 0.2, y - r * 0.7).stroke({ width, color: parseHex(s.springSpentColor) });
      return;
    }
    const bob = Math.sin(time * BOB_RATE) * Math.max(s.springBob, 0) * scale;
    const turns = clamp(s.springCoils, 0.5, MAX_COIL_TURNS);
    const segments = Math.max(Math.ceil(turns * COIL_SEGMENTS_PER_TURN), 2);
    // An inward spiral: a coiled tendril bud.
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const angle = t * turns * TAU;
      const radius = r * (1 - 0.8 * t);
      const px = x + Math.cos(angle) * radius;
      const py = y + bob + Math.sin(angle) * radius;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.stroke({ width, color: parseHex(s.springColor), cap: 'round', join: 'round' });
    g.circle(x, y + bob, r * 0.22).fill(parseHex(s.springCoreColor));
  }

  private drawDeadwood(g: Graphics, glow: Graphics, x: number, y: number, look: SpecialLook, scale: number): void {
    const s = this.style;
    const size = Math.max(s.deadwoodSize, 0) * scale;
    const width = Math.max(s.deadwoodWidth, 0) * scale;
    const cx = x + look.shakeX * scale;
    const color = parseHex(s.deadwoodColor);
    // A bare forked twig: a stem and two prongs.
    g.moveTo(cx, y + size).lineTo(cx, y - size * 0.2);
    g.moveTo(cx, y - size * 0.2).lineTo(cx - size * 0.7, y - size);
    g.moveTo(cx, y - size * 0.2).lineTo(cx + size * 0.6, y - size * 0.9);
    g.stroke({ width, color, alpha: look.alpha, cap: 'round' });
    g.circle(cx, y - size * 0.2, width * 0.6).fill({ color: parseHex(s.deadwoodDarkColor), alpha: look.alpha });
    if (look.crack > 0) {
      // Cracks glow along the stem, growing toward the snap.
      const crackColor = parseHex(s.deadwoodCrackColor);
      const reach = size * look.crack;
      glow.moveTo(cx - width, y).lineTo(cx + width * 0.5, y - reach * 0.4).lineTo(cx - width * 0.4, y - reach * 0.8);
      glow.moveTo(cx + width, y + size * 0.4).lineTo(cx - width * 0.5, y + size * 0.4 - reach * 0.5);
      glow.stroke({ width: width * 0.5, color: crackColor, alpha: 0.4 + 0.6 * look.crack });
    }
    if (look.regrow > 0) {
      // moveTo first: a Pixi arc otherwise joins the path's last point (a stray line).
      g.moveTo(x, y - size * 1.2).arc(x, y, size * 1.2, -Math.PI / 2, -Math.PI / 2 + look.regrow * TAU).stroke({ width: width * 0.5, color, alpha: 0.6 });
    }
  }

  private drawRod(g: Graphics, glow: Graphics, x: number, y: number, look: SpecialLook, scale: number, time: number, seed: number): void {
    const s = this.style;
    const copper = parseHex(s.rodColor);
    const charge = parseHex(s.rodChargeColor);
    const petals = clamp(Math.round(s.rodPetals), 0, MAX_PETALS);
    const petalR = Math.max(s.rodPetalRadius, 0) * scale;
    const offset = Math.max(s.rodPetalOffset, 0) * scale;
    for (let i = 0; i < petals; i++) {
      const angle = (i / petals) * TAU - Math.PI / 2;
      g.circle(x + Math.cos(angle) * offset, y + Math.sin(angle) * offset, petalR).fill(copper);
    }
    g.circle(x, y, petalR * 0.8).fill(parseHex(s.rodCentreColor));
    const ring = Math.max(s.rodRingRadius, 0) * scale;
    const ringWidth = Math.max(s.rodRingWidth, 0) * scale;
    if (look.charge > 0) {
      glow.moveTo(x, y - ring).arc(x, y, ring, -Math.PI / 2, -Math.PI / 2 + look.charge * TAU).stroke({ width: ringWidth, color: charge, alpha: 0.9 });
    }
    if (look.arcs > 0) {
      glow.circle(x, y, ring).fill({ color: charge, alpha: clamp(s.rodGlowAlpha, 0, 1) });
      // Flickering arcs: a jagged three-point bolt per arc, re-rolled rodArcRate times a second.
      const frame = Math.floor(time * Math.max(s.rodArcRate, 0));
      const length = Math.max(s.rodArcLength, 0) * scale;
      const jitter = Math.max(s.rodArcJitter, 0) * scale;
      for (let i = 0; i < look.arcs; i++) {
        const angle = hash(seed * 31 + i * 7 + frame) * TAU;
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        const nx = -dy;
        const ny = dx;
        const kink = (hash(seed + i * 13 + frame * 3) - 0.5) * 2 * jitter;
        g.moveTo(x + dx * ring * 0.6, y + dy * ring * 0.6)
          .lineTo(x + dx * (ring * 0.6 + length * 0.5) + nx * kink, y + dy * (ring * 0.6 + length * 0.5) + ny * kink)
          .lineTo(x + dx * (ring * 0.6 + length), y + dy * (ring * 0.6 + length));
      }
      g.stroke({ width: Math.max(s.rodArcWidth, 0) * scale, color: charge });
    }
  }
}

/** Deterministic 0..1 hash of an integer (arc flicker). */
function hash(n: number): number {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}
