/** The browser's side of an event target: listeners by event type, fired by hand (the tests run without a DOM). */
export class FakeTarget {
  private readonly listeners = new Map<string, Set<(e: unknown) => void>>();

  addEventListener(type: string, fn: (e: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    this.listeners.set(type, set.add(fn));
  }

  removeEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  getBoundingClientRect() {
    return { left: 0, top: 0 };
  }

  /** Returns the event, to see what the listeners did with it. */
  fire(type: string, event: Record<string, unknown> = {}): { defaultPrevented: boolean } {
    const e = { target: null, cancelable: true, ...event, defaultPrevented: false, preventDefault: () => void (e.defaultPrevented = true) };
    for (const fn of this.listeners.get(type) ?? []) fn(e);
    return e;
  }

  get count(): number {
    return [...this.listeners.values()].reduce((n, set) => n + set.size, 0);
  }
}
