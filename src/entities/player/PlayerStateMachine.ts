/**
 * Finite state machine for the player.
 *
 * Each state lives in its own file under ./states and decides its own exit: `update`
 * returns the id of the next state, or null to stay. The machine runs at most one
 * transition per fixed step (exit old, then enter new), so a state can never bounce
 * through several others inside one step.
 */
export type PlayerStateId = 'grounded' | 'airborne' | 'swinging' | 'gliding' | 'dashing';

export interface PlayerState<C> {
  readonly id: PlayerStateId;
  enter?(ctx: C, from: PlayerStateId | null): void;
  /** Simulate one fixed step; return the next state's id, or null to stay. */
  update(ctx: C, dt: number): PlayerStateId | null;
  exit?(ctx: C, to: PlayerStateId): void;
}

export class PlayerStateMachine<C> {
  /** Called after every transition (DevPanel log, later sound and particles via EventBus). */
  onTransition: ((from: PlayerStateId, to: PlayerStateId) => void) | null = null;

  private readonly states = new Map<PlayerStateId, PlayerState<C>>();
  private active: PlayerState<C>;
  private last: PlayerStateId | null = null;
  private elapsed = 0;

  constructor(
    states: readonly PlayerState<C>[],
    private readonly ctx: C,
    initial: PlayerStateId,
  ) {
    for (const state of states) this.states.set(state.id, state);
    this.active = this.lookup(initial);
    this.active.enter?.(ctx, null);
  }

  get current(): PlayerStateId {
    return this.active.id;
  }

  /** The state before the current one, or null before the first transition. */
  get previous(): PlayerStateId | null {
    return this.last;
  }

  /** Seconds of simulation spent in the current state. */
  get timeInState(): number {
    return this.elapsed;
  }

  update(dt: number): void {
    this.elapsed += dt;
    const next = this.active.update(this.ctx, dt);
    if (next !== null && next !== this.active.id) this.set(next);
  }

  /** Switch now, running exit and enter (also used to respawn). */
  set(to: PlayerStateId): void {
    const target = this.lookup(to);
    const from = this.active.id;
    this.active.exit?.(this.ctx, to);
    this.last = from;
    this.active = target;
    this.elapsed = 0;
    target.enter?.(this.ctx, from);
    this.onTransition?.(from, to);
  }

  private lookup(id: PlayerStateId): PlayerState<C> {
    const state = this.states.get(id);
    if (!state) throw new Error(`PlayerStateMachine: no state registered for "${id}"`);
    return state;
  }
}
