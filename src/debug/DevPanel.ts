/**
 * Tweakpane v4 debug panel. Toggle with `~` (the Backquote key) or open with `?debug=true`.
 *
 * Every value in src/config/*.json is bound here and edited in place on the live config
 * object; "Export config JSON" prints the tuned values so they can be pasted back.
 */
import { Pane, type FolderApi } from 'tweakpane';
import { CONFIG_FILES, type BuffId, type GameConfig } from '../config';
import { archetypeOf } from '../world/TreeGenerator';

/** Debug-only switches that are not part of the game config. */
export interface DebugState {
  interpolation: boolean;
  showAnchors: boolean;
  autoPan: boolean;
  cameraFollow: boolean;
  showWind: boolean;
  jumpAltitude: number;
  /** Altitude to teleport the player and camera to (Environment preview). */
  previewAltitude: number;
  weatherMode: 'auto' | 'clear' | 'mist' | 'storm' | 'snow';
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
  playerState: string;
  playerSpeed: number;
  playerAltitude: number;
  ropeLength: number;
  windX: number;
  windY: number;
  energy: number;
  dashCooldown: number;
  biome: string;
  weather: string;
  /** Seeds, clock and unlocked abilities of the current climb. */
  climb: string;
  /** Airflow sight: seeds toward its unlock, gliding or not, fade and streaks drawn. */
  airflow: string;
  /** Flow combo: the chain in flight (multiplier, links, points, time left) and the climb's total. */
  flow: string;
  /** Special anchors: springs coiled, twigs cracking or broken, rods charged. */
  specials: string;
  /** Health, stamina, what works on the climber, difficulty here and the miasma. */
  survival: string;
  /** Mode, and in endless mode the loaded chunks, the cloud floor and the loaded top. */
  endless: string;
  /** The climber on screen: Aoi's clip and frame, or the drawn figure and what she lacks. */
  figure: string;
  /** Pictures (public/assets/): how many are in use, and every file the game can use, one a line. */
  pictures: string;
  pictureList: string;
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
  /** Put the player back at its spawn point. */
  onRespawn(): void;
  /** Player size or colours changed: rebuild its drawing. */
  onPlayerLookChanged(): void;
  /** Wind settings changed: re-place the thermals. */
  onWindChanged(): void;
  onShowWindChanged(visible: boolean): void;
  /** Fire a grapple hit's hitstop and shake, to tune them without hooking. */
  onTestJuice(): void;
  /** Fill the wind energy and clear the dash cooldown. */
  onRefillEnergy(): void;
  /** Teleport the player (and camera) to an altitude to preview its biome and weather. */
  onPreviewAltitude(altitude: number): void;
  onWeatherModeChanged(mode: DebugState['weatherMode']): void;
  /** Parallax silhouettes or particles settings changed: rebuild them. */
  onEnvironmentChanged(): void;
  onToggleMute(): void;
  /** Seed placement settings changed: place them again and restart the climb. */
  onSeedsChanged(): void;
  /** Unlock thresholds or bonus dashes changed: apply what is unlocked now. */
  onUnlocksChanged(): void;
  /** Collect the next remaining seed (or all of them) as if touched. */
  onCollectSeeds(all: boolean): void;
  onRestartClimb(): void;
  /** Stand on the summit branch (finishes the climb). */
  onGoSummit(): void;
  /** Special anchor placement changed: mark the anchors again (also resets their state). */
  onSpecialsChanged(): void;
  /** Fill every copper blossom's charge, to test a discharge without a storm. */
  onChargeRods(): void;
  /** Start a classic climb or an endless run, from the start. */
  onSwitchMode(mode: 'classic' | 'endless'): void;
  /** Endless settings changed: start the endless run over (in endless mode). */
  onEndlessChanged(): void;
  /** The mist tide was switched on or off, for the next endless run. */
  onTideToggled(): void;
  /** Survival tools: whole again, a hit, a buff. */
  onHeal(): void;
  onTestHurt(): void;
  /** Drink a healing potion where the climber stands. */
  onDrinkPotion(): void;
  onGiveBuff(id: BuffId): void;
  /** Where hazards, buffs or air streams are placed changed: place them again. */
  onSurvivalPlacement(): void;
  /** Load every picture again and check it. */
  onReloadPictures(): void;
  /** Touch controls switched on or off, or their numbers changed. */
  onTouchChanged(): void;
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
  swayAmplitude: [0, 600, 1],
  swayWavelength: [200, MAX_ALTITUDE, 10],
  wobbleAmplitude: [0, 100, 1],
  wobbleWavelength: [50, 2000, 10],
};

const BRANCH_RANGES: Record<string, Range> = {
  startAltitude: [0, 3000, 10],
  topMargin: [0, 2000, 10],
  spacing: [40, 1500, 5], // per side
  helixPitch: [0, 9000, 50], // 0: no long and short turns round the trunk
  helixDepth: [0, 0.9, 0.01],
  spacingJitter: [0, 0.95, 0.01],
  sideOffset: [0, 1, 0.01], // 0.5: the right side sits half a slot up, so equal sides alternate
  leftSpacingScale: [0.2, 3, 0.01],
  rightSpacingScale: [0.2, 3, 0.01],
  minLength: [20, 1200, 5],
  maxLength: [20, 1200, 5],
  leftLengthScale: [0.2, 3, 0.01],
  rightLengthScale: [0.2, 3, 0.01],
  topLengthScale: [0.1, 2, 0.01],
  minAngleDeg: [-30, 80, 1],
  maxAngleDeg: [-30, 80, 1],
  curvature: [0, 0.6, 0.01],
  embedRatio: [0, 1, 0.01],
  baseThickness: [2, 80, 1],
  tipThickness: [1, 40, 1],
  segments: [1, 24, 1],
  minTipClearance: [0, 300, 1],
  midAnchorMinLength: [0, 2000, 5], // longer than any branch = no mid anchors
  midAnchorT: [0.1, 0.9, 0.01],
  anchorReach: [0, 600, 5], // tip anchor this far past the tip (spiral fir)
};

/** Archetype terrain: open gaps with their updrafts, crossbars, droops (0 turns one off). */
const TERRAIN_RANGES: Record<string, Range> = {
  rootHolds: [0, 4, 1], // hookable aerial roots under each long limb
  rootHoldBranch: [0, 1250, 10],
  rootHoldMin: [0, 600, 10],
  rootHoldMax: [0, 600, 10],
  ledgeCount: [0, 12, 1],
  ledgeFrom: [0, 1, 0.01],
  ledgeTo: [0, 1, 0.01],
  ledgeReach: [0, 600, 10],
  crosswind: [0, 500, 5],
  crosswindWave: [200, 9500, 50],
  gapCount: [0, 6, 1],
  gapHeight: [0, 2000, 10],
  gapFrom: [0, 1, 0.01], // share of the tree's height
  gapTo: [0, 1, 0.01], // keep gaps below the storm band: no cover from lightning in them
  gapLiftStrength: [0, 1500, 10],
  gapLiftRadius: [20, 800, 5],
  gapLiftMargin: [0, 1000, 10], // the column's faded ends must lie outside the gap
  gapLiftOffset: [0, 1500, 10],
  gapApproachDrop: [0, 800, 10], // approach bar under a gap: both side ladders meet it
  crossbarCount: [0, 12, 1],
  crossbarReach: [0, 1500, 10],
  crossbarThickness: [2, 80, 1],
  crossbarArch: [0, 200, 1],
  droopChance: [0, 1, 0.01],
  droopAfter: [0, 10, 1], // a side's lowest limbs that never droop
  droopMinDeg: [-60, 0, 1],
  droopMaxDeg: [-60, 0, 1],
};

/** Archetype decoration (0 turns a feature off). */
const DECOR_RANGES: Record<string, Range> = {
  rootsPerBranch: [0, 12, 1],
  rootMinBranchLength: [0, 1500, 10],
  rootMinLength: [0, 800, 5],
  rootMaxLength: [0, 800, 5],
  canopyMinBranchLength: [0, 1500, 10],
  canopyRadius: [0, 1, 0.01],
  canopyLift: [0, 1, 0.01],
  canopyBackScale: [0.5, 3, 0.01],
  tierSpacing: [0, 1500, 10],
  tierHeight: [0, 1500, 10],
  tierBaseWidth: [0, 1500, 10],
  tierTopWidth: [0, 1000, 10],
  tierTwist: [0, 400, 1],
  hollowCount: [0, 12, 1],
  hollowFrom: [0, 1, 0.01],
  hollowTo: [0, 1, 0.01],
  hollowWidth: [0, 1, 0.01],
  hollowHeight: [0, 1200, 10],
  barkTint: [0, 1, 0.01],
};

const GROUND_RANGES: Record<string, Range> = {
  halfWidth: [200, 10000, 50],
  depth: [50, 3000, 10],
  mudDepthRatio: [0, 1, 0.01],
};

const PLAYER_RANGES: Record<string, Range> = {
  width: [8, 80, 1],
  height: [16, 120, 1],
  spawnX: [-3000, 3000, 10],
  spawnAltitude: [0, MAX_ALTITUDE, 10],
  gravity: [200, 8000, 10],
  fallGravityScale: [0.5, 3, 0.05],
  maxFallSpeed: [200, 4000, 10],
  runSpeed: [50, 1200, 5],
  groundAccel: [100, 20000, 50],
  groundDecel: [100, 20000, 50],
  airAccel: [0, 10000, 50],
  airDecel: [0, 10000, 50],
  jumpSpeed: [100, 2500, 10],
  jumpCutMultiplier: [0, 1, 0.01],
  coyoteTime: [0, 0.5, 0.005],
  groundSnap: [0, 40, 1],
  dropThroughTime: [0, 1, 0.01],
};

const INPUT_RANGES: Record<string, Range> = { bufferTime: [0, 0.5, 0.005] };

const SWING_RANGES: Record<string, Range> = {
  tension: [0.01, 1, 0.01],
  stretchDamping: [0, 3, 0.05],
  substeps: [1, 16, 1],
  gravityScale: [0, 3, 0.05],
  pumpAccel: [0, 5000, 10],
  reelSpeed: [0, 1500, 10],
  minLength: [10, 600, 5],
  maxLength: [50, 2000, 10],
  maxSpeed: [200, 6000, 50],
  drag: [0, 3, 0.01],
};

const GRAPPLE_RANGES: Record<string, Range> = {
  maxRange: [50, 2000, 10],
  aimAssistRadius: [0, 600, 5],
};

const ROPE_RANGES: Record<string, Range> = {
  segments: [1, 64, 1],
  iterations: [1, 100, 1],
  damping: [0.5, 1, 0.005],
  gravityScale: [0, 3, 0.05],
  straightenFrom: [0.5, 1, 0.005],
};

const GLIDE_RANGES: Record<string, Range> = {
  liftCoefficient: [0, 0.05, 0.0002],
  maxLift: [0, 20000, 100],
  drag: [0, 0.01, 0.0001],
  stallDrag: [0, 0.2, 0.001],
  stallAngle: [0, 89, 1],
  steerAccel: [0, 3000, 10],
  turnAccel: [0, 5000, 10],
  deployDelay: [0, 0.5, 0.01],
  gravityScale: [0, 3, 0.05],
  substeps: [1, 16, 1],
};

const WIND_RANGES: Record<string, Range> = {
  baseX: [-600, 600, 5],
  gustStrength: [0, 800, 5],
  gustScale: [0.0001, 0.01, 0.0001],
  gustSpeed: [0, 3, 0.01],
  gustVertical: [0, 1, 0.01],
  thermalStartAltitude: [0, MAX_ALTITUDE, 10],
  thermalSpacing: [100, 4000, 10],
  thermalSpread: [0, 2000, 10],
  thermalRadiusMin: [10, 600, 5],
  thermalRadiusMax: [10, 600, 5],
  thermalHeightMin: [50, 4000, 10],
  thermalHeightMax: [50, 4000, 10],
  thermalStrengthMin: [0, 2000, 10],
  thermalStrengthMax: [0, 2000, 10],
  thermalEdgeFade: [0, 0.5, 0.01],
  thermalPulse: [0, 2, 0.01],
  thermalPulseSpeed: [0, 5, 0.05],
  swirlStrength: [0, 600, 5],
  swirlWavelength: [20, 2000, 10],
  swirlSpeed: [0, 10, 0.1],
};

const JUICE_RANGES: Record<string, Range> = {
  hitstopDuration: [0, 0.3, 0.005],
  hitstopCooldown: [0, 2, 0.01],
  hitTrauma: [0, 1, 0.01],
  traumaDecay: [0, 10, 0.05],
  shakeMaxOffset: [0, 60, 0.5],
  shakeFrequency: [0, 80, 0.5],
  trailInterval: [0.005, 0.3, 0.005],
  trailCount: [0, 30, 1],
  trailLifetime: [0, 2, 0.01],
  trailMinSpeed: [0, 3000, 10],
  trailAlpha: [0, 1, 0.01],
};

const DASH_RANGES: Record<string, Range> = {
  speed: [200, 3000, 10],
  duration: [0.02, 0.6, 0.01],
  cooldown: [0, 2, 0.01],
  exitSpeedScale: [0, 1, 0.01],
  gravityScale: [0, 1, 0.01],
  airDashes: [0, 5, 1],
};

const ENERGY_RANGES: Record<string, Range> = {
  max: [10, 500, 5],
  dashCost: [0, 200, 1],
  landRefill: [0, 500, 5],
  groundRegenRate: [0, 1000, 5],
  thermalThreshold: [0, 1000, 5],
  thermalRearmLift: [0, 1000, 5],
  thermalEntryRefill: [0, 200, 1],
  thermalRegenRate: [0, 500, 1],
  thermalRearmTime: [0, 5, 0.05],
};

const DASH_FEEL_RANGES: Record<string, Range> = {
  dashTrauma: [0, 1, 0.01],
  dashStretch: [0, 0.8, 0.01],
  dashTrailInterval: [0.005, 0.1, 0.001],
  dashImpactHitstop: [0, 0.2, 0.005],
  dashImpactTrauma: [0, 1, 0.01],
  springTrauma: [0, 1, 0.01],
  snapTrauma: [0, 1, 0.01],
  rodStrikeTrauma: [0, 1, 0.01],
  dischargeTrauma: [0, 1, 0.01],
  dischargeHitstop: [0, 0.2, 0.005],
  comboBankTrauma: [0, 1, 0.01],
  comboDropTrauma: [0, 1, 0.01],
  minLandSquashSpeed: [0, 2000, 10],
  landSquashPerSpeed: [0, 0.002, 0.00001],
  maxLandSquash: [0, 0.5, 0.01],
  squashStiffness: [0, 3000, 10],
  squashDamping: [0, 120, 1],
  seedTrauma: [0, 1, 0.01],
  unlockTrauma: [0, 1, 0.01],
  hurtTrauma: [0, 1, 0.01],
  hurtHitstop: [0, 0.2, 0.005],
  shieldTrauma: [0, 1, 0.01],
  slipTrauma: [0, 1, 0.01],
  rockTrauma: [0, 1, 0.01],
  summitTrauma: [0, 1, 0.01],
};

const SEED_RANGES: Record<string, Range> = {
  count: [0, 40, 1],
  minAltitude: [0, 3000, 10],
  summitClearance: [0, 600, 5],
  perchShare: [0, 1, 0.01],
  hoverMin: [0, 250, 1],
  hoverMax: [0, 250, 1],
  perchFrom: [0, 1, 0.01],
  trunkClearance: [0, 200, 1],
  airOffsetMin: [0, 800, 5],
  airOffsetMax: [0, 800, 5],
  airDropMin: [0, 300, 1],
  airDropMax: [0, 300, 1],
  pickupRadius: [2, 80, 1],
  liftInset: [0, 500, 5], // a lift seed stays this far inside its gap (at most half of it)
};

/** Survival, hazards and buffs: what a slider guessed from the value would get wrong. */
const SURVIVAL_RANGES = {
  health: { max: [10, 400, 5], invulnerable: [0, 5, 0.05] },
  potions: { heal: [0, 200, 1], spacing: [200, 6000, 50], minAltitude: [0, MAX_ALTITUDE, 10], summitClearance: [0, 3000, 10], hover: [0, 120, 1], pickupRadius: [0, 120, 1], trunkClearance: [0, 200, 1], clear: [0, 600, 5] },
  stamina: { max: [10, 400, 5], holdFrom: [0, 100, 1], airDelay: [0, 3, 0.05] },
  streams: { drain: [0, 2, 0.05], updraftDrain: [0, 2, 0.05], dashRecovery: [1, 10, 0.5] },
  killPlane: { classicLag: [500, 12000, 50], endlessLagStart: [500, 12000, 50], endlessLagEnd: [500, 12000, 50], endlessFrom: [0, 40000, 100], endlessTo: [0, 90000, 100] },
  highAltitude: { extraDrain: [0, 3, 0.05] },
  tier: { fromAltitude: [0, MAX_ALTITUDE, 10], spacing: [0.7, 1.6, 0.01], wind: [0, 4, 0.05], hazards: [0, 5, 0.05], damage: [0, 5, 0.05], drain: [0, 4, 0.05] },
  endless: { perThousand: [0, 0.5, 0.001], max: [1, 6, 0.01] },
  species: { leech: [0, 10, 1], beetle: [0, 10, 1], hornet: [0, 10, 1], rockfall: [0, 10, 1] },
  hazards: { slow: [0.1, 1, 0.01], perThousand: [0, 12, 0.1], shakeTurns: [1, 12, 1], max: [0, 8, 1] },
  buff: { weight: [0, 10, 1], fromAltitude: [0, MAX_ALTITUDE, 10], range: [1, 3, 0.05], assist: [1, 5, 0.1] },
} satisfies Record<string, Record<string, Range>>;
/** Settings that decide where hazards, buffs and streams are; changing one places them again. */
const PLACEMENT_SECTIONS = new Set(['placement', 'streams', 'potions']);

/** Special anchors (world.config): placement shares re-mark the anchors; the rest is read live. */
const SPECIAL_RANGES: Record<string, Range> = {
  springShare: [0, 1, 0.01],
  springMinAltitude: [0, 9500, 10],
  springBoost: [0, 1500, 10],
  springLift: [0, 1500, 10],
  springMaxSpeed: [200, 4000, 10],
  springRecharge: [0, 20, 0.1],
  springMinHang: [0, 1, 0.01],
  deadwoodShare: [0, 1, 0.01],
  deadwoodMinAltitude: [0, 9500, 10],
  deadwoodBreakTime: [0.1, 6, 0.05],
  deadwoodMinHang: [0, 2, 0.01],
  deadwoodRegrowTime: [0, 30, 0.1],
  rodCount: [0, 12, 1],
  rodChargeRate: [0, 1, 0.005],
  rodAttractRadius: [0, 1000, 5],
  rodAttractHeight: [0, 2000, 10],
  rodDischargeEnergy: [0, 200, 1],
};

/** Endless mode (world.config): the chunk cycle, seams, streaming and the cloud floor. */
const ENDLESS_RANGES: Record<string, Range> = {
  cycleFrom: [500, 9000, 50], // later chunks are the classic tree from here to cycleTop
  cycleTop: [2000, MAX_ALTITUDE, 50],
  topMargin: [0, 600, 5],
  gapMinAbove: [0, 3000, 10],
  gapsPerChunk: [0, 4, 1],
  seamBlend: [0, 3000, 10],
  seamBarStep: [100, 600, 5], // at most this far between rungs across a seam
  seamBarReach: [100, 1500, 10],
  loadAhead: [500, 12000, 50],
  keepBelow: [500, 12000, 50],
  floorDepth: [0, 2000, 10],
  seedsPerChunk: [0, 30, 1],
};

/** The rising mist tide (world.config endless.tide), read live. */
const TIDE_RANGES: Record<string, Range> = {
  startAltitude: [-3000, 0, 10], // from the next run on
  delay: [0, 180, 1],
  startSpeed: [0, 200, 1],
  acceleration: [0, 2, 0.01],
  maxSpeed: [0, 400, 1],
  maxLag: [0, 12000, 50], // 0 = it may fall behind without limit
  catchUpSpeed: [0, 3000, 10],
  sinkDepth: [0, 1000, 5],
};

/** Special anchor keys that decide which anchors are special; changing one re-marks them. */
const SPECIAL_PLACEMENT_KEYS = new Set(['springShare', 'springMinAltitude', 'deadwoodShare', 'deadwoodMinAltitude', 'rodCount']);

/** Flow combo (abilities.config), read live. */
const COMBO_RANGES: Record<string, Range> = {
  linkTimeout: [0.5, 15, 0.1],
  minLinks: [1, 10, 1],
  newKindStep: [0, 2, 0.05],
  repeatStep: [0, 1, 0.01],
  maxMultiplier: [1, 20, 0.5],
  swingPoints: [0, 200, 1],
  thermalPoints: [0, 200, 1],
  dashPoints: [0, 200, 1],
  springPoints: [0, 200, 1],
  deadwoodPoints: [0, 200, 1],
  rodPoints: [0, 300, 1],
  thermalLinkLift: [0, 1500, 5],
  thermalRearmLift: [0, 500, 5],
  thermalRearmTime: [0, 5, 0.05],
};

/** render.config sections with their own DevPanel folder instead of Render style. */
const OWN_FOLDER_SECTIONS = new Set(['juice']);

/** The two values tuned most while playing; shown first and not repeated in their folders. */
const FEEL_KEYS = { swing: 'tension', player: 'coyoteTime' } as const;

const ALPHA: Range = [0, 1, 0.01];
const BAND: Range = [-1, 1, 0.01];

/** Pictures (assets.config.json): behind the tree, on it, and what keeps its surfaces readable. */
const PICTURE_RANGES = {
  background: { brightness: ALPHA, haze: ALPHA, seamCover: [0, 600, 5] },
  /** fromDepth, toDepth, depth: 0 is the farthest silhouette, 1 the nearest. */
  layer: {
    fromDepth: [0, 1, 0.05],
    toDepth: [0, 1, 0.05],
    depth: [0, 1, 0.05],
    factor: ALPHA,
    alpha: ALPHA,
    driftSpeed: [-200, 200, 1],
    tile: [64, 4000, 10],
  },
  tree: {
    trunkAlpha: ALPHA,
    branchTile: [32, 1024, 1],
    branchAlpha: ALPHA,
    canopyScale: [0.2, 3, 0.01],
    canopyTint: ALPHA,
    tierScale: [0.2, 3, 0.01],
    rootWidth: [2, 120, 1],
    rootTint: ALPHA,
    hollowScale: [0.2, 3, 0.01],
    hollowTint: ALPHA,
  },
  trunkTile: { banyan: [16, 2048, 1], spiralFir: [16, 2048, 1], windHollow: [16, 2048, 1] },
  foreground: { edgeWidth: [0, 12, 0.5], edgeLight: ALPHA, edgeAlpha: ALPHA, outlineWidth: [0, 12, 0.5], outlineDark: ALPHA, outlineAlpha: ALPHA },
  look: {
    frameHeight: [32, 320, 1],
    runFrom: [0, 400, 5],
    runTo: [0, 400, 5],
    hopRate: [0, 10, 0.1],
    hop: [0, 20, 0.5],
    rock: [0, 0.5, 0.01],
    airTilt: [-1, 1, 0.01],
    glidePitch: [0, 1.5, 0.01],
    ropeAngle: [-1, 1, 0.01],
    swingFollow: ALPHA,
    swingMaxTilt: [0, 3.1, 0.05],
    swingRaise: [-60, 80, 1],
    tiltSharpness: [0, 60, 1],
  },
  cloth: {
    flutter: [0, 0.2, 0.002],
    flutterSpeed: [0, 40, 0.5],
    waves: [0, 6, 0.1],
    calm: ALPHA,
    fullSpeed: [50, 2000, 10],
    lag: [0, 0.01, 0.0001],
    lift: [0, 2, 0.05],
    stiffness: [0, 600, 5],
    damping: [0, 60, 0.5],
    maxSway: [0, 0.4, 0.01],
  },
  clip: { fps: [0, 30, 0.5], pivotX: ALPHA, pivotY: ALPHA },
  /** Where a frame's cape is, as shares of the frame. */
  cape: { x: ALPHA, inner: ALPHA, reach: ALPHA, top: ALPHA, bottom: ALPHA, front: ALPHA },
  wireframe: { collisionWidth: [0.5, 12, 0.5], shapeWidth: [0.5, 12, 0.5], alpha: ALPHA },
} satisfies Record<string, Record<string, Range>>;

/** Atmosphere values are 0..1 densities and intensities. */
const ATMOSPHERE_RANGE: Range = ALPHA;
const WEATHER_RANGES: Record<string, Record<string, Range>> = {
  mist: { fromAltitude: [0, MAX_ALTITUDE, 10], toAltitude: [0, MAX_ALTITUDE, 10], edge: [0, 2000, 10], density: ALPHA },
  storm: {
    fromAltitude: [0, MAX_ALTITUDE, 10],
    toAltitude: [0, MAX_ALTITUDE, 10],
    edge: [0, 2000, 10],
    grip: ALPHA,
    lightningThreshold: ALPHA,
    rainDensity: ALPHA,
    sheenAlpha: ALPHA,
    // Lightning on the player (Milestone 6).
    hitRadius: [0, 300, 1], // 0 = lightning never hits
    coverHeight: [0, 1000, 5],
    knockbackSpeed: [0, 1500, 10],
    knockbackLift: [0, 1500, 10],
    stunTime: [0, 2, 0.01],
    energyCost: [0, 200, 1],
    rechargeDelay: [0, 5, 0.05],
    hitHitstop: [0, 0.3, 0.005],
    hitTrauma: ALPHA,
  },
  snow: { fromAltitude: [0, MAX_ALTITUDE, 10], toAltitude: [0, MAX_ALTITUDE, 10], edge: [0, 2000, 10], fallSpeed: [0, 800, 5], drift: [0, 4, 0.05] },
  gustWarning: { lead: [0, 3, 0.05], sensitivity: [0, 0.02, 0.0005], maxTilt: [0, 1.5, 0.01] },
};

/** Bounded sliders for render.config.json; counts are capped so a typo cannot freeze the tab. */
/** The crown at the summit, the same settings for each species. */
const CROWN_RANGES: Record<string, Range> = {
  rise: [40, 1000, 10], // px from the last branch to the tip of the trunk
  skirt: [-400, 800, 10], // px under the last branch where the leaves begin; negative: over it
  spread: [0, 1200, 10],
  lean: BAND, // -1 all to the left, 1 all to the right
  density: [0, 2, 0.05],
  clumpSize: [20, 300, 1],
  boughs: [0, 20, 1],
  boughWidth: [0, 100, 1],
  dustRise: [-120, 120, 1], // px/s, up; negative: it sinks
  dustDrift: [-200, 200, 1], // px/s, to the right
};
const RENDER_RANGES: Record<string, Record<string, Range>> = {
  display: { resolutionCap: [0.5, 4, 0.25], backdropResolution: [0.25, 1, 0.05] },
  trunk: {
    lightAt: BAND, // where the light falls: -1 the left edge, 1 the right
    shadeAlpha: ALPHA,
    highlightAlpha: ALPHA,
    highlightFocus: [1, 30, 0.5], // higher: a narrower highlight
    shadeSteps: [8, 160, 1],
    barkStreakCount: [0, 16, 1],
    barkWidth: [0, 12, 0.5],
    barkAlpha: ALPHA,
    colorBand: [10, 1000, 10],
  },
  branch: { shadeAlpha: ALPHA },
  player: {
    headRadius: [2, 30, 0.5],
    cornerRadius: [0, 30, 0.5],
    scarfLength: [0, 80, 1],
    scarfWidth: [0, 20, 0.5],
    scarfFlutterSpeed: [0, 40, 0.5],
    scarfFlutterAmount: [0, 1, 0.01],
    scarfTrailSpeed: [0, 600, 5],
  },
  rope: {
    width: [0.5, 12, 0.5],
    shadeWidth: [0, 16, 0.5],
    alpha: ALPHA,
  },
  glider: {
    span: [10, 200, 1],
    depth: [2, 60, 1],
    lift: [0, 100, 1],
    strutWidth: [0, 6, 0.5],
    maxPitch: [0, 1.2, 0.01],
  },
  wind: {
    gridSpacing: [30, 600, 10],
    arrowScale: [0, 2, 0.01],
    arrowWidth: [0.5, 6, 0.5],
    alpha: ALPHA,
    thermalAlpha: ALPHA,
  },
  aim: {
    radius: [2, 60, 0.5],
    width: [0, 10, 0.5],
    alpha: ALPHA,
    rangeAlpha: ALPHA,
  },
  parallax: {
    layers: [1, 8, 1],
    tileWidth: [400, 4000, 10], // a tiny tile would need thousands of tiles to fill the screen
    tileHeight: [400, 4000, 10],
    factorFar: [0, 1, 0.01],
    factorNear: [0, 1.5, 0.01],
    treesPerTile: [1, 20, 1],
    trunkWidthMin: [5, 400, 1],
    trunkWidthMax: [5, 400, 1],
    foliageSize: [0, 500, 1],
    foliageClumps: [0, 10, 1],
    fogMix: ALPHA,
    aerialFar: ALPHA,
    aerialNear: ALPHA,
    softnessFar: ALPHA,
    softnessNear: ALPHA,
    opacity: ALPHA,
  },
  rays: { count: [0, 12, 1], alpha: ALPHA, softness: ALPHA, slant: [-1, 1, 0.01] },
  particles: { maxPerKind: [0, 300, 1], cloudMax: [0, 80, 1], cloudBand: ALPHA, alpha: ALPHA, cloudAlpha: ALPHA },
  weatherView: {
    fogMaxAlpha: ALPHA,
    rainCount: [0, 600, 1],
    rainAlpha: ALPHA,
    flashAlpha: ALPHA,
    sparkCount: [0, 60, 1],
    sparkAlpha: ALPHA,
    boltSegments: [1, 30, 1],
    sheenInset: ALPHA,
    grassPerBranch: [0, 20, 1],
    snowCount: [0, 800, 1],
    snowAlpha: ALPHA,
  },
  streamView: { bodyAlpha: ALPHA, bodyLayers: [0, 6, 1], alpha: ALPHA, murkAlpha: ALPHA, haloAlpha: ALPHA, murkHaloAlpha: ALPHA, spacing: [30, 800, 5], headAngle: [0.1, 1.4, 0.01], lanes: [1, 7, 1], laneSpread: ALPHA },
  buffView: { plateAlpha: ALPHA, glowAlpha: ALPHA, glyphScale: [0.2, 1.6, 0.01] },
  hazardView: { rimAlpha: ALPHA, wingAlpha: ALPHA, warnAlpha: ALPHA, warnBand: ALPHA, warnDash: [2, 200, 1], warnGap: [2, 200, 1] },
  ui: { panelAlpha: ALPHA, edgeAlpha: ALPHA, midAt: ALPHA, lowAt: ALPHA, hurtEdgeAlpha: ALPHA, width: [180, 480, 1], fontSize: [10, 24, 1], smallSize: [9, 20, 1], numberSize: [10, 30, 1], headingWeight: [400, 900, 100], barHeight: [4, 30, 1], flashTime: [0, 2, 0.05], gainTime: [0, 5, 0.1] },
  muteButton: { alpha: ALPHA, iconScale: [0.1, 1, 0.01], size: [16, 120, 1], radius: [0, 60, 1] },
  treeDecor: {
    canopyBackAlpha: ALPHA,
    canopyFrontAlpha: ALPHA,
    canopyBiomeMix: ALPHA,
    canopyPuffs: [0, 24, 1],
    canopyPuffSpread: [0, 1.5, 0.01],
    canopySoftness: ALPHA,
    rootWidth: [0, 30, 0.5],
    rootAlpha: ALPHA,
    rootCurl: [0, 0.6, 0.01],
    rootBiomeMix: ALPHA,
    needleAlpha: ALPHA,
    needleBiomeMix: ALPHA,
    needleShade: ALPHA,
    tierSoftness: ALPHA,
    tierLight: ALPHA,
    leafAlpha: ALPHA,
    leafDark: ALPHA,
    leafLight: ALPHA,
    leafSpread: [0.5, 2, 0.05],
    leafSoftness: ALPHA,
    twigWidth: [0, 20, 0.5],
    hollowAlpha: ALPHA,
    hollowGlowAlpha: ALPHA,
    hollowGlowWidth: [0, 40, 0.5],
    hollowHaloScale: [1, 4, 0.05],
    hollowHaloAlpha: ALPHA,
    streakAlpha: ALPHA,
    streakWidth: [0, 20, 0.5],
    streakCount: [0, 24, 1],
    streakLength: [0, 6, 0.05],
    streakWave: [0, 60, 1],
  },
  specialAnchorView: {
    springRadius: [1, 40, 0.5], // the size reference for zoomed-out scaling: never 0
    minScreenRadius: [0, 30, 0.5],
    rodPetals: [0, 16, 1],
    rodArcs: [0, 12, 1],
    springCoils: [0.5, 8, 0.5],
    deadwoodGhostAlpha: ALPHA,
    rodGlowAlpha: ALPHA,
  },
  comboHud: {
    trackAlpha: ALPHA,
    totalAlpha: ALPHA,
  },
  updraftView: {
    alpha: ALPHA,
    streaks: [0, 24, 1],
    spread: [0, 1, 0.01],
    dashLength: [0, 400, 5],
    dashSpacing: [20, 800, 5],
    speed: [0, 1200, 10],
    width: [0.5, 20, 0.5],
    wave: [0, 80, 1],
    edgeFade: [0, 0.5, 0.01],
    headAngle: [0.1, 1.4, 0.01],
    haloAlpha: ALPHA,
  },
  airflow: {
    radius: [40, 600, 5], // the streak count grows with (radius / spacing)^2
    spacing: [24, 160, 1],
    minSpeed: [0, 200, 1],
    lengthScale: [0, 1, 0.01],
    minLength: [0, 80, 1],
    maxLength: [0, 160, 1],
    flowSpeed: [0, 4, 0.05],
    travel: [0, 120, 1],
    width: [0.5, 8, 0.5],
    alpha: ALPHA,
    edgeFade: [0, 1, 0.01], // share of the radius that fades out at the rim
    headLength: [0, 30, 0.5],
    headAngle: [0.1, 1.4, 0.01], // radians off the shaft
    haloWidth: [0, 20, 0.5],
    haloAlpha: ALPHA,
    thermalThreshold: [0, 400, 5],
    fadeIn: [0, 20, 0.5],
    fadeOut: [0, 20, 0.5],
  },
  seedView: {
    radius: [2, 30, 0.5],
    glowRadius: [0, 80, 1],
    glowAlpha: ALPHA,
    bobAmount: [0, 30, 0.5],
    bobSpeed: [0, 5, 0.05],
    swirlRadius: [0, 60, 0.5],
    swirlSpeed: [0, 5, 0.05],
    swirlWidth: [0, 6, 0.5],
    swirlSpan: [0, 2, 0.05],
    swirlAlpha: ALPHA,
    burstCount: [0, 60, 1],
    burstSpeed: [0, 600, 5],
    burstTime: [0.05, 3, 0.05],
    burstSize: [0.5, 12, 0.5],
    burstDrag: [0, 20, 0.5],
  },
  summitBeacon: {
    height: [0, 3000, 10],
    width: [0, 600, 5],
    alpha: ALPHA,
    ringRadius: [0, 160, 1],
    ringWidth: [0, 12, 0.5],
    ringAlpha: ALPHA,
    pulseSpeed: [0, 5, 0.05],
    pulseAmount: [0, 1, 0.01],
  },
  crown: {
    clearance: [0, 300, 5], // px the leaves before the trunk stay over every hold
    taperFrom: [0, 400, 5],
    taperCurve: [0.5, 4, 0.05],
    tipHalfWidth: [0.5, 30, 0.5],
    biomeMix: ALPHA,
    rimAlpha: ALPHA,
    rimFrom: [0, 0.95, 0.01],
    boughShade: ALPHA,
    eavesAlpha: ALPHA, // the shadow of the crown on its trunk
  },
  crownBanyan: CROWN_RANGES,
  crownSpiralFir: CROWN_RANGES,
  crownWindHollow: CROWN_RANGES,
  crownLight: {
    glowRadius: [0, 1500, 10],
    glowAlpha: ALPHA,
    coreRadius: [0, 800, 10],
    coreAlpha: ALPHA,
    bloomAlpha: ALPHA,
    breath: [0, 0.5, 0.01],
    breathSpeed: [0, 1, 0.01],
    shafts: [0, 24, 1],
    frontShare: ALPHA, // of the shafts, those before the tree
    shaftWidth: [10, 500, 5],
    shaftLength: [100, 2400, 10],
    shaftSpread: [0, 2400, 10],
    shaftSlant: [-1.5, 1.5, 0.01],
    shaftAlpha: ALPHA,
    swaySpeed: [0, 0.5, 0.005],
    swayAmount: [0, 200, 1],
    dust: [0, 300, 1],
    dustSize: [0.5, 24, 0.5],
    dustAlpha: ALPHA,
    dustReach: [50, 1500, 10],
    dustWander: [0, 120, 1],
    dustTwinkle: ALPHA,
  },
  progressHud: {
    x: [0, 400, 1],
    top: [0, 600, 1],
    bottomMargin: [0, 600, 1],
    width: [2, 40, 1],
    cornerRadius: [0, 20, 0.5],
    trackAlpha: ALPHA,
    bandAlpha: ALPHA,
    markerRadius: [1, 20, 0.5],
    bestWidth: [0, 40, 1],
    bestStroke: [0, 8, 0.5],
    seedOffset: [-60, 60, 1],
    seedRadius: [1, 12, 0.5],
    seedStroke: [0, 6, 0.5],
    summitRadius: [1, 20, 0.5],
    bannerFontSize: [8, 80, 1],
    bannerY: ALPHA,
    bannerTime: [0.2, 8, 0.1],
    bannerFade: [0, 2, 0.05],
  },
  results: { backdropAlpha: ALPHA, summitBackdropAlpha: ALPHA, summitDelay: [0, 6, 0.1], titleSize: [12, 60, 1], figureSize: [12, 60, 1], textSize: [10, 36, 1], labelSize: [9, 24, 1], width: [240, 900, 10], radius: [0, 40, 1] },
  anchor: {
    radius: [1, 30, 0.5],
    ringRadius: [1, 60, 0.5],
    ringWidth: [0, 10, 0.5],
    alpha: ALPHA,
    ringAlpha: ALPHA,
    // Screen px the anchors never shrink below when zoomed out (route readability).
    minScreenRadius: [0, 12, 0.5],
    minScreenRing: [0, 24, 0.5],
    minScreenRingWidth: [0, 6, 0.25],
  },
  ground: {
    surfaceWidth: [0, 20, 0.5],
    edgeLight: ALPHA,
    edgeMoss: ALPHA,
    barkMix: ALPHA,
    treadDepth: [0, 200, 1],
    treadMoss: ALPHA,
    treadAlpha: ALPHA,
    siltCount: [0, 200, 1],
    siltLength: [0, 2000, 10],
    siltHeight: [0, 200, 1],
    siltAlpha: ALPHA,
    contactAlpha: ALPHA,
    contactDark: ALPHA,
    contactSpread: [0, 5, 0.05],
    contactDepth: [0, 600, 5],
    rippleCount: [0, 200, 1],
    rippleWidth: [0, 10, 0.5],
    rippleAlpha: ALPHA,
    rippleMinLength: [0, 600, 5],
    rippleMaxLength: [0, 600, 5],
  },
};

/** Touch controls (touch.config.json): sizes in px on the glass, the view in px of the world. */
const TOUCH_RANGES = {
  /** Shares of the stick's radius; slopes: how steep a push must be to count as sideways, or as up and down. */
  stick: { radius: [30, 120, 1], knob: [8, 60, 1], deadZone: ALPHA, verticalDeadZone: ALPHA, horizontalSlope: [0, 3, 0.05], verticalSlope: [0, 3, 0.05] },
  size: { shortSide: [200, 1000, 10], min: [0.5, 1.5, 0.05], max: [0.5, 2.5, 0.05], jump: [22, 80, 1], vine: [22, 80, 1], dash: [22, 80, 1], corner: [16, 50, 1], gap: [0, 60, 1], edge: [0, 80, 1], stickEdge: [0, 120, 1], zonePad: [0, 160, 1], lift: [0, 200, 1] },
  view: { width: [200, 2000, 10], height: [200, 2000, 10], minZoom: [0.2, 1, 0.01] },
  aim: { lean: [0, 3, 0.05], facingLean: [0, 2, 0.05], far: [0, 2, 0.05], hidden: [0, 3, 0.05], keep: ALPHA, repeat: [0, 3, 0.05] },
  hud: { scale: [0.5, 1, 0.01], fullSide: [200, 1200, 10], edge: [0, 60, 1], gap: [0, 60, 1], barX: [0, 60, 1], barBottom: [0, 200, 1], comboTop: [0, 200, 1], comboRoom: [0, 240, 1], comboHalf: [20, 300, 1], bannerRoom: [0, 120, 1] },
  look: { alpha: ALPHA, heldAlpha: ALPHA, stickAlpha: ALPHA, iconScale: ALPHA, labelSize: [8, 24, 0.5], guardTime: [0, 2, 0.05] },
} satisfies Record<string, Record<string, Range>>;

export class DevPanel {
  private readonly pane: Pane;
  /** The active archetype's trunk / branches / decor folder (Tree folder). */
  private archetypeFolder: FolderApi | null = null;

  constructor(
    private readonly config: GameConfig,
    private readonly debug: DebugState,
    private readonly stats: LoopStats,
    private readonly hooks: DevPanelHooks,
  ) {
    this.pane = new Pane({ title: 'DevPanel  [ ~ ]' });
    // With folders open the panel is taller than the window. Scroll inside the panel, never
    // the page: focusing a control below the fold would otherwise scroll the game canvas away.
    const wrapper = this.pane.element.parentElement;
    // Above the results screen, so debug tools stay usable while it is open.
    if (wrapper) Object.assign(wrapper.style, { position: 'fixed', maxHeight: 'calc(100vh - 16px)', overflowY: 'auto', zIndex: '20', touchAction: 'pan-y' });
    if (wrapper) wrapper.style.maxHeight = 'calc(100dvh - 16px)'; // clear of a phone browser's bars; an older browser keeps the line above
    this.setHidden(!DevPanel.requestedByUrl());

    this.buildStats();
    this.buildEnvironment();
    this.buildFeel();
    this.buildLoop();
    this.buildCamera();
    this.buildTouch();
    this.buildPlayer();
    this.buildSwing();
    this.buildGlide();
    this.buildWind();
    this.buildJuice();
    this.buildDash();
    this.buildSurvival();
    this.buildClimb();
    this.buildFlow();
    this.buildEndless();
    this.buildWeatherAndAudio();
    this.buildTree();
    this.buildPalette();
    this.buildRenderStyle();
    this.buildPictures();
    this.pane.addButton({ title: 'Export config JSON' }).on('click', () => void this.exportConfig());

    window.addEventListener('keydown', this.onKeyDown);
  }

  static requestedByUrl(): boolean {
    return new URLSearchParams(window.location.search).get('debug') === 'true';
  }

  get visible(): boolean {
    return !this.pane.hidden;
  }

  /** Show values the game changed itself (e.g. a new tree seed from the results screen). */
  refresh(): void {
    this.pane.refresh();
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
    f.addBinding(this.stats, 'playerState', { ...ro, label: 'player state' });
    f.addBinding(this.stats, 'playerSpeed', { ...ro, label: 'speed px/s', format: (v: number) => v.toFixed(0) });
    f.addBinding(this.stats, 'playerAltitude', { ...ro, label: 'player alt', format: (v: number) => v.toFixed(0) });
    f.addBinding(this.stats, 'ropeLength', { ...ro, label: 'vine length', format: (v: number) => v.toFixed(0) });
    f.addBinding(this.stats, 'windX', { ...ro, label: 'wind x', format: (v: number) => v.toFixed(0) });
    f.addBinding(this.stats, 'windY', { ...ro, label: 'wind y (-up)', format: (v: number) => v.toFixed(0) });
    f.addBinding(this.stats, 'energy', { ...ro, label: 'wind energy', format: (v: number) => v.toFixed(1) });
    f.addBinding(this.stats, 'dashCooldown', { ...ro, label: 'dash cooldown', format: (v: number) => v.toFixed(2) });
    f.addBinding(this.stats, 'biome', { ...ro });
    f.addBinding(this.stats, 'weather', { ...ro });
    f.addBinding(this.stats, 'climb', { ...ro });
    f.addBinding(this.stats, 'airflow', { ...ro });
    f.addBinding(this.stats, 'flow', { ...ro, label: 'flow combo' });
    f.addBinding(this.stats, 'specials', { ...ro, label: 'special anchors' });
    f.addBinding(this.stats, 'survival', { ...ro, label: '生存 survival' });
    f.addBinding(this.stats, 'endless', { ...ro, label: 'mode / chunks' });
  }

  /** The values asked for most while tuning the swing, at the top of the panel. */
  private buildFeel(): void {
    const { swing, player } = this.config.physics;
    const f = this.pane.addFolder({ title: 'Feel · physics.config' });
    f.addBinding(swing, FEEL_KEYS.swing, { label: '擺盪張力 tension', ...rangeParams(SWING_RANGES[FEEL_KEYS.swing]) });
    f.addBinding(player, FEEL_KEYS.player, {
      label: '土狼時間 coyote',
      ...rangeParams(PLAYER_RANGES[FEEL_KEYS.player]),
      format: (v: number) => `${(v * 1000).toFixed(0)} ms`,
    });
  }

  private buildPlayer(): void {
    const { player, input } = this.config.physics;
    const f = this.pane.addFolder({ title: 'Player · physics.config', expanded: false });
    f.addButton({ title: 'Respawn' }).on('click', () => this.hooks.onRespawn());
    const onPlayer = (key: string) => {
      if (key === 'width' || key === 'height') this.hooks.onPlayerLookChanged();
    };
    bindValues(f, player, PLAYER_RANGES, onPlayer, [FEEL_KEYS.player]);
    bindValues(f.addFolder({ title: 'input', expanded: false }), input, INPUT_RANGES, noop);
  }

  private buildSwing(): void {
    const { swing, grapple, rope } = this.config.physics;
    const f = this.pane.addFolder({ title: 'Swing · physics.config', expanded: false });
    bindValues(f, swing, SWING_RANGES, noop, [FEEL_KEYS.swing]);
    bindValues(f.addFolder({ title: 'grapple', expanded: false }), grapple, GRAPPLE_RANGES, noop);
    bindValues(f.addFolder({ title: 'rope (vine)', expanded: false }), rope, ROPE_RANGES, noop);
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
    f.addBinding(this.debug, 'cameraFollow', { label: 'follow player' });
    f.addBinding(cam, 'followSharpness', { label: 'follow sharp', min: 0, max: 30, step: 0.1 });
    f.addBinding(cam, 'lookAhead', { label: 'look ahead', min: -600, max: 600, step: 10 });
    f.addBinding(this.debug, 'autoPan', { label: 'auto pan' }).on('change', (ev) => this.hooks.onAutoPanChanged(ev.value));
    f.addBinding(cam, 'autoPanSpeed', { label: 'pan speed', min: 0, max: 3000, step: 10 });
    f.addBinding(cam, 'zoom', { min: 0.05, max: 2, step: 0.01 });
    f.addBinding(cam, 'startAltitude', { label: 'start alt*', min: 0, max: MAX_ALTITUDE, step: 10 });
    f.addBinding(this.debug, 'jumpAltitude', { label: 'jump to alt', min: 0, max: MAX_ALTITUDE, step: 10 }).on(
      'change',
      (ev) => this.hooks.onJumpAltitude(ev.value),
    );
  }

  /** A phone shows them by itself; here by hand, to try them with the mouse. */
  private buildTouch(): void {
    const { touch } = this.config;
    const onTouch = () => this.hooks.onTouchChanged();
    const f = this.pane.addFolder({ title: '觸控 Touch · touch.config', expanded: false });
    f.addBinding(touch, 'mode', { label: '觸控模式', options: { '自動（看裝置）': 'auto', '開 on': 'on', '關 off': 'off' } }).on('change', onTouch);
    for (const name of ['stick', 'size', 'view', 'aim', 'hud', 'look'] as const) bindValues(f.addFolder({ title: name, expanded: false }), touch[name], TOUCH_RANGES[name], onTouch);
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
    // The swamp is drawn, not generated: a redraw is enough.
    const onVisuals = () => this.hooks.onVisualsChanged();
    bindValues(f.addFolder({ title: 'ground', expanded: false }), world.ground, GROUND_RANGES, onVisuals);

    // Archetype: switching rebuilds the folder below for the chosen tree, then regenerates.
    const options = Object.fromEntries(Object.entries(world.archetypes).map(([id, a]) => [`${a.name} (${id})`, id]));
    f.addBinding(world, 'archetype', { label: 'archetype', options }).on('change', () => {
      // After the current pane.refresh() pass (N on the results screen refreshes the pane),
      // so its folder is never disposed while the pane is still walking its children.
      queueMicrotask(() => this.buildArchetypeFolder(f));
      onWorld();
    });
    this.buildArchetypeFolder(f);
  }

  /** Only the active archetype's trunk, branches and decor (rebuilt when it changes). */
  private buildArchetypeFolder(parent: FolderApi): void {
    this.archetypeFolder?.dispose();
    const onWorld = () => this.hooks.onWorldChanged();
    const arch = archetypeOf(this.config.world);
    const f = parent.addFolder({ title: `archetype · ${arch.name}`, expanded: false });
    bindValues(f.addFolder({ title: 'trunk', expanded: false }), arch.trunk, TRUNK_RANGES, onWorld);
    bindValues(f.addFolder({ title: 'branches', expanded: false }), arch.branches, BRANCH_RANGES, onWorld);
    bindValues(f.addFolder({ title: 'decor', expanded: false }), arch.decor, DECOR_RANGES, onWorld);
    bindValues(f.addFolder({ title: 'terrain', expanded: false }), arch.terrain, TERRAIN_RANGES, onWorld);
    this.archetypeFolder = f;
  }

  private buildPalette(): void {
    const onVisuals = () => this.hooks.onVisualsChanged();
    const f = this.pane.addFolder({ title: 'Palette · biomes.config', expanded: false });
    for (const biome of this.config.biomes.biomes) {
      const sub = f.addFolder({ title: `${biome.name} (${biome.id})` });
      for (const key of Object.keys(biome.palette)) {
        sub.addBinding(biome.palette, key as keyof typeof biome.palette).on('change', onVisuals);
      }
      sub.addBinding(biome, 'fromAltitude', { label: 'from altitude', min: 0, max: MAX_ALTITUDE, step: 10 }).on('change', onVisuals);
      const ranges = Object.fromEntries(Object.keys(biome.atmosphere).map((k) => [k, ATMOSPHERE_RANGE]));
      bindValues(sub.addFolder({ title: 'atmosphere', expanded: false }), biome.atmosphere, ranges, noop);
    }
  }

  private buildGlide(): void {
    const f = this.pane.addFolder({ title: 'Glide · abilities.config', expanded: false });
    bindValues(f, this.config.abilities.glide, GLIDE_RANGES, noop);
  }

  private buildWind(): void {
    const f = this.pane.addFolder({ title: 'Wind · physics.config', expanded: false });
    f.addBinding(this.debug, 'showWind', { label: 'show wind' }).on('change', (ev) => this.hooks.onShowWindChanged(ev.value));
    bindValues(f, this.config.physics.wind, WIND_RANGES, () => this.hooks.onWindChanged());
  }

  private buildJuice(): void {
    const f = this.pane.addFolder({ title: 'Juice · render.config', expanded: false });
    f.addButton({ title: 'Test hitstop + shake' }).on('click', () => this.hooks.onTestJuice());
    bindValues(f, this.config.render.juice, JUICE_RANGES, noop);
  }

  private buildDash(): void {
    const a = this.config.abilities;
    const f = this.pane.addFolder({ title: 'Dash & energy · abilities.config', expanded: false });
    f.addButton({ title: 'Refill energy' }).on('click', () => this.hooks.onRefillEnergy());
    bindValues(f.addFolder({ title: 'dash', expanded: false }), a.dash, DASH_RANGES, noop);
    bindValues(f.addFolder({ title: 'energy', expanded: false }), a.energy, ENERGY_RANGES, noop);
    bindValues(f.addFolder({ title: 'feel (shake, squash)', expanded: false }), a.feel, DASH_FEEL_RANGES, noop);
  }

  /** Health, stamina, the miasma, difficulty, hazards, buffs and air streams (three config files). */
  private buildSurvival(): void {
    const { survival, hazards, buffs } = this.config;
    const f = this.pane.addFolder({ title: '生存 Survival · survival / hazards / buffs.config', expanded: false });
    f.addButton({ title: '補滿血量與力氣 Heal' }).on('click', () => this.hooks.onHeal());
    f.addButton({ title: '受一次傷 Test hit' }).on('click', () => this.hooks.onTestHurt());
    f.addButton({ title: '喝一瓶回血藥水 Drink potion' }).on('click', () => this.hooks.onDrinkPotion());
    for (const [id, buff] of Object.entries(buffs.kinds)) f.addButton({ title: `給予 ${buff.name}` }).on('click', () => this.hooks.onGiveBuff(id as BuffId));

    const ranges: Record<string, Record<string, Range>> = SURVIVAL_RANGES;
    const place = () => this.hooks.onSurvivalPlacement();
    const { difficulty, ...sections } = survival;
    for (const [name, section] of Object.entries(sections)) {
      bindValues(f.addFolder({ title: name, expanded: false }), section, ranges[name] ?? {}, PLACEMENT_SECTIONS.has(name) ? place : noop, [], true);
    }
    // Spacing shapes the tree itself and the hazard factor where they are, so the tree grows again.
    const grow = (key: string) => {
      if (key !== 'damage' && key !== 'drain' && key !== 'wind') this.hooks.onWorldChanged();
    };
    const d = f.addFolder({ title: 'difficulty 難度', expanded: false });
    d.addBinding(difficulty, 'blend', { min: 0, max: 3000, step: 10 }).on('change', () => this.hooks.onWorldChanged());
    for (const tier of difficulty.tiers) bindValues(d.addFolder({ title: `一般 · ${tier.name}`, expanded: false }), tier, SURVIVAL_RANGES.tier, grow);
    for (const [factor, rise] of Object.entries(difficulty.endless)) bindValues(d.addFolder({ title: `無盡 · ${factor}`, expanded: false }), rise, SURVIVAL_RANGES.endless, () => grow(factor));

    const h = f.addFolder({ title: 'hazards 怪物與危害', expanded: false });
    const { species, ...kinds } = hazards;
    for (const [name, section] of Object.entries(kinds)) bindValues(h.addFolder({ title: name, expanded: false }), section, SURVIVAL_RANGES.hazards, PLACEMENT_SECTIONS.has(name) ? place : noop, [], true);
    for (const [name, weights] of Object.entries(species)) bindValues(h.addFolder({ title: `weights · ${name}`, expanded: false }), weights, SURVIVAL_RANGES.species, place);

    const b = f.addFolder({ title: 'buffs', expanded: false });
    bindValues(b.addFolder({ title: 'placement', expanded: false }), buffs.placement, {}, place, [], true);
    for (const buff of Object.values(buffs.kinds)) {
      bindValues(b.addFolder({ title: buff.name, expanded: false }), buff, SURVIVAL_RANGES.buff, (key) => (key === 'weight' || key === 'fromAltitude' ? place() : key === 'color' ? this.hooks.onVisualsChanged() : undefined), [], true);
    }
  }

  /** Wind seeds, ability unlocks and the summit goal (abilities.config + world.config). */
  private buildClimb(): void {
    const a = this.config.abilities;
    const f = this.pane.addFolder({ title: 'Climb · seeds & summit', expanded: false });
    f.addButton({ title: 'Collect next seed' }).on('click', () => this.hooks.onCollectSeeds(false));
    f.addButton({ title: 'Collect all seeds' }).on('click', () => this.hooks.onCollectSeeds(true));
    f.addButton({ title: 'Restart climb' }).on('click', () => this.hooks.onRestartClimb());
    f.addButton({ title: 'Go: summit (finish)' }).on('click', () => this.hooks.onGoSummit());
    bindValues(f.addFolder({ title: 'seeds', expanded: false }), a.seeds, SEED_RANGES, () => this.hooks.onSeedsChanged());
    const unlocks = f.addFolder({ title: 'unlocks (seeds needed)', expanded: false });
    for (const [id, unlock] of Object.entries(a.unlocks)) {
      unlocks
        .addBinding(unlock, 'seeds', { label: `${unlock.name} (${id})`, min: 0, max: 40, step: 1 })
        .on('change', () => this.hooks.onUnlocksChanged());
    }
    unlocks
      .addBinding(a.unlocks.doubleDash, 'extraAirDashes', { label: '二段衝刺 extra dashes', min: 0, max: 3, step: 1 })
      .on('change', () => this.hooks.onUnlocksChanged());
    f.addBinding(this.config.world.summit, 'offset', { label: 'summit offset', min: -1500, max: 300, step: 10 }).on('change', () =>
      this.hooks.onSeedsChanged(),
    );
  }

  /** Endless mode (world.config endless): start either mode, tune the streaming. */
  private buildEndless(): void {
    const f = this.pane.addFolder({ title: 'Endless · world.config', expanded: false });
    f.addButton({ title: 'Start endless run' }).on('click', () => this.hooks.onSwitchMode('endless'));
    f.addButton({ title: 'Start classic climb' }).on('click', () => this.hooks.onSwitchMode('classic'));
    bindValues(f, this.config.world.endless, ENDLESS_RANGES, () => this.hooks.onEndlessChanged());
    const tide = f.addFolder({ title: 'mist tide 山嵐潮汐', expanded: false });
    tide.addBinding(this.config.world.endless.tide, 'enabled', { label: '下一局開啟 enabled' }).on('change', () => this.hooks.onTideToggled());
    bindValues(tide, this.config.world.endless.tide, TIDE_RANGES, noop);
  }

  /** Special anchors (world.config) and the flow combo they feed (abilities.config). */
  private buildFlow(): void {
    const f = this.pane.addFolder({ title: 'Flow · special anchors & combo', expanded: false });
    f.addButton({ title: 'Charge all copper blossoms' }).on('click', () => this.hooks.onChargeRods());
    // Only placement re-marks the anchors (and resets them); behaviour values are read live.
    bindValues(f.addFolder({ title: 'special anchors · world.config', expanded: false }), this.config.world.specialAnchors, SPECIAL_RANGES, (key) => {
      if (SPECIAL_PLACEMENT_KEYS.has(key)) this.hooks.onSpecialsChanged();
    });
    bindValues(f.addFolder({ title: 'combo · abilities.config', expanded: false }), this.config.abilities.combo, COMBO_RANGES, noop);
  }

  /** Preview any altitude and weather without climbing (top of the panel, open by default). */
  private buildEnvironment(): void {
    const f = this.pane.addFolder({ title: 'Environment · preview' });
    f.addBinding(this.debug, 'previewAltitude', { label: 'altitude', min: 0, max: MAX_ALTITUDE, step: 10 }).on('change', (ev) =>
      this.hooks.onPreviewAltitude(ev.value),
    );
    for (const biome of [...this.config.biomes.biomes].sort((a, b) => a.fromAltitude - b.fromAltitude)) {
      f.addButton({ title: `Go: ${biome.name}` }).on('click', () => {
        // Read at click time: fromAltitude and blendHeight can change in the Palette folder.
        const target = biome.fromAltitude + this.config.biomes.blendHeight;
        this.debug.previewAltitude = target;
        this.pane.refresh();
        this.hooks.onPreviewAltitude(target);
      });
    }
    f.addBinding(this.debug, 'weatherMode', {
      label: 'weather',
      options: { auto: 'auto', clear: 'clear', mist: 'mist', storm: 'storm', snow: 'snow' },
    }).on('change', (ev) => this.hooks.onWeatherModeChanged(ev.value));
    f.addBinding(this.config.biomes, 'blendHeight', { label: 'blend height', min: 0, max: 2000, step: 10 }).on('change', () => this.hooks.onVisualsChanged());
  }

  private buildWeatherAndAudio(): void {
    const w = this.config.weather;
    const f = this.pane.addFolder({ title: 'Weather · weather.config', expanded: false });
    for (const [name, section] of Object.entries(w)) {
      bindValues(f.addFolder({ title: name, expanded: false }), section, WEATHER_RANGES[name] ?? {}, noop, [], true);
    }
    const a = this.pane.addFolder({ title: 'Audio · audio.config', expanded: false });
    a.addButton({ title: 'Mute / unmute  [M]' }).on('click', () => this.hooks.onToggleMute());
    for (const [name, section] of Object.entries(this.config.audio)) {
      // bufferDuration and seed shape the noise buffer, which is built once when audio unlocks.
      bindValues(a.addFolder({ title: name, expanded: false }), section, {}, noop, ['muted', 'seed', 'bufferDuration'], true);
    }
  }

  private buildRenderStyle(): void {
    const f = this.pane.addFolder({ title: 'Render style · render.config', expanded: false });
    for (const [section, values] of Object.entries(this.config.render)) {
      if (OWN_FOLDER_SECTIONS.has(section)) continue;
      const onChange =
        section === 'display'
          ? () => this.hooks.onDisplayChanged()
          : section === 'parallax'
            ? () => this.hooks.onEnvironmentChanged()
            : () => this.hooks.onVisualsChanged();
      bindValues(f.addFolder({ title: section, expanded: false }), values, RENDER_RANGES[section] ?? {}, onChange, [], true);
    }
  }

  /** Optional pictures (assets.config.json): render mode, what is loaded, how it is drawn. */
  private buildPictures(): void {
    const a = this.config.assets;
    const onBackground = () => this.hooks.onEnvironmentChanged();
    const onTree = () => this.hooks.onVisualsChanged();
    const f = this.pane.addFolder({ title: '圖片 · assets.config', expanded: false });
    // Read every frame, so switching needs no hook.
    f.addBinding(a, 'renderMode', {
      label: 'Render mode',
      options: { 'Procedural 全部用畫的': 'procedural', 'Hybrid Assets 有圖用圖': 'hybrid', 'Debug Wireframe 線框': 'wireframe' },
    });
    // Without a label, so that the text has the panel's whole width.
    const ro = { readonly: true, interval: MONITOR_INTERVAL_MS, multiline: true, label: undefined } as const;
    f.addBinding(this.stats, 'figure', { readonly: true, interval: MONITOR_INTERVAL_MS, label: '角色 figure' });
    f.addBinding(this.stats, 'pictures', { ...ro, rows: 2 });
    f.addButton({ title: '重新載入並檢查 Reload & check' }).on('click', () => this.hooks.onReloadPictures());
    f.addBinding(this.stats, 'pictureList', { ...ro, rows: 14 });

    const { brightness: _brightness, haze: _haze, seamCover: _seamCover, ...layers } = a.background;
    const background = f.addFolder({ title: 'background 背景', expanded: false });
    bindValues(background, a.background, PICTURE_RANGES.background, noop);
    for (const [name, layer] of Object.entries(layers)) {
      bindValues(background.addFolder({ title: name, expanded: false }), layer, PICTURE_RANGES.layer, onBackground);
    }
    const tree = f.addFolder({ title: 'tree 樹', expanded: false });
    bindValues(tree, a.tree, PICTURE_RANGES.tree, onTree);
    bindValues(tree.addFolder({ title: 'trunkTile 樹皮多寬重複一次', expanded: false }), a.tree.trunkTile, PICTURE_RANGES.trunkTile, onTree);
    // Read every frame too, so nothing here needs a redraw.
    const character = f.addFolder({ title: 'character 葵', expanded: false });
    bindValues(character.addFolder({ title: 'look 大小與姿勢', expanded: false }), a.character.look, PICTURE_RANGES.look, noop);
    bindValues(character.addFolder({ title: 'cloth 披風', expanded: false }), a.character.cloth, PICTURE_RANGES.cloth, noop);
    for (const [name, clip] of Object.entries(a.character.clips)) {
      const folder = character.addFolder({ title: name, expanded: false });
      bindValues(folder, clip, PICTURE_RANGES.clip, noop);
      bindValues(folder.addFolder({ title: 'cape 披風範圍', expanded: false }), clip.cape, PICTURE_RANGES.cape, noop);
    }
    bindValues(f.addFolder({ title: 'foreground 踏面描邊', expanded: false }), a.foreground, PICTURE_RANGES.foreground, onTree);
    bindValues(f.addFolder({ title: 'wireframe 線框：踏面、外形、圖位', expanded: false }), a.wireframe, PICTURE_RANGES.wireframe, onTree);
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

/**
 * Bind every numeric field of `obj` as a bounded slider and every '#rrggbb' field as a
 * colour picker, skipping `skip`; warns when a new numeric field has no range yet.
 */
function bindValues(
  folder: FolderApi,
  obj: NumberRecord,
  ranges: Record<string, Range>,
  onChange: (key: string) => void,
  skip: readonly string[] = [],
  autoRange = false,
): void {
  for (const [key, value] of Object.entries(obj)) {
    if (skip.includes(key)) continue;
    if (typeof value === 'string' && value.startsWith('#')) {
      folder.addBinding(obj, key).on('change', () => onChange(key));
      continue;
    }
    if (typeof value !== 'number') continue;
    const range = ranges[key] ?? (autoRange ? defaultRange(value) : undefined);
    if (!range) console.warn(`[DevPanel] no slider range for "${key}"; add one in DevPanel.ts`);
    folder.addBinding(obj, key, rangeParams(range)).on('change', () => onChange(key));
  }
}

function rangeParams(range: Range | undefined): { min?: number; max?: number; step?: number } {
  return range ? { min: range[0], max: range[1], step: range[2] } : {};
}

function noop(): void {}

/** Slider range for a value with no explicit one: 0 to 4x the value (or -4x..4x if negative). */
function defaultRange(value: number): Range {
  const span = Math.max(Math.abs(value) * 4, 1);
  // Whole numbers above 1 are counts; 1 itself is usually a 0..1 factor, so keep it fine.
  const step = Number.isInteger(value) && Math.abs(value) > 1 ? 1 : span / 400;
  return value < 0 ? [-span, span, step] : [0, span, step];
}
