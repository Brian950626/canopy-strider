import { Texture, type Container, type Graphics, type Mesh, type MeshGeometry, type Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { characterSlot } from '../../src/assets/AssetManifest';
import { createConfig, type CharacterClip } from '../../src/config';
import { InputManager } from '../../src/core/InputManager';
import { PlayerEntity } from '../../src/entities/player/PlayerEntity';
import { CollisionSystem } from '../../src/physics/CollisionSystem';
import { PlayerRenderer } from '../../src/rendering/PlayerRenderer';
import { picture, pictureSource } from '../helpers/pictures';

const DT = 1 / 60;
const CLIPS: CharacterClip[] = ['idle', 'run', 'swing', 'glide'];
const ANCHOR = { id: 7, x: 0, y: -400 };

function allFrames(): Record<string, Texture> {
  return Object.fromEntries(CLIPS.flatMap((clip) => [0, 1, 2, 3].map((k) => [characterSlot(clip, k), picture(256, 256)])));
}

function rig(ready: Record<string, Texture> = allFrames()) {
  const config = createConfig();
  const { glide, dash, energy } = config.abilities;
  const world = new CollisionSystem({ groundY: 0, branches: [] }, { halfWidth: 4000 });
  const player = new PlayerEntity({ ...config.physics, glide, dash, energy }, world, [ANCHOR]);
  const input = new InputManager(config.physics.input);
  const source = pictureSource(config.assets, ready);
  const renderer = new PlayerRenderer(config.render, config.physics, source);
  const part = <T extends Container>(label: string) => renderer.view.getChildByLabel(label, true) as T;
  const mesh = () => part<Mesh<MeshGeometry>>('aoi-frame');
  const draw = () => renderer.render(player, 1, 0);
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      input.beginStep(DT);
      player.update(DT, input, { x: ANCHOR.x, y: ANCHOR.y });
      draw();
    }
  };
  player.spawn(0, 0);
  draw();
  /** Hang from the vine, `x` px to the side of the anchor. */
  const hook = (x: number) => {
    player.spawn(x, -100);
    input.press('grapple');
    step(20);
    expect(player.state).toBe('swinging');
  };
  /** Which clip's picture shows. */
  const clip = () => CLIPS.find((c) => [0, 1, 2, 3].some((k) => source.ready[characterSlot(c, k)] === mesh().texture));
  return { config, player, input, source, renderer, part, mesh, draw, step, hook, clip };
}

type Rig = ReturnType<typeof rig>;

function expectDrawn({ part }: Rig): void {
  expect(part('body').visible && part('scarf').visible).toBe(true);
  expect(part('aoi').visible).toBe(false);
}

function expectPainted({ part }: Rig): void {
  expect(part('body').visible || part('scarf').visible || part('glider').visible).toBe(false);
  expect(part('aoi').visible).toBe(true);
}

/** Vertices as [x, y] in px from the frame's pivot. */
function vertices(mesh: Mesh<MeshGeometry>): [number, number][] {
  const p = mesh.geometry.positions;
  return Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i]!, p[2 * i + 1]!]);
}

describe('Aoi', () => {
  it('takes the place of the drawn figure once every clip has a picture', () => {
    const r = rig();
    expectPainted(r);
    expect(r.clip()).toBe('idle');
    expect(r.renderer.figureInfo).toBe('葵 · idle 1/4');
  });

  it('plays the clip of what the climber does, without the drawn glider', () => {
    const r = rig();
    r.input.press('right');
    r.step(30);
    expect(r.clip()).toBe('run');
    r.input.release('right');
    r.player.spawn(0, -2000);
    r.input.press('jump');
    r.step(60);
    expect(r.player.state).toBe('gliding');
    expect(r.clip()).toBe('glide');
    expectPainted(r);
  });

  it('stands with her soles on the ground, at the size the config asks for', () => {
    const r = rig();
    expect(r.mesh().toGlobal({ x: 0, y: 0 })).toMatchObject({ x: 0, y: 0 }); // the pivot: spawned with the feet at 0
    const ys = vertices(r.mesh()).map(([, y]) => y);
    const { frameHeight } = r.config.assets.character.look;
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(frameHeight, 0);
  });

  it('looks the way the climber faces', () => {
    const r = rig();
    const forward = () => r.mesh().toGlobal({ x: 10, y: 0 }).x - r.mesh().toGlobal({ x: 0, y: 0 }).x;
    expect(forward()).toBeCloseTo(10, 6);
    r.player.body.facing = -1;
    r.draw();
    expect(forward()).toBeCloseTo(-10, 6);
  });

  it('holds the vine in her hands, which is where it ends', () => {
    for (const side of [-150, 150]) {
      const r = rig();
      r.hook(side);
      expect(r.clip()).toBe('swing');
      const hand = r.mesh().toGlobal({ x: 0, y: 0 });
      const { pos } = r.player.body;
      const { swingRaise } = r.config.assets.character.look;
      expect(Math.hypot(hand.x - pos.x, hand.y - pos.y)).toBeCloseTo(swingRaise, 3);
      // On the line from the climber to the anchor.
      expect((hand.x - pos.x) * (ANCHOR.y - pos.y)).toBeCloseTo((hand.y - pos.y) * (ANCHOR.x - pos.x), 1);
      const lines = r.part<Graphics>('vine').context.instructions.map((i) => (i.data as { path: { instructions: { data: number[] }[] } }).path.instructions);
      for (const line of lines) {
        const [x, y] = line[line.length - 1]!.data;
        expect(x).toBeCloseTo(hand.x, 3);
        expect(y).toBeCloseTo(hand.y, 3);
      }
    }
  });

  it('turns around her middle in the air, so letting go of a steep vine does not throw her about', () => {
    const r = rig();
    r.hook(-330); // nearly level with the anchor
    r.input.release('grapple');
    r.step();
    expect(r.clip()).toBe('run');
    expect(Math.abs(r.part('aoi').rotation)).toBeGreaterThan(0.3);
    const middle = r.mesh().toGlobal({ x: 0, y: -r.config.physics.player.height / 2 });
    expect(middle.x).toBeCloseTo(r.player.body.pos.x, 3);
    expect(middle.y).toBeCloseTo(r.player.body.pos.y, 3);
  });

  it('never reaches past the anchor, however slack the vine', () => {
    const r = rig();
    r.hook(-150);
    r.player.body.pos.x = ANCHOR.x;
    r.player.body.pos.y = ANCHOR.y + 10; // nearer than her hands are from her middle
    r.draw();
    const hand = r.mesh().toGlobal({ x: 0, y: 0 });
    expect(hand.x).toBeCloseTo(ANCHOR.x, 3);
    expect(hand.y).toBeCloseTo(ANCHOR.y, 3);
  });

  it('keeps her hands on the vine while a dash still stretches her', () => {
    const r = rig();
    r.hook(-250);
    const hand = r.mesh().toGlobal({ x: 0, y: 0 });
    r.renderer.render(r.player, 1, 0, [], { along: 1.4, across: 1 / 1.4, angle: 0.3, pivot: 'centre' });
    const stretched = r.mesh().toGlobal({ x: 0, y: 0 });
    expect(stretched.x).toBeCloseTo(hand.x, 3);
    expect(stretched.y).toBeCloseTo(hand.y, 3);
  });

  it('keeps her hands on the vine between two steps as well', () => {
    const r = rig();
    r.hook(-250);
    r.renderer.render(r.player, 0.25, 0);
    const body = r.player.renderPosition(0.25);
    const hand = r.mesh().toGlobal({ x: 0, y: 0 });
    expect((hand.x - body.x) * (ANCHOR.y - body.y)).toBeCloseTo((hand.y - body.y) * (ANCHOR.x - body.x), 1);
  });

  it('stands upright at once after a respawn, whatever she did before', () => {
    const r = rig();
    r.hook(-330);
    expect(Math.abs(r.part('aoi').rotation)).toBeGreaterThan(0.3);
    r.player.spawn(0, 0);
    r.renderer.reset();
    r.draw();
    expect(r.clip()).toBe('idle');
    expect(r.part('aoi').rotation).toBeCloseTo(0, 6);
    const fresh = rig();
    fresh.draw();
    vertices(r.mesh()).forEach(([x, y], i) => {
      expect(x).toBeCloseTo(vertices(fresh.mesh())[i]![0], 3);
      expect(y).toBeCloseTo(vertices(fresh.mesh())[i]![1], 3);
    });
  });

  it('moves only her cape, not her face or feet, when it blows', () => {
    const r = rig();
    const before = vertices(r.mesh());
    r.config.assets.character.look.runFrom = 1000; // the same clip throughout
    r.input.press('right');
    r.step(5);
    expect(r.clip()).toBe('idle');
    const moved = vertices(r.mesh()).map(([x, y], i) => Math.hypot(x - before[i]![0], y - before[i]![1]));
    const { frameHeight } = r.config.assets.character.look;
    const { cape, pivotX, pivotY } = r.config.assets.character.clips.idle;
    let most = 0;
    before.forEach(([x, y], i) => {
      const u = x / frameHeight + pivotX;
      const v = y / frameHeight + pivotY;
      const inside = Math.abs(u - cape.x) > cape.inner && v > cape.top && v < cape.bottom;
      if (inside) most = Math.max(most, moved[i]!);
      else expect(moved[i], `${u}, ${v}`).toBeLessThan(1e-6);
    });
    expect(most).toBeGreaterThan(0.5);
  });

  it('leaves afterimages of herself', () => {
    const r = rig();
    const ghosts = [{ x: 10, y: -30, age: 0, facing: 1 as const }, { x: 40, y: -30, age: 0.1, facing: -1 as const }];
    r.renderer.render(r.player, 1, 0, ghosts);
    const shown = () => r.part('aoi-afterimages').children.filter((c) => c.visible) as Sprite[];
    expect(shown().map((s) => s.texture)).toEqual([r.mesh().texture, r.mesh().texture]);
    expect(shown().map((s) => [s.x, Math.sign(s.scale.x)])).toEqual([[10, 1], [40, -1]]);
    expect(r.part<Graphics>('afterimages').context.instructions).toEqual([]);
    r.draw();
    expect(shown()).toEqual([]);
  });

  it('leaves them in the pose they were left in', () => {
    const r = rig();
    r.hook(-150);
    const swinging = { x: 0, y: -100, age: 0, facing: 1 as const };
    r.renderer.render(r.player, 1, 0, [swinging]);
    const [ghost] = r.part('aoi-afterimages').children as Sprite[];
    const pose = () => [ghost!.texture, ghost!.rotation, ghost!.x, ghost!.y, ghost!.anchor.x];
    const before = pose();
    r.input.release('grapple');
    r.input.beginStep(DT);
    r.player.update(DT, r.input, { x: 0, y: 0 });
    r.renderer.render(r.player, 1, 0, [swinging, { x: 5, y: -100, age: 0, facing: 1 }]);
    expect(r.clip()).toBe('run');
    expect(pose()).toEqual(before);
    expect((r.part('aoi-afterimages').children[1] as Sprite).texture).toBe(r.mesh().texture);
  });
});

describe('without her pictures', () => {
  it('draws the figure as before', () => {
    const r = rig({});
    expectDrawn(r);
    expect(r.renderer.figureInfo).toBe('程式繪圖');
    r.renderer.render(r.player, 1, 0, [{ x: 0, y: 0, age: 0, facing: 1 }]);
    expect(r.part<Graphics>('afterimages').context.instructions.length).toBeGreaterThan(0);
    r.hook(150);
    const { instructions } = r.part<Graphics>('vine').context;
    const line = (instructions[0]!.data as { path: { instructions: { data: number[] }[] } }).path.instructions;
    expect(line[line.length - 1]!.data[0]).toBeCloseTo(r.player.body.pos.x, 6); // to the body, as before
  });

  it.each(CLIPS)('draws the whole figure while there is no picture of %s, so she never changes in mid-air', (clip) => {
    const ready = allFrames();
    for (let k = 0; k < 4; k++) delete ready[characterSlot(clip, k)];
    const r = rig(ready);
    expectDrawn(r);
    expect(r.renderer.figureInfo).toBe(`程式繪圖 · 缺 ${clip}`);
  });

  it('plays a clip with the frames it has', () => {
    const ready = allFrames();
    delete ready[characterSlot('idle', 1)];
    const r = rig(ready);
    expectPainted(r);
    const seen = new Set<Texture>();
    for (let i = 0; i < 120; i++) {
      r.step();
      seen.add(r.mesh().texture);
    }
    expect(seen).toEqual(new Set([0, 2, 3].map((k) => ready[characterSlot('idle', k)])));
  });

  it('draws her in the procedural and wireframe modes', () => {
    const r = rig();
    for (const mode of ['procedural', 'wireframe']) {
      r.config.assets.renderMode = mode;
      r.draw();
      expectDrawn(r);
    }
    r.config.assets.renderMode = 'hybrid';
    r.draw();
    expectPainted(r);
  });

  it('goes back to drawing at once when they are deleted in play, and keeps none of them', () => {
    const r = rig();
    r.renderer.render(r.player, 1, 0, [{ x: 0, y: 0, age: 0, facing: 1 }]);
    const gone = Object.values(r.source.ready);
    r.source.ready = {};
    r.draw();
    expectDrawn(r);
    const held = [r.mesh().texture, ...(r.part('aoi-afterimages').children as Sprite[]).map((s) => s.texture)];
    for (const texture of held) expect(gone).not.toContain(texture);
  });

  it('shows another frame of the same clip in an afterimage whose own is gone', () => {
    const r = rig();
    r.hook(-150);
    const ghost = { x: 0, y: -100, age: 0, facing: 1 as const };
    const shown = () => (r.part('aoi-afterimages').children[0] as Sprite).texture;
    r.renderer.render(r.player, 1, 0, [ghost]);
    expect(shown()).toBe(r.source.ready[characterSlot('swing', 1)]);
    for (let k = 1; k < 4; k++) delete r.source.ready[characterSlot('swing', k)];
    r.player.spawn(0, 0);
    r.renderer.render(r.player, 1, 0, [ghost]);
    expect(r.clip()).toBe('idle');
    expect(shown()).toBe(r.source.ready[characterSlot('swing', 0)]);
  });

  it('frees her grid with the rest', () => {
    const r = rig();
    const { geometry } = r.mesh();
    r.renderer.destroy();
    expect(geometry.buffers).toBeNull();
  });

  it('works without any picture source', () => {
    const { render, physics } = createConfig();
    const renderer = new PlayerRenderer(render, physics);
    expect(renderer.figureInfo).toBe('程式繪圖');
  });
});
