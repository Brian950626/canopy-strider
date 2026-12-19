import { describe, expect, it } from 'vitest';
import { Camera } from '../../src/rendering/Camera';

const DT = 1 / 60;

function makeCamera(start = 0, speed = 120) {
  const settings = { autoPanSpeed: speed };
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
