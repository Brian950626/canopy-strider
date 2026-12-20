import { describe, expect, it } from 'vitest';
import { InputManager } from '../../src/core/InputManager';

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
