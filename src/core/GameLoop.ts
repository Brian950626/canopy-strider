/**
 * Fixed-timestep game loop ("Fix Your Timestep").
 *
 * Physics always advances in steps of exactly `fixedDt`, so swing and glide feel the
 * same on 60 Hz and 240 Hz displays. Rendering happens once per display frame and gets
 * `alpha`, the fraction of a step that has accumulated but not been simulated yet, to
 * interpolate between the previous and current physics state.
 *
 * The settings object is read on every tick, so the DevPanel can edit it live.
 */
export interface LoopSettings {
  /** Seconds per physics step (1/60 by spec). */
  fixedDt: number;
  /** Longest real frame we accept, in seconds; longer frames (tab switch, breakpoint) are clamped. */
  maxFrameTime: number;
  /** Hard cap on physics steps per display frame; excess whole steps are dropped. */
  maxSubSteps: number;
  /** 0 pauses, 1 is real time, 0.5 is slow motion. */
  timeScale: number;
}

export interface LoopHandlers {
  update(dt: number): void;
  render(alpha: number): void;
}

export interface FrameReport {
  /** Physics steps run this frame. */
  steps: number;
  /** Interpolation factor handed to render, in [0, 1). */
  alpha: number;
  /** Simulation time discarded this frame because maxSubSteps was reached, in seconds. */
  droppedTime: number;
}

/** Absorbs float error so 144 frames of 1/144 s count as exactly 60 steps of 1/60 s. */
const STEP_EPSILON = 1e-9;

export class GameLoop {
  private accumulator = 0;
  private stepsTotal = 0;
  private discardNextFrame = false;

  constructor(
    private readonly settings: LoopSettings,
    private readonly handlers: LoopHandlers,
  ) {
    if (!(settings.fixedDt > 0)) {
      throw new RangeError(`GameLoop: fixedDt must be > 0, got ${settings.fixedDt}`);
    }
  }

  /** Total physics steps simulated since creation. */
  get totalSteps(): number {
    return this.stepsTotal;
  }

  /** Advance by one display frame; `frameSeconds` is the real time since the previous frame. */
  tick(frameSeconds: number): FrameReport {
    const { fixedDt, maxFrameTime, timeScale } = this.settings;
    const maxSubSteps = Math.max(1, Math.floor(this.settings.maxSubSteps));

    const usable = Number.isFinite(frameSeconds) && !this.discardNextFrame;
    this.discardNextFrame = false;
    const frame = usable ? Math.min(Math.max(frameSeconds, 0), maxFrameTime) : 0;
    this.accumulator += frame * Math.max(timeScale, 0);

    let steps = 0;
    while (steps < maxSubSteps && this.accumulator + STEP_EPSILON >= fixedDt) {
      this.handlers.update(fixedDt);
      this.accumulator -= fixedDt;
      steps++;
    }

    let droppedTime = 0;
    if (this.accumulator + STEP_EPSILON >= fixedDt) {
      // Out of budget: drop whole steps but keep the fractional remainder for smooth alpha.
      const excessSteps = Math.floor((this.accumulator + STEP_EPSILON) / fixedDt);
      droppedTime = excessSteps * fixedDt;
      this.accumulator -= droppedTime;
    }
    if (this.accumulator < 0) this.accumulator = 0;

    this.stepsTotal += steps;
    const alpha = Math.min(this.accumulator / fixedDt, 1 - STEP_EPSILON);
    this.handlers.render(alpha);
    return { steps, alpha, droppedTime };
  }

  /**
   * Forget accumulated time and ignore the next frame's elapsed time. Call it when the tab
   * becomes visible again: the first frame after that spans the whole hidden period.
   */
  reset(): void {
    this.accumulator = 0;
    this.discardNextFrame = true;
  }
}
