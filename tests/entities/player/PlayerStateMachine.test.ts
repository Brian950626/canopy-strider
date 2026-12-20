import { describe, expect, it } from 'vitest';
import { PlayerStateMachine, type PlayerState, type PlayerStateId } from '../../../src/entities/player/PlayerStateMachine';

interface Ctx {
  log: string[];
  next: PlayerStateId | null;
}

function state(id: PlayerStateId): PlayerState<Ctx> {
  return {
    id,
    enter: (ctx, from) => ctx.log.push(`enter ${id} from ${from ?? 'none'}`),
    update: (ctx) => {
      ctx.log.push(`update ${id}`);
      const next = ctx.next;
      ctx.next = null;
      return next;
    },
    exit: (ctx, to) => ctx.log.push(`exit ${id} to ${to}`),
  };
}

function makeMachine() {
  const ctx: Ctx = { log: [], next: null };
  const fsm = new PlayerStateMachine<Ctx>([state('grounded'), state('airborne'), state('swinging')], ctx, 'grounded');
  return { ctx, fsm };
}

const DT = 1 / 60;

describe('PlayerStateMachine', () => {
  it('starts in the initial state and enters it', () => {
    const { ctx, fsm } = makeMachine();
    expect(fsm.current).toBe('grounded');
    expect(ctx.log).toEqual(['enter grounded from none']);
  });

  it('stays in its state when update returns null', () => {
    const { ctx, fsm } = makeMachine();
    fsm.update(DT);
    expect(fsm.current).toBe('grounded');
    expect(ctx.log.at(-1)).toBe('update grounded');
  });

  it('exits the old state before entering the one update returns', () => {
    const { ctx, fsm } = makeMachine();
    ctx.log.length = 0;
    ctx.next = 'airborne';
    fsm.update(DT);
    expect(fsm.current).toBe('airborne');
    expect(fsm.previous).toBe('grounded');
    expect(ctx.log).toEqual(['update grounded', 'exit grounded to airborne', 'enter airborne from grounded']);
  });

  it('can be forced into a state', () => {
    const { ctx, fsm } = makeMachine();
    ctx.log.length = 0;
    fsm.set('swinging');
    expect(fsm.current).toBe('swinging');
    expect(ctx.log).toEqual(['exit grounded to swinging', 'enter swinging from grounded']);
  });

  it('reports each transition to its listener', () => {
    const { ctx, fsm } = makeMachine();
    const seen: string[] = [];
    fsm.onTransition = (from, to) => seen.push(`${from}->${to}`);
    ctx.next = 'airborne';
    fsm.update(DT);
    ctx.next = 'swinging';
    fsm.update(DT);
    expect(seen).toEqual(['grounded->airborne', 'airborne->swinging']);
  });

  it('counts the time spent in the current state', () => {
    const { ctx, fsm } = makeMachine();
    fsm.update(DT);
    fsm.update(DT);
    expect(fsm.timeInState).toBeCloseTo(2 * DT, 12);
    ctx.next = 'airborne';
    fsm.update(DT);
    expect(fsm.timeInState).toBe(0);
  });

  it('refuses a state it does not know', () => {
    const ctx: Ctx = { log: [], next: null };
    expect(() => new PlayerStateMachine<Ctx>([state('grounded')], ctx, 'airborne')).toThrow(/airborne/);
  });
});
