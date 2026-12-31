import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { InputManager } from '../../src/core/InputManager';
import { TouchControls, stickDirections, touchWanted } from '../../src/core/TouchControls';

const DT = 1 / 60;
const R = 60;
const stick = createConfig().touch.stick;

function hands() {
  const input = new InputManager({ bufferTime: 0.12 });
  const touch = new TouchControls(input, stick);
  touch.stickRadius = R;
  /** Run one fixed step and tell what is held. */
  const held = () => {
    input.beginStep(DT);
    return (['left', 'right', 'up', 'down', 'jump', 'dash', 'grapple'] as const).filter((a) => input.isDown(a));
  };
  return { input, touch, held };
}

describe('touchWanted', () => {
  it('follows the device on auto and the player otherwise', () => {
    expect(touchWanted('auto', true)).toBe(true);
    expect(touchWanted('auto', false)).toBe(false);
    expect(touchWanted('on', false)).toBe(true);
    expect(touchWanted('off', true)).toBe(false);
  });

  it('ships on auto, so that a desktop sees nothing of it', () => {
    expect(createConfig().touch.mode).toBe('auto');
  });
});

describe('stickDirections', () => {
  const at = (degrees: number, push = 1) => {
    const a = (degrees * Math.PI) / 180;
    return stickDirections(Math.cos(a) * push, -Math.sin(a) * push, stick).sort();
  };

  it('holds nothing while the thumb only rests on it', () => {
    expect(stickDirections(0, 0, stick)).toEqual([]);
    expect(at(0, stick.deadZone * 0.9)).toEqual([]);
    expect(at(90, stick.deadZone * 0.9)).toEqual([]);
  });

  it('knows the eight directions of a dash', () => {
    expect(at(0)).toEqual(['right']);
    expect(at(180)).toEqual(['left']);
    expect(at(90)).toEqual(['up']);
    expect(at(-90)).toEqual(['down']);
    expect(at(50)).toEqual(['right', 'up']);
    expect(at(130)).toEqual(['left', 'up']);
    expect(at(-50)).toEqual(['down', 'right']);
    expect(at(-130)).toEqual(['down', 'left']);
  });

  it('runs along a branch without falling through it when the thumb sags', () => {
    for (const degrees of [-30, -20, -10, 10, 20, 30]) {
      expect(at(degrees)).toEqual(['right']);
      expect(at(180 - degrees)).toEqual(['left']);
    }
    // Straight down, but only a little: a thumb that settles, not an order.
    expect(at(-90, stick.verticalDeadZone * 0.9)).toEqual([]);
  });

  it('reels straight up without pumping sideways when the thumb leans', () => {
    for (const degrees of [75, 80, 100, 105]) expect(at(degrees)).toEqual(['up']);
  });

  it('never holds two opposite directions', () => {
    for (let degrees = 0; degrees < 360; degrees += 5) {
      const d = at(degrees);
      expect(d.includes('left') && d.includes('right')).toBe(false);
      expect(d.includes('up') && d.includes('down')).toBe(false);
      expect(d.length).toBeGreaterThan(0); // a full push always means something
    }
  });
});

describe('TouchControls: the stick', () => {
  it('starts neutral wherever the thumb lands, then steers from there', () => {
    const { touch, held } = hands();
    touch.down(1, 'stick', 100, 500);
    expect(held()).toEqual([]);
    touch.move(1, 100 + R, 500);
    expect(held()).toEqual(['right']);
    touch.move(1, 100 - R, 500);
    expect(held()).toEqual(['left']);
  });

  it('changes over in one step: the old direction goes as the new one comes', () => {
    const { touch, input, held } = hands();
    touch.down(1, 'stick', 100, 500);
    touch.move(1, 100 + R, 500);
    held();
    touch.move(1, 100 - R, 500);
    input.beginStep(DT);
    expect(input.axisX()).toBe(-1);
  });

  it('lets go of every direction when the thumb lifts', () => {
    const { touch, held } = hands();
    touch.down(1, 'stick', 100, 500);
    touch.move(1, 100 + R * 0.75, 500 - R * 0.8);
    expect(held()).toEqual(['right', 'up']);
    touch.up(1);
    expect(held()).toEqual([]);
    expect(touch.stick.held).toBe(false);
  });

  it('is pulled along by a thumb that slides far, so turning back stays quick', () => {
    const { touch, held } = hands();
    touch.down(1, 'stick', 100, 500);
    touch.move(1, 400, 500);
    expect(touch.stick.base).toEqual({ x: 400 - R, y: 500 });
    expect(touch.stick.knob).toEqual({ x: R, y: 0 });
    touch.move(1, 400 - R * 1.5, 500); // back over the middle by half the radius
    expect(held()).toEqual(['left']);
  });

  it('listens to one thumb: another finger on it changes nothing', () => {
    const { touch, held } = hands();
    touch.down(1, 'stick', 100, 500);
    touch.move(1, 100 + R, 500);
    touch.down(2, 'stick', 100, 500);
    touch.move(2, 100 - R, 500);
    expect(held()).toEqual(['right']);
    touch.up(2);
    expect(held()).toEqual(['right']);
  });
});

describe('TouchControls: buttons', () => {
  it('maps jump, dash and vine to the same actions as the keys and the mouse', () => {
    const { touch, held } = hands();
    touch.down(1, 'jump', 700, 300);
    expect(held()).toEqual(['jump']);
    touch.up(1);
    touch.down(2, 'dash', 700, 300);
    expect(held()).toEqual(['dash']);
    touch.up(2);
    touch.down(3, 'vine', 700, 300);
    expect(held()).toEqual(['grapple']);
    touch.up(3);
    expect(held()).toEqual([]);
  });

  it('gives a press edge and a buffered press, as a key does', () => {
    const { touch, input } = hands();
    touch.down(1, 'jump', 700, 300);
    input.beginStep(DT);
    expect(input.wasPressed('jump')).toBe(true);
    expect(input.consumeBuffered('jump')).toBe(true);
    touch.up(1);
    input.beginStep(DT);
    expect(input.wasReleased('jump')).toBe(true);
  });

  it('keeps a tap between two steps', () => {
    const { touch, input } = hands();
    touch.down(1, 'dash', 700, 300);
    touch.up(1);
    input.beginStep(DT);
    expect(input.consumeBuffered('dash')).toBe(true);
    expect(input.isDown('dash')).toBe(false);
  });

  it('stays held when the thumb slides off its button', () => {
    const { touch, held } = hands();
    touch.down(1, 'jump', 700, 300);
    touch.move(1, 400, 100);
    expect(held()).toEqual(['jump']);
    expect(touch.isHeld('jump')).toBe(true);
    touch.up(1);
    expect(touch.isHeld('jump')).toBe(false);
  });

  it('is held until the last of two fingers lets go', () => {
    const { touch, held } = hands();
    touch.down(1, 'jump', 700, 300);
    touch.down(2, 'jump', 710, 300);
    touch.up(1);
    expect(held()).toEqual(['jump']);
    touch.up(2);
    expect(held()).toEqual([]);
  });
});

describe('TouchControls: several fingers at once', () => {
  it('runs, jumps and dashes together', () => {
    const { touch, held } = hands();
    touch.down(1, 'stick', 100, 500);
    touch.move(1, 100 + R, 500);
    touch.down(2, 'jump', 700, 300);
    touch.down(3, 'dash', 640, 320);
    expect(held()).toEqual(['right', 'jump', 'dash']);
    touch.up(3);
    expect(held()).toEqual(['right', 'jump']);
    touch.up(1);
    expect(held()).toEqual(['jump']);
  });

  it('pumps and reels while the other thumb holds the vine', () => {
    const { touch, held } = hands();
    touch.down(5, 'vine', 700, 200);
    touch.down(6, 'stick', 100, 500);
    touch.move(6, 100 - R * 0.7, 500 - R * 0.7);
    expect(held()).toEqual(['left', 'up', 'grapple']);
  });

  it('shares an action with the keyboard', () => {
    const { touch, input, held } = hands();
    input.press('jump', 'Space');
    touch.down(1, 'jump', 700, 300);
    touch.up(1);
    expect(held()).toEqual(['jump']);
    input.release('jump', 'Space');
    expect(held()).toEqual([]);
  });

  it('starts over when a finger lands again whose lift got lost', () => {
    const { touch, held } = hands();
    touch.down(1, 'jump', 700, 300);
    touch.down(1, 'dash', 640, 320);
    expect(held()).toEqual(['dash']);
    touch.up(1);
    expect(held()).toEqual([]);
  });
});

describe('TouchControls: pointing at the scene', () => {
  it('hooks where the finger lands and holds on until it lifts', () => {
    const { touch, held } = hands();
    expect(touch.aimPoint).toBeNull();
    touch.down(1, 'scene', 420, 160);
    expect(touch.aimPoint).toEqual({ x: 420, y: 160 });
    expect(held()).toEqual(['grapple']);
    touch.move(1, 430, 150);
    expect(touch.aimPoint).toEqual({ x: 430, y: 150 });
    touch.up(1);
    expect(held()).toEqual([]);
    expect(touch.aimPoint).toBeNull();
  });

  it('does not aim with the stick or the buttons', () => {
    const { touch } = hands();
    touch.down(1, 'stick', 100, 500);
    touch.move(1, 160, 500);
    touch.down(2, 'vine', 700, 200);
    expect(touch.aimPoint).toBeNull();
  });

  it('goes from vine to vine: a second finger lets go of the first hold and hooks anew', () => {
    const { touch, input } = hands();
    touch.down(1, 'scene', 420, 160);
    input.beginStep(DT);
    input.consumeBuffered('grapple');
    touch.down(2, 'scene', 600, 100);
    input.beginStep(DT);
    expect(input.wasReleased('grapple')).toBe(true); // the swing ends
    expect(input.isDown('grapple')).toBe(true);
    expect(input.hasBuffered('grapple')).toBe(true); // and the next hook is ready
    expect(touch.aimPoint).toEqual({ x: 600, y: 100 });
    // The first finger has nothing left to let go of.
    touch.up(1);
    input.beginStep(DT);
    expect(input.isDown('grapple')).toBe(true);
    touch.up(2);
    input.beginStep(DT);
    expect(input.isDown('grapple')).toBe(false);
  });

  it('hands the aim back to the vine button when that hooks after the scene', () => {
    const { touch } = hands();
    touch.down(1, 'scene', 420, 160);
    touch.down(2, 'vine', 700, 200);
    expect(touch.aimPoint).toBeNull();
    expect(touch.isHeld('vine')).toBe(true);
  });
});

describe('TouchControls: losing the fingers', () => {
  it('lets go of everything at once', () => {
    const { touch, held } = hands();
    touch.down(1, 'stick', 100, 500);
    touch.move(1, 100 + R, 500);
    touch.down(2, 'jump', 700, 300);
    touch.down(3, 'scene', 420, 160);
    held();
    touch.releaseAll();
    expect(held()).toEqual([]);
    expect(touch.stick.held).toBe(false);
    expect(touch.aimPoint).toBeNull();
    // What those fingers still do means nothing any more.
    touch.move(1, 100 - R, 500);
    touch.up(2);
    expect(held()).toEqual([]);
  });

  it('ignores fingers it never saw land', () => {
    const { touch, held } = hands();
    touch.move(9, 10, 10);
    touch.up(9);
    expect(held()).toEqual([]);
  });

  it('survives a window blur that already released the actions', () => {
    const { touch, input, held } = hands();
    touch.down(1, 'jump', 700, 300);
    held();
    input.releaseAll();
    touch.releaseAll();
    expect(held()).toEqual([]);
    touch.down(2, 'jump', 700, 300);
    expect(held()).toEqual(['jump']);
  });
});
