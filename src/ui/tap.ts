/**
 * A button for finger, mouse and key alike. Browsers send no click for a finger that taps while
 * another one is down (a thumb still on the stick), so a finger counts as soon as it lifts.
 */

/** A thumb rolls about this much while it taps, in px. */
const TAP_SLOP = 12;

export function onTap(button: HTMLElement, act: () => void): void {
  let finger: { id: number; x: number; y: number } | null = null;
  button.addEventListener(
    'touchstart',
    (e) => {
      const t = e.changedTouches[0];
      if (t) finger = { id: t.identifier, x: t.clientX, y: t.clientY };
    },
    { passive: true },
  );
  button.addEventListener('touchcancel', () => (finger = null));
  button.addEventListener('touchend', (e) => {
    const from = finger;
    const t = [...e.changedTouches].find((touch) => touch.identifier === from?.id);
    if (!from || !t) return;
    finger = null;
    // It scrolled the page, or slid off the button: no tap.
    if (!e.cancelable || Math.hypot(t.clientX - from.x, t.clientY - from.y) > TAP_SLOP) return;
    e.preventDefault(); // or a click would follow and act a second time
    act();
  });
  button.addEventListener('click', act);
}
