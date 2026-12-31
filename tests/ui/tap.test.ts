import { describe, expect, it } from 'vitest';
import { onTap } from '../../src/ui/tap';
import { FakeTarget } from '../helpers/fakeTarget';

const finger = (identifier: number, clientX = 0, clientY = 0) => ({ changedTouches: [{ identifier, clientX, clientY }] });

function setup() {
  const button = new FakeTarget();
  let taps = 0;
  onTap(button as unknown as HTMLElement, () => taps++);
  return { button, taps: () => taps };
}

describe('onTap', () => {
  it('works by mouse and keyboard as any button: both are a click', () => {
    const { button, taps } = setup();
    button.fire('click');
    expect(taps()).toBe(1);
  });

  it('acts as the finger lifts, and lets no click come after it', () => {
    const { button, taps } = setup();
    button.fire('touchstart', finger(7, 100, 50));
    expect(taps()).toBe(0);
    const lift = button.fire('touchend', finger(7, 104, 47)); // a thumb always rolls a little
    expect(taps()).toBe(1);
    expect(lift.defaultPrevented).toBe(true);
  });

  it('does not act for a finger that scrolled the page or changed its mind', () => {
    const { button, taps } = setup();
    button.fire('touchstart', finger(7, 100, 150));
    button.fire('touchend', finger(7, 100, 60));
    button.fire('touchstart', finger(8, 100, 150));
    button.fire('touchend', { ...finger(8, 101, 150), cancelable: false }); // the browser took it for a scroll
    button.fire('touchstart', finger(9, 100, 150));
    button.fire('touchcancel', finger(9, 100, 150));
    button.fire('touchend', finger(9, 100, 150));
    expect(taps()).toBe(0);
  });

  it('knows its own finger from others', () => {
    const { button, taps } = setup();
    button.fire('touchend', finger(3)); // never landed here
    button.fire('touchstart', finger(4, 100, 50));
    button.fire('touchend', finger(3, 100, 50));
    expect(taps()).toBe(0);
    button.fire('touchend', finger(4, 100, 50));
    expect(taps()).toBe(1);
  });
});
