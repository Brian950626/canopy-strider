import { describe, expect, it } from 'vitest';
import { InputManager } from '../../src/core/InputManager';
import { FakeTarget } from '../helpers/fakeTarget';

const DT = 1 / 60;

function makeInput(bufferTime = 0.12) {
  const settings = { bufferTime };
  return { input: new InputManager(settings), settings };
}

describe('InputManager', () => {
  it('holds raw events until the next fixed step', () => {
    const { input } = makeInput();
    input.press('jump');
    expect(input.isDown('jump')).toBe(false);
    input.beginStep(DT);
    expect(input.isDown('jump')).toBe(true);
  });

  it('reports a press edge only on the first step after the press', () => {
    const { input } = makeInput();
    input.press('left');
    input.beginStep(DT);
    expect(input.wasPressed('left')).toBe(true);
    input.beginStep(DT);
    expect(input.wasPressed('left')).toBe(false);
    expect(input.isDown('left')).toBe(true);
  });

  it('reports a release edge and clears the held state', () => {
    const { input } = makeInput();
    input.press('grapple');
    input.beginStep(DT);
    input.release('grapple');
    input.beginStep(DT);
    expect(input.wasReleased('grapple')).toBe(true);
    expect(input.isDown('grapple')).toBe(false);
  });

  it('keeps a tap that starts and ends between two steps as a press and a release', () => {
    const { input } = makeInput();
    input.press('jump');
    input.release('jump');
    input.beginStep(DT);
    expect(input.wasPressed('jump')).toBe(true);
    expect(input.wasReleased('jump')).toBe(true);
    expect(input.isDown('jump')).toBe(false);
    expect(input.consumeBuffered('jump')).toBe(true);
  });

  it('lets a buffered press be consumed once', () => {
    const { input } = makeInput();
    input.press('jump');
    input.beginStep(DT);
    expect(input.consumeBuffered('jump')).toBe(true);
    expect(input.consumeBuffered('jump')).toBe(false);
  });

  it('keeps a buffered press for bufferTime, then drops it', () => {
    const { input } = makeInput(0.12);
    input.press('jump');
    input.beginStep(DT); // age 0
    for (let i = 0; i < 7; i++) input.beginStep(DT); // age 7/60 = 0.1167
    expect(input.hasBuffered('jump')).toBe(true);
    input.beginStep(DT); // age 8/60 = 0.1333
    expect(input.hasBuffered('jump')).toBe(false);
    expect(input.consumeBuffered('jump')).toBe(false);
  });

  it('reads bufferTime live from its settings', () => {
    const { input, settings } = makeInput(0.12);
    settings.bufferTime = 0;
    input.press('jump');
    input.beginStep(DT);
    expect(input.hasBuffered('jump')).toBe(true);
    input.beginStep(DT);
    expect(input.hasBuffered('jump')).toBe(false);
  });

  it('keeps an action down while any of its sources is still held', () => {
    const { input } = makeInput();
    input.press('left', 'KeyA');
    input.press('left', 'ArrowLeft');
    input.beginStep(DT);
    input.release('left', 'KeyA');
    input.beginStep(DT);
    expect(input.isDown('left')).toBe(true);
    expect(input.wasReleased('left')).toBe(false);
    input.release('left', 'ArrowLeft');
    input.beginStep(DT);
    expect(input.isDown('left')).toBe(false);
  });

  it('ignores a repeated press from a source that is already held', () => {
    const { input } = makeInput();
    input.press('jump', 'Space');
    input.beginStep(DT);
    input.consumeBuffered('jump');
    input.press('jump', 'Space');
    input.beginStep(DT);
    expect(input.wasPressed('jump')).toBe(false);
    expect(input.consumeBuffered('jump')).toBe(false);
  });

  it('releases every held action on releaseAll (window blur)', () => {
    const { input } = makeInput();
    input.press('left', 'KeyA');
    input.press('grapple', 'Mouse0');
    input.beginStep(DT);
    input.releaseAll();
    input.beginStep(DT);
    expect(input.isDown('left')).toBe(false);
    expect(input.isDown('grapple')).toBe(false);
    expect(input.wasReleased('grapple')).toBe(true);
  });

  it('gives the horizontal axis from left and right', () => {
    const { input } = makeInput();
    input.beginStep(DT);
    expect(input.axisX()).toBe(0);
    input.press('right');
    input.beginStep(DT);
    expect(input.axisX()).toBe(1);
    input.press('left');
    input.beginStep(DT);
    expect(input.axisX()).toBe(0);
    input.release('right');
    input.beginStep(DT);
    expect(input.axisX()).toBe(-1);
  });

  it('tracks the latest pointer position in screen pixels', () => {
    const { input } = makeInput();
    input.setPointer(120, 80);
    input.setPointer(300, 200);
    expect(input.pointer).toEqual({ x: 300, y: 200 });
  });
});

describe('InputManager.clear', () => {
  it('lets go of what is held, and forgets presses that nothing has answered yet', () => {
    const { input } = makeInput();
    input.press('grapple');
    input.press('jump');
    input.release('jump');
    input.beginStep(DT);
    input.press('left'); // no step has seen this one
    input.clear();
    input.beginStep(DT);
    expect(input.isDown('grapple')).toBe(false);
    expect(input.wasReleased('grapple')).toBe(true); // the vine lets go as ever
    expect(input.hasBuffered('jump')).toBe(false); // or a new climb would start with a jump
    expect(input.wasPressed('left')).toBe(false);
    expect(input.isDown('left')).toBe(false);
  });

  it('takes the next press of the same key', () => {
    const { input } = makeInput();
    input.press('jump', 'Space');
    input.beginStep(DT);
    input.clear();
    input.beginStep(DT);
    input.press('jump', 'Space');
    input.beginStep(DT);
    expect(input.wasPressed('jump')).toBe(true);
    expect(input.isDown('jump')).toBe(true);
  });
});

describe('InputManager with touch controls', () => {
  it('uses the pointer by default, once it has moved', () => {
    const { input } = makeInput();
    expect(input.touch).toBe(false);
    expect(input.pointerActive()).toBe(false);
    input.setPointer(10, 20);
    expect(input.pointerActive()).toBe(true);
  });

  it('never dashes toward an old pointer while fingers steer, and takes the mouse back after', () => {
    const { input } = makeInput();
    input.setPointer(10, 20);
    input.touch = true;
    expect(input.pointerActive()).toBe(false);
    input.touch = false;
    expect(input.pointerActive()).toBe(true);
  });
});

describe('InputManager.attach', () => {
  const setup = () => {
    const { input } = makeInput();
    const win = new FakeTarget();
    const surface = new FakeTarget();
    const detach = input.attach(win as unknown as Window, surface as unknown as HTMLElement);
    const held = () => {
      input.beginStep(DT);
      return (['left', 'right', 'up', 'down', 'jump', 'dash', 'grapple'] as const).filter((a) => input.isDown(a));
    };
    return { input, win, surface, detach, held };
  };

  it('keeps every key of the desktop version', () => {
    const { win, held } = setup();
    const keys = { KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', Space: 'jump', ShiftLeft: 'dash', ShiftRight: 'dash' };
    for (const [code, action] of Object.entries(keys)) {
      win.fire('keydown', { code });
      expect(held(), code).toEqual([action]);
      win.fire('keyup', { code });
      expect(held(), code).toEqual([]);
    }
  });

  it('keeps the mouse: left button for the vine where it points, right button for the dash', () => {
    const { input, win, surface, held } = setup();
    win.fire('pointermove', { clientX: 300, clientY: 200 });
    expect(input.pointer).toEqual({ x: 300, y: 200 });
    surface.fire('mousedown', { button: 0, clientX: 310, clientY: 190 });
    expect(input.pointer).toEqual({ x: 310, y: 190 });
    expect(held()).toEqual(['grapple']);
    surface.fire('mousedown', { button: 2, clientX: 310, clientY: 190 });
    expect(held()).toEqual(['dash', 'grapple']);
    win.fire('mouseup', { button: 0 });
    win.fire('mouseup', { button: 2 });
    expect(held()).toEqual([]);
  });

  it('leaves aiming and hooking to the touch controls while they are on, but not the keys', () => {
    const { input, win, surface, held } = setup();
    win.fire('pointermove', { clientX: 300, clientY: 200 });
    input.touch = true;
    // A finger on the stick moves the pointer too, and some browsers send a mouse press after a tap.
    win.fire('pointermove', { clientX: 40, clientY: 500 });
    surface.fire('mousedown', { button: 0, clientX: 40, clientY: 500 });
    expect(held()).toEqual([]);
    expect(input.pointer).toEqual({ x: 300, y: 200 });
    win.fire('keydown', { code: 'Space' });
    surface.fire('mousedown', { button: 2, clientX: 40, clientY: 500 });
    expect(held()).toEqual(['jump', 'dash']);
  });

  it('removes every listener', () => {
    const { win, surface, detach } = setup();
    expect(win.count + surface.count).toBeGreaterThan(0);
    detach();
    expect(win.count + surface.count).toBe(0);
  });
});
