/**
 * Tweakpane v4 debug panel. Toggle with `~` (the Backquote key) or open with `?debug=true`.
 *
 * Every value in src/config/*.json is bound here and edited in place on the live config
 * object; "Export config JSON" prints the tuned values so they can be pasted back.
 */
import { Pane, type FolderApi } from 'tweakpane';
import { CONFIG_FILES, type GameConfig } from '../config';

/** Debug-only switches that are not part of the game config. */
export interface DebugState {
  interpolation: boolean;
  showAnchors: boolean;
  autoPan: boolean;
  jumpAltitude: number;
}

/** Read-only numbers the game writes every frame for the monitors. */
export interface LoopStats {
  fps: number;
  renderer: string;
  stepsPerFrame: number;
  alpha: number;
  droppedMs: number;
  totalSteps: number;
  cameraAltitude: number;
  branches: number;
  anchors: number;
}

export interface DevPanelHooks {
  /** Tree shape changed: regenerate and redraw. */
  onWorldChanged(): void;
  /** Only colours or drawing style changed: redraw. */
  onVisualsChanged(): void;
  /** render.display changed (resolution cap). */
  onDisplayChanged(): void;
  onJumpAltitude(altitude: number): void;
  onAutoPanChanged(enabled: boolean): void;
  onShowAnchorsChanged(visible: boolean): void;
}

type Range = readonly [min: number, max: number, step?: number];
type NumberRecord = Record<string, unknown>;

const MONITOR_INTERVAL_MS = 100;
const MAX_ALTITUDE = 20000;

const TRUNK_RANGES: Record<string, Range> = {
  height: [1000, MAX_ALTITUDE, 100],
  baseHalfWidth: [20, 400, 1],
  topHalfWidth: [5, 200, 1],
  rootFlare: [0, 300, 1],
  rootFlareHeight: [10, 1000, 1],
  sampleSpacing: [5, 200, 1],
  swayAmplitude: [0, 400, 1],
  swayWavelength: [200, 6000, 10],
  wobbleAmplitude: [0, 100, 1],
  wobbleWavelength: [50, 2000, 10],
};

const BRANCH_RANGES: Record<string, Range> = {
  startAltitude: [0, 3000, 10],
  topMargin: [0, 2000, 10],
  spacing: [40, 1000, 5],
  spacingJitter: [0, 0.95, 0.01],
  sameSideChance: [0, 1, 0.01],
  minLength: [20, 1000, 5],
  maxLength: [20, 1000, 5],
  topLengthScale: [0.1, 2, 0.01],
  minAngleDeg: [-30, 80, 1],
  maxAngleDeg: [-30, 80, 1],
  curvature: [0, 0.6, 0.01],
  embedRatio: [0, 1, 0.01],
  baseThickness: [2, 80, 1],
  tipThickness: [1, 40, 1],
  segments: [1, 24, 1],
  minTipClearance: [0, 300, 1],
  midAnchorMinLength: [0, 1000, 5],
  midAnchorT: [0.1, 0.9, 0.01],
};

const GROUND_RANGES: Record<string, Range> = {
  halfWidth: [200, 10000, 50],
  depth: [50, 3000, 10],
  mudDepthRatio: [0, 1, 0.01],
};

const ALPHA: Range = [0, 1, 0.01];
const BAND: Range = [-1, 1, 0.01];

/** Bounded sliders for render.config.json; counts are capped so a typo cannot freeze the tab. */
const RENDER_RANGES: Record<string, Record<string, Range>> = {
  display: { resolutionCap: [0.5, 4, 0.25] },
  trunk: {
    shadeFrom: BAND,
    shadeAlpha: ALPHA,
    rimFrom: BAND,
    rimAlpha: ALPHA,
    highlightFrom: BAND,
    highlightTo: BAND,
    highlightAlpha: ALPHA,
    barkStreakCount: [0, 16, 1],
    barkWidth: [0, 12, 0.5],
    barkAlpha: ALPHA,
  },
  branch: { shadeAlpha: ALPHA },
  anchor: {
    radius: [1, 30, 0.5],
    ringRadius: [1, 60, 0.5],
    ringWidth: [0, 10, 0.5],
    alpha: ALPHA,
    ringAlpha: ALPHA,
  },
  ground: {
    surfaceWidth: [0, 20, 0.5],
    rippleCount: [0, 200, 1],
    rippleWidth: [0, 10, 0.5],
    rippleAlpha: ALPHA,
    rippleMinLength: [0, 600, 5],
    rippleMaxLength: [0, 600, 5],
  },
};

export class DevPanel {
  private readonly pane: Pane;

  constructor(
    private readonly config: GameConfig,
    private readonly debug: DebugState,
    private readonly stats: LoopStats,
    private readonly hooks: DevPanelHooks,
  ) {
    this.pane = new Pane({ title: 'DevPanel  [ ~ ]' });
    this.setHidden(!DevPanel.requestedByUrl());

    this.buildStats();
    this.buildLoop();
    this.buildCamera();
    this.buildTree();
    this.buildPalette();
    this.buildRenderStyle();
    this.pane.addButton({ title: 'Export config JSON' }).on('click', () => void this.exportConfig());

    window.addEventListener('keydown', this.onKeyDown);
  }

  static requestedByUrl(): boolean {
    return new URLSearchParams(window.location.search).get('debug') === 'true';
  }

  get visible(): boolean {
    return !this.pane.hidden;
  }

  toggle(): void {
    this.setHidden(!this.pane.hidden);
  }

  /** Monitors poll with setInterval even when hidden; disabling the pane stops their timers. */
  private setHidden(hidden: boolean): void {
    this.pane.hidden = hidden;
    this.pane.disabled = hidden;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.pane.dispose();
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code !== 'Backquote' && e.key !== '~') return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
    e.preventDefault();
    this.toggle();
  };

  private buildStats(): void {
    const f = this.pane.addFolder({ title: 'Stats' });
    const ro = { readonly: true, interval: MONITOR_INTERVAL_MS } as const;
    f.addBinding(this.stats, 'fps', { ...ro, view: 'graph', min: 0, max: 240, label: 'fps graph' });
    f.addBinding(this.stats, 'fps', { ...ro, format: (v: number) => v.toFixed(1) });
    f.addBinding(this.stats, 'renderer', { ...ro });
    f.addBinding(this.stats, 'stepsPerFrame', { ...ro, label: 'steps/frame', format: (v: number) => v.toFixed(0) });
    f.addBinding(this.stats, 'alpha', { ...ro, format: (v: number) => v.toFixed(3) });
    f.addBinding(this.stats, 'droppedMs', { ...ro, label: 'dropped ms', format: (v: number) => v.toFixed(1) });
    f.addBinding(this.stats, 'totalSteps', { ...ro, label: 'total steps', format: (v: number) => v.toFixed(0) });
    f.addBinding(this.stats, 'cameraAltitude', { ...ro, label: 'camera alt', format: (v: number) => v.toFixed(0) });
    f.addBinding(this.stats, 'branches', { ...ro, format: (v: number) => v.toFixed(0) });
    f.addBinding(this.stats, 'anchors', { ...ro, format: (v: number) => v.toFixed(0) });
  }

  private buildLoop(): void {
    const loop = this.config.physics.loop;
    const f = this.pane.addFolder({ title: 'Loop · physics.config', expanded: false });
    // Fixed by spec (1/60 s): shown, never polled (interval 0), changed only in the JSON file.
    f.addBinding(loop, 'fixedDt', { readonly: true, interval: 0, format: (v: number) => `${v.toFixed(5)} s` });
    f.addBinding(loop, 'timeScale', { min: 0, max: 2, step: 0.05 });
    f.addBinding(loop, 'maxSubSteps', { min: 1, max: 16, step: 1 });
    f.addBinding(loop, 'maxFrameTime', { min: 0.05, max: 1, step: 0.01 });
  }

  private buildCamera(): void {
    const cam = this.config.world.camera;
    const f = this.pane.addFolder({ title: 'Camera · world.config' });
    f.addBinding(this.debug, 'interpolation');
    f.addBinding(this.debug, 'autoPan', { label: 'auto pan' }).on('change', (ev) => this.hooks.onAutoPanChanged(ev.value));
    f.addBinding(cam, 'autoPanSpeed', { label: 'pan speed', min: 0, max: 3000, step: 10 });
    f.addBinding(cam, 'zoom', { min: 0.05, max: 2, step: 0.01 });
    f.addBinding(cam, 'startAltitude', { label: 'start alt*', min: 0, max: MAX_ALTITUDE, step: 10 });
    f.addBinding(this.debug, 'jumpAltitude', { label: 'jump to alt', min: 0, max: MAX_ALTITUDE, step: 10 }).on(
      'change',
      (ev) => this.hooks.onJumpAltitude(ev.value),
    );
  }

  private buildTree(): void {
    const world = this.config.world;
    const onWorld = () => this.hooks.onWorldChanged();
    const f = this.pane.addFolder({ title: 'Tree · world.config', expanded: false });

    const seed = f.addBinding(world, 'seed', { min: 0, max: 99999, step: 1 }).on('change', onWorld);
    f.addBinding(world, 'groundY', { min: -2000, max: 2000, step: 10 }).on('change', onWorld);
    f.addButton({ title: 'Random seed' }).on('click', () => {
      // Debug-only randomness; the tree itself stays seeded. refresh() emits 'change' -> onWorld.
      world.seed = Math.floor(Math.random() * 100000);
      seed.refresh();
    });
    f.addBinding(this.debug, 'showAnchors', { label: 'show anchors' }).on('change', (ev) =>
      this.hooks.onShowAnchorsChanged(ev.value),
    );

    bindNumbers(f.addFolder({ title: 'trunk', expanded: false }), world.trunk, TRUNK_RANGES, onWorld);
    bindNumbers(f.addFolder({ title: 'branches', expanded: false }), world.branches, BRANCH_RANGES, onWorld);
    // The swamp is drawn, not generated: a redraw is enough.
    const onVisuals = () => this.hooks.onVisualsChanged();
    bindNumbers(f.addFolder({ title: 'ground', expanded: false }), world.ground, GROUND_RANGES, onVisuals);
  }

  private buildPalette(): void {
    const onVisuals = () => this.hooks.onVisualsChanged();
    const f = this.pane.addFolder({ title: 'Palette · biomes.config', expanded: false });
    for (const biome of this.config.biomes.biomes) {
      const sub = f.addFolder({ title: `${biome.name} (${biome.id})` });
      for (const key of Object.keys(biome.palette)) {
        sub.addBinding(biome.palette, key as keyof typeof biome.palette).on('change', onVisuals);
      }
    }
  }

  private buildRenderStyle(): void {
    const f = this.pane.addFolder({ title: 'Render style · render.config', expanded: false });
    for (const [section, values] of Object.entries(this.config.render)) {
      const onChange =
        section === 'display' ? () => this.hooks.onDisplayChanged() : () => this.hooks.onVisualsChanged();
      bindNumbers(f.addFolder({ title: section, expanded: false }), values, RENDER_RANGES[section] ?? {}, onChange);
    }
  }

  private async exportConfig(): Promise<void> {
    const files = Object.fromEntries(
      (Object.keys(CONFIG_FILES) as (keyof GameConfig)[]).map((key) => [CONFIG_FILES[key], this.config[key]]),
    );
    const text = JSON.stringify(files, null, 2);
    console.info('[DevPanel] Current config, one entry per file:\n' + text);
    try {
      await navigator.clipboard.writeText(text);
      console.info('[DevPanel] Config copied to clipboard.');
    } catch {
      console.info('[DevPanel] Clipboard unavailable; copy the JSON above from the console.');
    }
  }
}

/** Bind every numeric field of `obj` as a bounded slider; warns when a new config field has no range yet. */
function bindNumbers(folder: FolderApi, obj: NumberRecord, ranges: Record<string, Range>, onChange: () => void): void {
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value !== 'number') continue;
    const range = ranges[key];
    if (!range) console.warn(`[DevPanel] no slider range for "${key}"; add one in DevPanel.ts`);
    const params = range ? { min: range[0], max: range[1], step: range[2] } : {};
    folder.addBinding(obj, key, params).on('change', onChange);
  }
}
