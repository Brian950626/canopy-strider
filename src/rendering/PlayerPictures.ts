/**
 * Aoi, the climber, from her optional pictures (assets.config.json `character`): the frame
 * PlayerAnimator picks, on a grid that bends where her cape is, and her afterimages.
 * PlayerRenderer draws the figure itself while `update` says there are no pictures to use.
 *
 * She is only used once every clip has at least one frame: with one of them missing she would
 * turn into the drawn figure and back in mid-air. A clip plays with the frames it has.
 * Pictures never change where the climber can stand or what the vine is tied to.
 */
import { Container, Mesh, MeshGeometry, Sprite, Texture } from 'pixi.js';
import type { PictureSource } from '../assets/AssetLoader';
import { characterSlot } from '../assets/AssetManifest';
import type { CharacterClip, CharacterConfig, PlayerConfig } from '../config';
import { parseHex } from '../core/Color';
import { clamp, type Vec2 } from '../core/MathUtils';
import type { PlayerEntity } from '../entities/player/PlayerEntity';
import type { Ghost } from './JuicyEffects';
import { PlayerAnimator, type Motion } from './PlayerAnimator';

/** Quads across and down a frame: enough for the cape to bend smoothly. */
const GRID = 14;
/** Below this distance (px) from the anchor the vine has no direction. */
const MIN_VINE = 1e-6;

/** How an afterimage was left: which frame, how it leaned, and its pivot in the figure's space. */
interface Pose {
  clip: CharacterClip;
  frame: number;
  tilt: number;
  x: number;
  y: number;
}

export class PlayerPictures {
  /** In the figure's space: centred on the body, looking right. */
  readonly view = new Container({ label: 'aoi' });
  /** In world space. */
  readonly trail = new Container<Sprite>({ label: 'aoi-afterimages' });
  private animator: PlayerAnimator;
  private readonly geometry = gridGeometry();
  private readonly mesh = new Mesh({ geometry: this.geometry, texture: Texture.EMPTY, label: 'aoi-frame' });
  /** Frames there are of each clip, in order. */
  private readonly frames = new Map<CharacterClip, Texture[]>();
  private readonly vine: Vec2 = { x: 0, y: 0 };
  /** Px from the body's centre to the anchor. */
  private vineLength = 0;
  private readonly ghostPoses = new WeakMap<Ghost, Pose>();
  private supported = false;
  private lastTime: number | null = null;
  private shown = false;

  constructor(
    private readonly source: PictureSource,
    private readonly player: Pick<PlayerConfig, 'height' | 'runSpeed'>,
  ) {
    this.animator = new PlayerAnimator(this.character, player);
    this.view.addChild(this.mesh);
    this.view.visible = false;
  }

  private get character(): CharacterConfig {
    return this.source.config.character;
  }

  /** She is somewhere else now: carry over no lean and no swing of the cape. */
  reset(): void {
    this.animator = new PlayerAnimator(this.character, this.player);
  }

  /** Follow the climber, whose body is drawn at `at`; false: too few pictures, so draw the figure. */
  update(entity: PlayerEntity, at: Readonly<Vec2>): boolean {
    this.collect();
    const dt = this.lastTime === null ? 0 : Math.max(0, entity.time - this.lastTime);
    this.lastTime = entity.time;
    const motion = this.motionOf(entity, at);
    this.supported = motion.supported;
    this.animator.update(dt, motion); // also while she is not shown, so that she comes in mid-motion
    this.shown = this.missing.length === 0;
    this.view.visible = this.trail.visible = this.shown;
    if (!this.shown) {
      // Pictures that are gone are about to be freed: hold on to none.
      this.mesh.texture = Texture.EMPTY;
      for (const ghost of this.trail.children) ghost.texture = Texture.EMPTY;
      return false;
    }
    const { clip, frame, tilt, x, y } = this.pose(motion.facing);
    this.mesh.texture = this.frames.get(clip)![frame]!;
    this.view.position.set(x, y - this.animator.hop);
    this.view.rotation = tilt;
    this.bend();
    return true;
  }

  /** Where her hands hold the vine, from the body's centre in world px; null: she does not hold it. */
  get hand(): Vec2 | null {
    if (!this.shown || this.animator.clip !== 'swing') return null;
    const { raise } = this;
    return { x: this.vine.x * raise, y: this.vine.y * raise };
  }

  /** How far up the vine her hands are; never past the anchor. */
  private get raise(): number {
    return Math.min(this.character.look.swingRaise, this.vineLength);
  }

  destroy(): void {
    this.geometry.destroy(true); // Pixi leaves a mesh's geometry to its maker
  }

  /** `colour` and `alpha`: how the drawn figure's afterimages look. */
  drawTrail(ghosts: readonly Ghost[], lifetime: number, alpha: number, colour: string): void {
    while (this.trail.children.length < ghosts.length) this.trail.addChild(new Sprite(Texture.EMPTY));
    this.trail.children.forEach((sprite, i) => {
      const ghost = ghosts[i];
      const fade = ghost && lifetime > 0 ? 1 - ghost.age / lifetime : 0;
      sprite.visible = fade > 0;
      if (!ghost || !sprite.visible) {
        sprite.texture = Texture.EMPTY;
        return;
      }
      let pose = this.ghostPoses.get(ghost);
      if (!pose) this.ghostPoses.set(ghost, (pose = this.pose(ghost.facing)));
      const { pivotX, pivotY } = this.character.clips[pose.clip];
      sprite.texture = this.frames.get(pose.clip)![pose.frame] ?? this.frames.get(pose.clip)![0]!; // that frame may be gone since
      const scale = this.character.look.frameHeight / sprite.texture.height;
      sprite.anchor.set(pivotX, pivotY);
      sprite.position.set(ghost.x + pose.x * ghost.facing, ghost.y + pose.y);
      sprite.scale.set(scale * ghost.facing, scale);
      sprite.rotation = pose.tilt * ghost.facing;
      sprite.tint = parseHex(colour);
      sprite.alpha = alpha * fade;
    });
  }

  /** For the DevPanel: what is on screen, and what is missing for her to be. */
  get info(): string {
    if (this.shown) {
      const count = this.frames.get(this.animator.clip)!.length;
      return `葵 · ${this.animator.clip} ${this.animator.frame(count) + 1}/${count}`;
    }
    const { missing } = this;
    return missing.length < this.frames.size ? `程式繪圖 · 缺 ${missing.join('、')}` : '程式繪圖';
  }

  private get missing(): CharacterClip[] {
    return [...this.frames].filter(([, frames]) => frames.length === 0).map(([clip]) => clip);
  }

  private collect(): void {
    const { clips } = this.character;
    for (const clip of Object.keys(clips) as CharacterClip[]) {
      const frames = clips[clip].frames.map((_, k) => this.source.texture(characterSlot(clip, k)));
      this.frames.set(clip, frames.filter((texture) => texture !== null));
    }
  }

  private motionOf({ state, body, anchor }: PlayerEntity, at: Readonly<Vec2>): Motion {
    let toAnchor: Vec2 | null = null;
    if (anchor) {
      const dx = anchor.x - at.x;
      const dy = anchor.y - at.y;
      const length = Math.hypot(dx, dy);
      this.vineLength = length;
      if (length > MIN_VINE) {
        this.vine.x = dx / length;
        this.vine.y = dy / length;
        toAnchor = this.vine;
      }
    }
    return { state, supported: body.supportId !== null, vel: body.vel, facing: body.facing, toAnchor };
  }

  /** How she is right now. */
  private pose(facing: -1 | 1): Pose {
    const { clip, tilt } = this.animator;
    const frame = this.animator.frame(this.frames.get(clip)!.length);
    return { clip, frame, tilt, ...this.pivot(clip, tilt, facing) };
  }

  /** The frame's pivot from the body's centre, in the figure's space: soles, hands or chest. */
  private pivot(clip: CharacterClip, tilt: number, facing: -1 | 1): Vec2 {
    if (clip === 'glide') return { x: 0, y: 0 };
    if (clip === 'swing') {
      const { raise } = this;
      return { x: this.vine.x * facing * raise, y: this.vine.y * raise };
    }
    const legs = this.player.height / 2;
    // In the air she turns around her middle, on the ground around her soles.
    return this.supported ? { x: 0, y: legs } : { x: -Math.sin(tilt) * legs, y: Math.cos(tilt) * legs };
  }

  /** Lay the grid out around the pivot, with the cape blown out of place. */
  private bend(): void {
    const { texture } = this.mesh;
    const { look, cloth, clips } = this.character;
    const { pivotX, pivotY, cape } = clips[this.animator.clip];
    const { sway, wave, flutter } = this.animator;
    const height = look.frameHeight;
    const width = (height * texture.width) / texture.height;
    const { positions } = this.geometry;
    let i = 0;
    for (let row = 0; row <= GRID; row++) {
      const v = row / GRID;
      // Fades out above and below the cape.
      const band = cape.bottom > cape.top ? clamp((v - cape.top) / (cape.bottom - cape.top), 0, 1) : 0;
      const across = Math.sin(Math.PI * band);
      for (let column = 0; column <= GRID; column++) {
        const u = column / GRID;
        // 0 at the shoulders to 1 at the hem, and beyond.
        const out = clamp((Math.abs(u - cape.x) - cape.inner) / Math.max(cape.reach, 1e-3), 0, 1);
        const loose = out * out * across * (u > cape.x ? cape.front : 1);
        const ripple = cloth.flutter * flutter * Math.sin(wave - out * cloth.waves * Math.PI * 2);
        positions[i++] = (u + loose * sway.x - pivotX) * width;
        positions[i++] = (v + loose * (sway.y + ripple) - pivotY) * height;
      }
    }
    this.geometry.getBuffer('aPosition').update();
  }
}

/** A grid of quads over a whole picture; `bend` places its vertices. */
function gridGeometry(): MeshGeometry {
  const side = GRID + 1;
  const uvs = new Float32Array(side * side * 2);
  const indices = new Uint32Array(GRID * GRID * 6);
  let q = 0;
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const v = row * side + column;
      uvs.set([column / GRID, row / GRID], v * 2);
      if (row === GRID || column === GRID) continue;
      indices.set([v, v + 1, v + side, v + 1, v + side + 1, v + side], q);
      q += 6;
    }
  }
  return new MeshGeometry({ positions: new Float32Array(side * side * 2), uvs, indices });
}
