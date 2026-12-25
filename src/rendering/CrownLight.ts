/**
 * The sky's light over the crown at the summit (render.config.json `crownLight`): a glow round the
 * tip of the trunk, shafts that slant down from the upper left, some behind the tree and a few
 * before it, and dust that hangs in them: pollen that rises, frost that sinks or petals on the wind,
 * by species (`crownBanyan`, `crownSpiralFir`, `crownWindHollow`).
 *
 * Every position follows from the simulation time alone, so a pause or a hitstop holds it still.
 * Hidden, and free, while the crown is out of sight; endless mode has no crown.
 */
import { Container, Sprite, type Texture } from 'pixi.js';
import type { RenderConfig } from '../config';
import { parseHex } from '../core/Color';
import { clamp, TAU, type Vec2 } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import type { TreeData } from '../world/TreeGenerator';
import type { ViewRect } from './AmbientParticles';
import { crownStyle, growCrown, type CrownStyle } from './CrownShape';
import { smooth } from './Shading';
import { softBeam, softShapes } from './SoftShapes';

/** What chance gave a shaft or a mote; everything else comes from the config and the time. */
interface Rolls {
  /** Across and down its region, 0 to 1. */
  x: number;
  y: number;
  /** Against the others: size, speed, and where in its rhythm it is. */
  size: number;
  speed: number;
  phase: number;
}

/** Decorrelates the light from the crown's own shape. */
const SEED_SALT = 0x5c1e;
/** Safety cap for the counts, not a tuning parameter. */
const MAX_SPRITES = 400;
/** Share of a shaft, at its upper end, over which it comes in out of the sky. */
const SHAFT_FOOT = 0.24;
/** Px over the tip of the trunk that the shafts start. */
const SHAFTS_FROM = 330;
/** The dust's region is this much lower than it is wide. */
const DUST_FLAT = 0.8;
/** Share of the region at its edges where the dust fades. */
const DUST_EDGE = 0.16;

export class CrownLight {
  /** Goes behind the trees, and before them. */
  readonly back = new Container({ label: 'crown-light-back', visible: false });
  readonly front = new Container({ label: 'crown-light-front', visible: false });
  private readonly glow = light(softShapes(1).disc, 'crown-glow');
  private readonly core = light(softShapes(1).disc, 'crown-core');
  private readonly bloom = light(softShapes(1).disc, 'crown-bloom');
  private readonly farShafts = new Container({ label: 'crown-shafts' });
  private readonly nearShafts = new Container({ label: 'crown-shafts' });
  private readonly dust = new Container({ label: 'crown-dust' });
  private place: { style: CrownStyle; heart: Vec2; apex: Vec2; perch: Vec2 } | null = null;
  private rolls: { shafts: Rolls[]; dust: Rolls[] } = { shafts: [], dust: [] };

  constructor(private readonly style: RenderConfig) {
    this.back.addChild(this.glow, this.core, this.farShafts);
    this.front.addChild(this.bloom, this.nearShafts, this.dust);
  }

  /** The tree whose crown to light, or null where there is none (endless mode). */
  setTree(tree: TreeData | null): void {
    this.place = null;
    if (!tree || tree.trunk.length === 0) return;
    const { heart, apex, perch } = growCrown(tree, this.style);
    this.place = { style: crownStyle(this.style, tree.archetype), heart, apex, perch };
    const rng = new SeededRandom(tree.seed ^ SEED_SALT);
    const roll = (): Rolls => ({ x: rng.next(), y: rng.next(), size: rng.range(0.55, 1.45), speed: rng.range(0.6, 1.4), phase: rng.next() });
    this.rolls = { shafts: Array.from({ length: MAX_SPRITES }, roll), dust: Array.from({ length: MAX_SPRITES }, roll) };
  }

  render(view: ViewRect, time: number): void {
    const s = this.style.crownLight;
    const p = this.place;
    const reach = Math.max(s.glowRadius, s.dustReach, s.shaftLength);
    const seen = p !== null && view.left < p.heart.x + reach && view.right > p.heart.x - reach && view.top < p.heart.y + reach && view.bottom > p.heart.y - reach;
    this.back.visible = this.front.visible = seen;
    if (!p || !seen) return;

    const color = parseHex(p.style.lightColor);
    const breath = 1 + s.breath * Math.sin(time * s.breathSpeed * TAU);
    disc(this.glow, p.apex.x, p.apex.y + s.glowRadius * 0.2, s.glowRadius * breath, color, s.glowAlpha);
    disc(this.core, p.apex.x, p.apex.y, s.coreRadius * breath, color, s.coreAlpha);
    // Light that spills over the leaves on the side of the sun.
    disc(this.bloom, (p.heart.x + p.apex.x) / 2 - s.glowRadius * 0.2, (p.heart.y + p.apex.y) / 2, s.glowRadius * 0.8, color, s.bloomAlpha * breath);
    // Between the tip and the last branch: that is what a climber who arrives there sees.
    this.renderShafts({ x: (p.apex.x + p.perch.x) / 2, y: p.apex.y }, color, time);
    this.renderDust(p.heart, p.style, time);
  }

  private renderShafts(over: Vec2, color: number, time: number): void {
    const s = this.style.crownLight;
    const total = clamp(Math.round(s.shafts), 0, MAX_SPRITES);
    const near = clamp(Math.round(total * s.frontShare), 0, total);
    const far = total - near;
    fill(this.farShafts, far, softBeam(SHAFT_FOOT));
    fill(this.nearShafts, near, softBeam(SHAFT_FOOT));
    // The texture's bright end is its bottom: turned over, it comes down from the sky.
    const rotation = Math.PI - Math.atan(s.shaftSlant);
    for (let i = 0; i < total; i++) {
      const r = this.rolls.shafts[i]!;
      const [layer, index, count] = i < far ? [this.farShafts, i, far] : [this.nearShafts, i - far, near];
      const shaft = layer.children[index] as Sprite;
      // One in each equal part of the spread, so that they never bunch up.
      const across = (index + 0.2 + 0.6 * r.x) / count - 0.5;
      const sway = Math.sin((time * s.swaySpeed * r.speed + r.phase) * TAU);
      const shine = 0.62 + 0.38 * Math.sin((time * s.swaySpeed * 1.7 * r.speed + r.y) * TAU);
      shaft.anchor.set(0.5, 1);
      shaft.position.set(over.x + across * s.shaftSpread - s.shaftSlant * SHAFTS_FROM + sway * s.swayAmount, over.y - SHAFTS_FROM);
      shaft.rotation = rotation;
      shaft.setSize(Math.max(s.shaftWidth * r.size, 1), Math.max(s.shaftLength * (0.8 + 0.4 * r.y), 1));
      shaft.tint = color;
      shaft.alpha = clamp(s.shaftAlpha * shine, 0, 1);
    }
  }

  private renderDust(heart: Vec2, style: CrownStyle, time: number): void {
    const s = this.style.crownLight;
    const count = clamp(Math.round(s.dust), 0, MAX_SPRITES);
    fill(this.dust, count, softShapes(1).disc);
    const [width, height] = [Math.max(s.dustReach * 2, 1), Math.max(s.dustReach * 2 * DUST_FLAT, 1)];
    const color = parseHex(style.dustColor);
    this.dust.children.forEach((child, i) => {
      const r = this.rolls.dust[i]!;
      // What leaves the region on one side comes in again on the other, faded out in between.
      const u = wrap(r.x + (time * style.dustDrift * r.speed) / width);
      const v = wrap(r.y - (time * style.dustRise * r.speed) / height);
      const turn = (time * 0.11 * r.speed + r.phase) * TAU;
      const twinkle = 1 - s.dustTwinkle * (0.5 + 0.5 * Math.sin((time * 0.4 * r.speed + r.x) * TAU));
      const mote = child as Sprite;
      mote.position.set(heart.x + (u - 0.5) * width + Math.sin(turn) * s.dustWander, heart.y + (v - 0.5) * height + Math.cos(turn * 0.8) * s.dustWander * 0.6);
      const size = Math.max(s.dustSize * r.size * 2, 0.1);
      mote.setSize(size, size);
      mote.tint = color;
      mote.alpha = clamp(s.dustAlpha * twinkle * edge(u) * edge(v), 0, 1);
    });
  }
}

const wrap = (t: number) => t - Math.floor(t);
/** 0 at both ends of 0 to 1, and 1 between. */
const edge = (t: number) => smooth(Math.min(t, 1 - t) / DUST_EDGE);

function light(texture: Texture, label: string): Sprite {
  const sprite = new Sprite({ texture, label, anchor: 0.5 });
  sprite.blendMode = 'add';
  return sprite;
}

function disc(sprite: Sprite, x: number, y: number, radius: number, color: number, alpha: number): void {
  sprite.position.set(x, y);
  sprite.setSize(Math.max(radius * 2, 1), Math.max(radius * 2, 1));
  sprite.tint = color;
  sprite.alpha = clamp(alpha, 0, 1);
}

/** Exactly `count` sprites in the layer. */
function fill(layer: Container, count: number, texture: Texture): void {
  while (layer.children.length < count) layer.addChild(light(texture, 'light'));
  while (layer.children.length > count) layer.children[layer.children.length - 1]!.destroy();
}
