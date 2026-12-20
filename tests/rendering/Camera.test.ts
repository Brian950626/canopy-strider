import { describe, expect, it } from 'vitest';
import { Camera } from '../../src/rendering/Camera';

const DT = 1 / 60;

function makeCamera(start = 0, speed = 120, followSharpness = 6, lookAhead = 100) {
  const settings = { autoPanSpeed: speed, followSharpness, lookAhead };
  const camera = new Camera(settings, { min: 0, max: 1000 }, start);
  return { camera, settings };
}

describe('Camera', () => {
  it('stays put when auto-pan is off', () => {
    const { camera } = makeCamera(300);
    camera.update(DT);
    expect(camera.altitude).toBe(300);
  });

  it('auto-pans upward by speed * dt per fixed step', () => {
    const { camera } = makeCamera(0, 120);
    camera.autoPan = true;
    camera.update(DT);
    expect(camera.altitude).toBeCloseTo(2, 9);
  });

  it('interpolates between the previous and current step for rendering', () => {
    const { camera } = makeCamera(0, 120);
    camera.autoPan = true;
    camera.update(DT);
    expect(camera.renderAltitude(0)).toBeCloseTo(0, 9);
    expect(camera.renderAltitude(0.5)).toBeCloseTo(1, 9);
    expect(camera.renderAltitude(1)).toBeCloseTo(2, 9);
  });

  it('bounces between the bounds and never leaves them', () => {
    const { camera } = makeCamera(990, 600);
    camera.autoPan = true;
    let wentDown = false;
    let previous = camera.altitude;
    for (let i = 0; i < 1000; i++) {
      camera.update(DT);
      expect(camera.altitude).toBeGreaterThanOrEqual(0);
      expect(camera.altitude).toBeLessThanOrEqual(1000);
      if (camera.altitude < previous) wentDown = true;
      previous = camera.altitude;
    }
    expect(wentDown).toBe(true);
  });

  it('setAltitude clamps and snaps without an interpolation smear', () => {
    const { camera } = makeCamera(100);
    camera.setAltitude(5000);
    expect(camera.altitude).toBe(1000);
    expect(camera.renderAltitude(0)).toBe(1000);
  });

  it('setBounds re-clamps the current altitude', () => {
    const { camera } = makeCamera(900);
    camera.setBounds({ min: 0, max: 400 });
    expect(camera.altitude).toBe(400);
  });

  it('setBounds keeps interpolation intact when the altitude is still inside the bounds', () => {
    const { camera } = makeCamera(0, 120);
    camera.autoPan = true;
    camera.update(DT);
    camera.setBounds({ min: 0, max: 2000 });
    expect(camera.renderAltitude(0)).toBeCloseTo(0, 9);
    expect(camera.renderAltitude(1)).toBeCloseTo(2, 9);
  });

  it('reads autoPanSpeed live from the settings object', () => {
    const { camera, settings } = makeCamera(0, 60);
    camera.autoPan = true;
    settings.autoPanSpeed = 600;
    camera.update(DT);
    expect(camera.altitude).toBeCloseTo(10, 9);
  });
});

describe('Camera following a target', () => {
  it('closes 1 - exp(-sharpness * dt) of the gap to its target each step', () => {
    const { camera } = makeCamera(0, 0, 6, 0);
    camera.setTarget(100, 200);
    camera.update(DT);
    const k = 1 - Math.exp(-6 * DT);
    expect(camera.x).toBeCloseTo(100 * k, 9);
    expect(camera.altitude).toBeCloseTo(200 * k, 9);
  });

  it('settles with the target lookAhead pixels below the screen centre', () => {
    const { camera } = makeCamera(0, 0, 6, 100);
    camera.setTarget(-50, 300);
    for (let i = 0; i < 600; i++) camera.update(DT);
    expect(camera.x).toBeCloseTo(-50, 3);
    expect(camera.altitude).toBeCloseTo(400, 3);
  });

  it('keeps following inside its altitude bounds', () => {
    const { camera } = makeCamera(0, 0, 6, 100);
    camera.setTarget(0, 990);
    for (let i = 0; i < 600; i++) camera.update(DT);
    expect(camera.altitude).toBe(1000);
  });

  it('ignores its target while auto-panning', () => {
    const { camera } = makeCamera(0, 120, 6, 0);
    camera.autoPan = true;
    camera.setTarget(500, 500);
    camera.update(DT);
    expect(camera.x).toBe(0);
    expect(camera.altitude).toBeCloseTo(2, 9);
  });

  it('interpolates x for rendering', () => {
    const { camera } = makeCamera(0, 0, 6, 0);
    camera.setTarget(100, 0);
    camera.update(DT);
    expect(camera.renderX(0)).toBe(0);
    expect(camera.renderX(1)).toBeCloseTo(camera.x, 12);
    expect(camera.renderX(0.5)).toBeCloseTo(camera.x / 2, 12);
  });

  it('holds its pose for a frozen step, so rendering stays still', () => {
    const { camera } = makeCamera(0, 0, 6, 0);
    camera.setTarget(100, 300);
    camera.update(DT);
    camera.hold();
    expect(camera.renderX(0)).toBe(camera.x);
    expect(camera.renderAltitude(0)).toBe(camera.altitude);
  });

  it('snaps to a position without interpolating', () => {
    const { camera } = makeCamera(0);
    camera.setPosition(250, 600);
    expect(camera.renderX(0)).toBe(250);
    expect(camera.renderAltitude(0)).toBe(600);
  });
});
