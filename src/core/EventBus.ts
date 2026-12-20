/**
 * Typed publish/subscribe bus that decouples gameplay from its side effects
 * (hitstop, screen shake, and later sound and particles).
 *
 * `E` maps each event name to its payload type, so emit and on are checked at compile
 * time. Handlers run synchronously in subscription order; a handler may unsubscribe
 * itself (or others) while an event is being delivered.
 */
type Handler<P> = (payload: P) => void;

export class EventBus<E extends object> {
  private readonly handlers = new Map<keyof E, Set<Handler<never>>>();

  /** Subscribe; returns a function that unsubscribes. */
  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler as Handler<never>);
    return () => {
      set.delete(handler as Handler<never>);
    };
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.handlers.get(type);
    if (!set || set.size === 0) return;
    // Copy so handlers can unsubscribe during delivery without skipping others.
    for (const handler of [...set]) (handler as Handler<E[K]>)(payload);
  }

  clear(): void {
    this.handlers.clear();
  }
}
