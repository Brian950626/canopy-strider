import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { InputManager } from '../../src/core/InputManager';
import { PlayerEntity } from '../../src/entities/player/PlayerEntity';
import { CollisionSystem } from '../../src/physics/CollisionSystem';
import { ComboHud } from '../../src/rendering/ComboHud';
import { EndlessHud } from '../../src/rendering/EndlessHud';
import { PlayerRenderer } from '../../src/rendering/PlayerRenderer';
import { ProgressHud } from '../../src/rendering/ProgressHud';

/** On a touch screen the HUD drawn on the canvas makes room for the thumbs; without a place it stays where it was. */
const { render, physics, abilities } = createConfig();
const BAR = { x: 71, bottom: 340 };
/** A copy: Pixi hands out the same bounds object again and again. */
const boundsOf = (view: Container, label: string) => {
  const { minX, minY, maxX, maxY } = view.getChildByLabel(label, true)!.getLocalBounds();
  return { minX, minY, maxX, maxY };
};

describe('altitude bars beside the stick', () => {
  const reading = { altitude: 100, bestAltitude: 100, summit: 5000, seeds: [], isCollected: () => false, bandColors: [], below: 150 };

  it('moves the classic bar to its place and back', () => {
    const hud = new ProgressHud(render.progressHud, render.ui);
    const bands = () => boundsOf(hud.view, 'progress-bands');
    hud.render(reading, 1280, 720, 1 / 60);
    const usual = bands();
    expect((usual.minX + usual.maxX) / 2).toBeCloseTo(render.progressHud.x);
    expect(usual.maxY).toBeCloseTo(720 - render.progressHud.bottomMargin);
    hud.render({ ...reading, bar: BAR }, 844, 390, 1 / 60);
    const touch = bands();
    expect((touch.minX + touch.maxX) / 2).toBeCloseTo(BAR.x);
    expect([touch.minY, touch.maxY]).toEqual([150, BAR.bottom]);
    hud.render(reading, 1280, 720, 1 / 60);
    expect(bands().maxY).toBeCloseTo(usual.maxY);
  });

  it('moves the endless bar with all its marks', () => {
    const hud = new EndlessHud(render.endlessHud, render.progressHud, () => 0);
    const endless = { altitude: 3000, bestAltitude: 3100, record: 3200, below: { cause: 'tide', altitude: 2500 } as const, seeds: [{ id: 1, x: 0, y: 0, altitude: 2800, kind: 'perch' as const, branchId: 1 }], isCollected: () => false, assisted: false };
    const middle = (label: string) => {
      const b = boundsOf(hud.view, label);
      return (b.minX + b.maxX) / 2;
    };
    hud.render(endless, 390, 150, BAR);
    expect(middle('endless-bands')).toBeCloseTo(BAR.x);
    expect(middle('endless-fill')).toBeCloseTo(BAR.x);
    expect(boundsOf(hud.view, 'endless-bands').maxY).toBeCloseTo(BAR.bottom, 0);
    const usual = new EndlessHud(render.endlessHud, render.progressHud, () => 0);
    usual.render(endless, 390, 150);
    const marks = (h: EndlessHud) => boundsOf(h.view, 'endless-marks');
    expect(marks(hud).minX - marks(usual).minX).toBeCloseTo(BAR.x - render.progressHud.x);
    expect(marks(hud).maxX - marks(usual).maxX).toBeCloseTo(BAR.x - render.progressHud.x);
  });
});

describe('the flow chain', () => {
  const running = { links: 3, multiplier: 1.5, points: 60, timeLeft: 0.5, total: 0, minLinks: 1 };

  it('stands top centre, or where a touch screen has room', () => {
    const hud = new ComboHud(render.comboHud, render.ui);
    const bar = () => boundsOf(hud.view, 'combo-bar');
    hud.render(running, 1280, 1 / 60);
    const usual = bar();
    expect((usual.minX + usual.maxX) / 2).toBeCloseTo(640);
    hud.render(running, 390, 1 / 60, { x: 210, y: 165 });
    expect((bar().minX + bar().maxX) / 2).toBeCloseTo(210);
    expect(bar().minY - usual.minY).toBeCloseTo(165 - render.comboHud.y);
  });
});

describe('the aim reticle', () => {
  it('keeps its size on the screen when the view steps back', () => {
    const anchor = { id: 1, x: 0, y: -300 };
    const world = new CollisionSystem({ groundY: 0, branches: [] }, { halfWidth: 4000 });
    const player = new PlayerEntity({ ...physics, glide: abilities.glide, dash: abilities.dash, energy: abilities.energy }, world, [anchor]);
    player.spawn(0, 0);
    const input = new InputManager(physics.input);
    input.beginStep(1 / 60);
    player.update(1 / 60, input, anchor);
    const view = new PlayerRenderer(render, physics);
    const width = () => view.view.getChildByLabel('aim', true)!.getLocalBounds().width;
    view.render(player, 1, 0);
    const usual = width();
    expect(usual).toBeGreaterThan(render.aim.radius * 2);
    view.render(player, 1, 0, [], undefined, 0.5);
    expect(width()).toBeCloseTo(usual * 2);
  });
});
