/**
 * Entry point: fixed-step GameLoop, procedural greatwood, wind, the player, game-feel
 * effects and the DevPanel.
 * Wiring only; each system lives in its own module.
 */
import { Application, Container } from 'pixi.js';
import assetFiles from 'virtual:asset-files';
import { AssetLoader } from './assets/AssetLoader';
import type { AssetFiles } from './assets/AssetManifest';
import { pictureList, pictureSummary } from './assets/AssetReport';
import { pixiPictures } from './assets/PixiPictures';
import { biomeAt, createConfig } from './config';
import { SoundSynthesizer } from './audio/SoundSynthesizer';
import { EventBus } from './core/EventBus';
import type { GameEvents } from './core/GameEvents';
import { lerp, type Vec2 } from './core/MathUtils';
import { GameLoop } from './core/GameLoop';
import { InputManager } from './core/InputManager';
import { DevPanel, type DebugState, type LoopStats } from './debug/DevPanel';
import { PlayerEntity } from './entities/player/PlayerEntity';
import { CollisionSystem } from './physics/CollisionSystem';
import { WindField, type WindLayout } from './physics/WindField';
import { AirflowSight } from './rendering/AirflowSight';
import { UpdraftRenderer } from './rendering/UpdraftRenderer';
import { AmbientParticles } from './rendering/AmbientParticles';
import { Camera } from './rendering/Camera';
import { CollectibleRenderer } from './rendering/CollectibleRenderer';
import { EnergyBar } from './rendering/EnergyBar';
import { BackdropPass } from './rendering/BackdropPass';
import { JuicyEffects } from './rendering/JuicyEffects';
import { ParallaxBackground } from './rendering/ParallaxBackground';
import { HUD_BANDS, ProgressHud, formatTime, hudBandAltitude } from './rendering/ProgressHud';
import { ResultsOverlay, type RunResult } from './ui/ResultsOverlay';
import { WeatherRenderer } from './rendering/WeatherRenderer';
import { PlayerRenderer } from './rendering/PlayerRenderer';
import { TreeStack } from './rendering/TreeStack';
import { CloudSeaRenderer } from './rendering/CloudSeaRenderer';
import { EndlessHud } from './rendering/EndlessHud';
import { HazeRenderer } from './rendering/HazeRenderer';
import { WindRenderer } from './rendering/WindRenderer';
import { BiomeManager } from './world/BiomeManager';
import { RunProgress } from './world/RunProgress';
import { strikePlayer } from './world/LightningStrike';
import { SeedField, placeSeeds, summitAltitude } from './world/SeedField';
import { generateTree, nextArchetype, trunkAt, type TreeData } from './world/TreeGenerator';
import { WeatherSystem } from './world/WeatherSystem';
import { FlowCombo } from './world/FlowCombo';
import { SpecialAnchors, placeSpecials, type SpecialState } from './world/SpecialAnchors';
import { SpecialAnchorRenderer } from './rendering/SpecialAnchorRenderer';
import { ComboHud } from './rendering/ComboHud';
import { EndlessStream, classicAltitude, speciesAt } from './world/EndlessWorld';
import { EndlessBiomes } from './world/EndlessBiomes';
import { EndlessRecords, RecordChase, recordOf, type EndlessBoard, type EndlessRecord } from './world/EndlessRecords';
import { gameplaySignature } from './world/FairPlay';
import { MistTide, fallSurface } from './world/MistTide';

/** Exponential smoothing for the FPS readout only. */
const FPS_SMOOTHING = 0.1;
/** Decorrelate wind and shake noise from the tree, which uses the same world seed. */
const WIND_SEED_SALT = 0x3f1d;
const SHAKE_SEED_SALT = 0x51a7;
const WEATHER_SEED_SALT = 0x7e47;
const PARTICLE_SEED_SALT = 0x9a27;
/** New trees from the results screen take a seed in the DevPanel's seed range. */
const WORLD_SEED_RANGE = 100000;
/** DevPanel 'Go: summit' places the climber this far above a raised finish line. */
const GO_SUMMIT_MARGIN = 10;
/** DevPanel preview in endless mode: stream updates allowed to load the chunks at the altitude. */
const PREVIEW_STREAM_STEPS = 64;
/** Endless mode: the camera may look this far below the cloud floor. */
const CLOUD_VIEW_MARGIN = 600;
/** Any of these pressed starts the climb clock. */
const ACTIONS = ['left', 'right', 'up', 'down', 'jump', 'grapple', 'dash'] as const;

async function bootstrap(): Promise<void> {
  const config = createConfig();
  const startPalette = biomeAt(config.biomes, 0).palette;

  const app = new Application();
  await app.init({
    preference: 'webgpu',
    resizeTo: window,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, config.render.display.resolutionCap),
    background: startPalette.background,
  });
  document.body.appendChild(app.canvas);

  // Optional pictures (public/assets/). The game never waits for them: a slot without one is drawn.
  const assets = new AssetLoader(config.assets, assetFiles, pixiPictures);
  void assets.load();
  // Dev server: a picture was added, replaced or deleted (plugins/assetFiles.ts).
  import.meta.hot?.on('asset-files', (files: AssetFiles) => void assets.setFiles(files));

  const world = new Container({ label: 'world' });
  app.stage.addChild(world);
  const treeStack = new TreeStack(config.render, { source: assets, bandsAt: (altitude) => sampleBiome(altitude).bands });
  const playerRenderer = new PlayerRenderer(config.render, config.physics, assets);
  const windRenderer = new WindRenderer(config.render.wind);
  // Back to front: sky and parallax (screen), the world, then weather veil and HUD (screen).
  const biomes = new BiomeManager(config.biomes);
  // Classic: one tree to the summit. Endless (?mode=endless, or E on the results screen): the tree
  // streams in chunks for ever, biomes and weather cycling, until a fall into the clouds.
  const query = new URLSearchParams(window.location.search);
  let mode: 'classic' | 'endless' = query.get('mode') === 'endless' ? 'endless' : 'classic';
  // Endless records and the mist tide choice live in the browser. The tide for the next run:
  // ?tide=1 or 0, else the player's last choice, else the config.
  const records = new EndlessRecords(() => window.localStorage);
  const tideConfig = config.world.endless.tide;
  tideConfig.enabled = query.has('tide') ? query.get('tide') === '1' : (records.tide ?? tideConfig.enabled);
  const tide = new MistTide(tideConfig);
  const endlessBiomes = new EndlessBiomes(biomes, config.world.endless);
  const sampleBiome = (altitude: number) => (mode === 'endless' ? endlessBiomes.sample(altitude) : biomes.sample(altitude));
  const paletteAt = (altitude: number) => sampleBiome(altitude).palette;
  /** The classic altitude weather and wind sound follow (endless cycles them). */
  const weatherAltitude = (altitude: number) => (mode === 'endless' ? classicAltitude(altitude, config.world.endless) : altitude);
  const parallax = new ParallaxBackground(config.render, config.world.seed, assets);
  const weatherView = new WeatherRenderer(config.render.weatherView, config.weather);
  // Thin mist over the whole background, under the tree.
  const haze = new HazeRenderer(config.render.haze);
  const backdrop = new BackdropPass(config.render.display, parallax.view, haze.view);
  app.stage.addChildAt(backdrop.view, 0);
  app.stage.addChild(weatherView.screenView);
  // The gaps' rising wisps sit over the tree (a column may rise up the trunk face) and under the player.
  const updraftView = new UpdraftRenderer(config.render.updraftView);
  // The mist tide behind the clouds: it shows as soon as it rises over them, without a jump.
  const cloudSea = new CloudSeaRenderer(config.render.cloudSea);
  const mistTide = new CloudSeaRenderer(config.render.mistTide);
  world.addChild(parallax.cloudView, treeStack.view, updraftView.view, weatherView.worldView, windRenderer.view, parallax.particleView, mistTide.view, cloudSea.view, playerRenderer.view);

  const newStream = () => new EndlessStream(config.world, config.abilities.seeds, config.world.specialAnchors, config.weather.storm);
  let stream: EndlessStream | null = mode === 'endless' ? newStream() : null;
  let tree: TreeData = stream ? stream.world : generateTree(config.world);
  /** The chunks to draw: endless chunks, or the classic tree as chunk 0. */
  const stackedChunks = () => (stream ? stream.chunks : [{ index: 0, tree }]);
  /** Camera range: the whole classic tree, or the kept chunks and a glimpse of the clouds below. */
  const worldBounds = () => ({ min: stream && !stream.hasSwamp ? Math.max(stream.floor - CLOUD_VIEW_MARGIN, 0) : 0, max: tree.height });
  const windLayout = (): WindLayout => ({
    groundY: tree.groundY,
    topAltitude: tree.height,
    minAltitude: stream ? stream.floor : 0, // endless: nothing kept under the cloud floor
    trunkX: (altitude) => trunkAt(tree, altitude).x,
    updrafts: tree.terrain.updrafts, // the open gaps' steady columns
  });
  const windSeed = () => config.world.seed ^ WIND_SEED_SALT;
  const wind = new WindField(config.physics.wind, windSeed(), windLayout());
  const collision = new CollisionSystem(tree, config.world.ground);
  const camera = new Camera(config.world.camera, worldBounds(), config.world.camera.startAltitude);
  const input = new InputManager(config.physics.input);
  input.attach(window, app.canvas);

  // Gameplay publishes moments on the bus; game-feel effects listen.
  const events = new EventBus<GameEvents>();
  const juice = new JuicyEffects(config.render.juice, config.abilities.feel, config.world.seed ^ SHAKE_SEED_SALT);
  juice.connect(events);
  // Nested config objects are shared, so DevPanel edits reach the player live.
  const { glide, dash, energy } = config.abilities;
  const player = new PlayerEntity({ ...config.physics, glide, dash, energy }, collision, tree.anchors, {
    wind,
    events,
  });
  const weather = new WeatherSystem(config.weather, config.world.seed ^ WEATHER_SEED_SALT);
  // Special anchors (spring buds, dead twigs, copper blossoms) and the flow combo they feed.
  const specials = new SpecialAnchors(config.world.specialAnchors, events);
  const combo = new FlowCombo(config.abilities.combo);
  combo.connect(events);
  /** Where the current bolt ends: the branch that took it, the player it hit, or null. */
  let boltTarget: Vec2 | null = null;
  /** A strike from this step's weather, applied after the player moved (see the step). */
  let pendingStrike: number | null = null;
  /** The copper blossom that drew the strike now being warned, if any. */
  let drawnRod: SpecialState | null = null;
  weather.onWarning = (x) => {
    drawnRod = null;
    if (run.finished) return; // the storm is only scenery behind the results
    const rod = specials.attractStrike(x, player.body.pos.y);
    if (rod && weather.redirectStrike(rod.spot.x)) drawnRod = rod;
  };
  weather.onStrike = (x) => {
    juice.addTrauma(config.weather.storm.strikeTrauma);
    boltTarget = null;
    pendingStrike = x;
  };
  /** Lightning meets the player: hit (thrown, stunned, drained) or sheltered by a branch. */
  const applyStrike = (x: number) => {
    const storm = config.weather.storm;
    // A strike a copper blossom drew ends on it, charging it full; the player is spared.
    const rod = drawnRod;
    drawnRod = null;
    if (rod && rod.spot.x === x) {
      boltTarget = { x: rod.spot.x, y: rod.spot.y };
      specials.strikeRod(rod.spot.anchorId);
      return;
    }
    const { outcome, energyLost } = strikePlayer(x, player, config.physics.player.height, collision, storm);
    const { pos } = player.body;
    if (outcome.kind === 'hit') {
      boltTarget = { x: pos.x, y: pos.y };
      specials.forgetHook(); // knocked off the vine: no fling or escape from it
      juice.hitstop(storm.hitHitstop);
      juice.addTrauma(storm.hitTrauma);
      events.emit('lightning:hit', { x, y: pos.y, dir: outcome.dir, energyLost });
    } else if (outcome.kind === 'sheltered') {
      boltTarget = { x: pos.x, y: outcome.coverY };
      events.emit('lightning:shelter', { x, y: outcome.coverY, coverId: outcome.coverId });
    }
  };
  const particles = new AmbientParticles(config.render.particles, config.world.seed ^ PARTICLE_SEED_SALT);
  // Procedural sound; browsers only start audio after a user gesture.
  const sound = new SoundSynthesizer(config.audio);
  sound.connect(events);
  // The mute button and the M key unlock audio themselves, after muting, so muting as the very
  // first gesture never lets a blip of sound out.
  const unlockAudio = (e: Event) => {
    if (e.target === muteButton || (e instanceof KeyboardEvent && e.code === 'KeyM')) return;
    sound.unlock();
  };
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  // HUD in screen space, on the stage rather than the world, so shake never moves it.
  const energyBar = new EnergyBar(config.abilities.energyBar, energy);
  energyBar.connect(events);
  app.stage.addChild(energyBar.view);

  // The climb: wind seeds to collect, abilities they unlock, the summit goal and results.
  const collectibles = new CollectibleRenderer(config.render.seedView, config.render.summitBeacon);
  const airflow = new AirflowSight(config.render.airflow);
  world.addChildAt(collectibles.view, world.getChildIndex(playerRenderer.view));
  world.addChildAt(airflow.view, world.getChildIndex(playerRenderer.view));
  // Special anchors over the tree (their plain dots are left out), under the player.
  const specialView = new SpecialAnchorRenderer(config.render.specialAnchorView);
  specialView.connect(events);
  world.addChildAt(specialView.view, world.getChildIndex(collectibles.view));
  const hud = new ProgressHud(config.render.progressHud);
  const endlessHud = new EndlessHud(config.render.endlessHud, config.render.progressHud, (altitude) => paletteAt(altitude).particle);
  app.stage.addChild(hud.view, endlessHud.view);
  const comboHud = new ComboHud(config.render.comboHud);
  comboHud.connect(events);
  app.stage.addChild(comboHud.view);
  let summit = 0;
  /** Where the summit beacon stands; null in endless mode (no summit). */
  let summitPoint: { x: number; y: number } | null = { x: 0, y: 0 };
  let seedField = new SeedField([], config.abilities.seeds);
  let bandColors: number[] = [];
  const run = new RunProgress(config.abilities.unlocks, 0);
  /** This session's best time per tree (archetype and seed; saving is a later milestone). */
  const bestTimes = new Map<string, number>();
  const treeKey = () => `${tree.archetype}:${tree.seed}`;
  /** Endless: this run's record board, and what stood on it when the run started. */
  const board = (): EndlessBoard => (tide.active ? 'tide' : 'calm');
  let previousRecord: EndlessRecord | null = null;
  const chase = new RecordChase();
  /** Records stay for good, so an endless run on gameplay numbers tuned in the DevPanel sets none. */
  const shippedRules = gameplaySignature(createConfig());
  const checkRules = () => {
    if (stream && !run.assisted && gameplaySignature(config) !== shippedRules) run.markAssisted();
  };
  /** Keep what this endless run reached so far (at its end, or when the tab is hidden or closed). */
  const saveRun = () => {
    if (stream && run.started && !run.assisted) records.save(board(), recordOf(run.bestAltitude, combo));
  };
  /** Endless: the clouds or the tide under the climber, whichever is higher. */
  const pitBelow = () => (stream ? fallSurface(stream.hasSwamp ? null : stream.floor, config.world.endless.floorDepth, tide) : null);
  const placeClimb = () => {
    if (stream) {
      // Endless: no summit; the stream places each chunk's seeds and special anchors.
      summit = Infinity;
      summitPoint = null;
      seedField = new SeedField(stream.seeds, config.abilities.seeds);
    } else {
      summit = summitAltitude(tree, config.world.summit);
      let top = tree.branches[0];
      for (const b of tree.branches) if (!top || b.altitude > top.altitude) top = b;
      if (top) {
        const mid = Math.floor(top.points.length / 2);
        const onBranch = top.points[mid]!.y - top.widths[mid]! / 2 - config.render.summitBeacon.ringRadius;
        // On the top branch, or up at the finish line when summit.offset raises it above.
        summitPoint = { x: top.points[mid]!.x, y: Math.min(onBranch, tree.groundY - summit) };
      }
      seedField = new SeedField(placeSeeds(tree, config.abilities.seeds, summit, config.world.seed, config.world.ground.halfWidth), config.abilities.seeds);
    }
    placeSpecialAnchors();
    refreshBands();
  };
  /** Mark this tree's special anchors; their plain dots give way to SpecialAnchorRenderer. */
  function placeSpecialAnchors(): void {
    const spots = stream ? stream.specials : placeSpecials(tree, config.world.specialAnchors, config.weather.storm, config.world.seed);
    specials.setup(spots, tree.anchors);
    // Re-marked mid-swing (DevPanel): the vine in hand is no new hook; a strike drawn by a rod
    // that may be gone now falls where it was warned instead.
    specials.adoptHook(player.anchor?.id ?? null);
    drawnRod = null;
    treeStack.setHiddenAnchors(new Set(specials.spots.map((s) => s.spot.anchorId)));
    player.setAnchors(specials.hookable);
  }
  /**
   * Endless chunks streamed in or out: hand the new world to collision, wind, drawing, seeds and
   * special anchors in place. Nothing respawns and no live state resets.
   */
  const applyStream = () => {
    if (!stream) return;
    tree = stream.world;
    collision.rebuild(tree, config.world.ground, stream.hasSwamp); // the recycled swamp is no floor
    wind.rebuild(windSeed(), windLayout()); // same seed: the gusts carry on unchanged
    treeStack.sync(stream.chunks, paletteAt, config.world.ground);
    seedField.setSpots(stream.seeds);
    specials.sync(stream.specials, tree.anchors);
    treeStack.setHiddenAnchors(new Set(specials.spots.map((s) => s.spot.anchorId)));
    player.setAnchors(specials.hookable);
    // A vine on an anchor that is gone lets go (in practice the player's own chunk is never recycled).
    if (player.anchor && !specials.hookable.includes(player.anchor)) player.dropVine();
    // A strike warned at a copper blossom that was just recycled falls where it was warned.
    if (drawnRod && !specials.stateOf(drawnRod.spot.anchorId)) drawnRod = null;
    camera.setBounds(worldBounds());
    run.total = stream.seedsPlaced;
    stats.branches = tree.branches.length;
    stats.anchors = tree.anchors.length;
  };
  /** The HUD bars' biome colours: the classic climb's here, endless ones sampled as they scroll in. */
  const refreshBands = () => {
    if (stream) endlessHud.refresh();
    else bandColors = Array.from({ length: HUD_BANDS }, (_, i) => paletteAt(hudBandAltitude(i, summit)).particle);
  };
  const applyAbilities = () => {
    player.extraAirDashes = run.has('doubleDash') ? config.abilities.unlocks.doubleDash.extraAirDashes : 0;
  };
  const resetClimb = () => {
    seedField.reset(); // every seed back on the tree
    run.reset(seedField.spots.length);
    applyAbilities();
    collectibles.reset();
    airflow.reset();
    hud.reset();
    combo.reset(); // a fresh flow total and records
    comboHud.reset();
    specials.reset(); // twigs whole, springs coiled, rods empty
    specialView.reset();
    player.setAnchors(specials.hookable);
    tide.reset(stream !== null && tideConfig.enabled);
    previousRecord = stream ? records.best(board()) : null;
    chase.start(previousRecord);
    checkRules(); // still tuned from before
    results.hide();
  };
  /** Count collected seeds and announce what they unlock. */
  const gainSeeds = (spots: { id: number; x: number; y: number }[]) => {
    for (const spot of spots) {
      const unlocked = run.addSeeds(1);
      // Endless has no seed total: 0, so no all-seeds chime.
      events.emit('seed:collect', { id: spot.id, x: spot.x, y: spot.y, count: run.seeds, total: stream ? 0 : seedField.spots.length });
      for (const id of unlocked) events.emit('ability:unlock', { ability: id, name: config.abilities.unlocks[id].name });
    }
    if (spots.length > 0) applyAbilities();
  };
  const results = new ResultsOverlay(
    config.render.results,
    () => newClimb(false),
    () => newClimb(true),
    () => switchMode(),
    () => toggleTide(),
  );
  events.on('seed:collect', (e) => {
    collectibles.burst(e.x, e.y);
    juice.addTrauma(config.abilities.feel.seedTrauma);
  });
  // Special anchors and the flow combo: shake (and a short freeze for a discharge).
  const feel = config.abilities.feel;
  events.on('spring:launch', () => juice.addTrauma(feel.springTrauma));
  events.on('deadwood:snap', (e) => {
    if (e.holding) juice.addTrauma(feel.snapTrauma);
  });
  events.on('rod:strike', () => juice.addTrauma(feel.rodStrikeTrauma));
  events.on('rod:discharge', () => {
    juice.hitstop(feel.dischargeHitstop);
    juice.addTrauma(feel.dischargeTrauma);
  });
  events.on('combo:bank', () => juice.addTrauma(feel.comboBankTrauma));
  events.on('combo:drop', () => juice.addTrauma(feel.comboDropTrauma));
  events.on('ability:unlock', (e) => {
    hud.announce(`解鎖能力：${e.name}`);
    juice.addTrauma(config.abilities.feel.unlockTrauma);
  });
  events.on('run:finish', (e) => {
    juice.addTrauma(config.abilities.feel.summitTrauma);
    const best = bestTimes.get(treeKey()) ?? null;
    const abilities = run.unlocked().map((id) => config.abilities.unlocks[id].name);
    results.show({
      mode: 'classic',
      time: e.time,
      seeds: e.seeds,
      total: e.total,
      abilities,
      best,
      assisted: run.assisted,
      flow: { total: combo.total, bestLinks: combo.bestLinks, longestScore: combo.longestScore },
    });
    if (!run.assisted && (best === null || e.time < best)) bestTimes.set(treeKey(), e.time);
  });
  events.on('run:fall', (e) => {
    juice.addTrauma(config.abilities.feel.summitTrauma);
    const result: RunResult = {
      mode: 'endless',
      cause: e.cause,
      altitude: e.altitude,
      time: e.time,
      seeds: e.seeds,
      total: 0,
      abilities: run.unlocked().map((id) => config.abilities.unlocks[id].name),
      best: null,
      assisted: run.assisted,
      flow: { total: combo.total, bestLinks: combo.bestLinks, longestScore: combo.longestScore },
      record: { tide: tide.active, previous: previousRecord },
    };
    results.show(result, tideConfig.enabled);
    saveRun();
  });

  const altitudeOf = (y: number) => tree.groundY - y;
  /** Before any respawn or teleport: a chain in flight is not banked, the vine and her lean are forgotten. */
  const forgetFlight = () => {
    combo.discard();
    specials.forgetHook();
    playerRenderer.reset();
    drawnRod = null;
  };
  const spawnPlayer = () => {
    const p = config.physics.player;
    forgetFlight();
    player.spawn(p.spawnX, tree.groundY - p.spawnAltitude);
    juice.reset();
    weather.reset();
    camera.setPosition(player.body.pos.x, altitudeOf(player.body.pos.y) + config.world.camera.lookAhead);
  };
  placeClimb();
  resetClimb();
  spawnPlayer();

  const debug: DebugState = {
    interpolation: true,
    showAnchors: true,
    autoPan: false,
    cameraFollow: true,
    showWind: false,
    jumpAltitude: camera.altitude,
    previewAltitude: 0,
    weatherMode: 'auto',
  };
  const stats: LoopStats = {
    fps: 0,
    renderer: app.renderer.name,
    stepsPerFrame: 0,
    alpha: 0,
    droppedMs: 0,
    totalSteps: 0,
    cameraAltitude: camera.altitude,
    branches: 0,
    anchors: 0,
    playerState: player.state,
    playerSpeed: 0,
    playerAltitude: 0,
    ropeLength: 0,
    windX: 0,
    windY: 0,
    biome: '',
    weather: '',
    climb: '',
    airflow: '',
    flow: '',
    specials: '',
    endless: '',
    figure: '',
    pictures: '',
    pictureList: '',
    energy: 0,
    dashCooldown: 0,
  };

  const redrawTree = () => treeStack.redraw(stackedChunks(), paletteAt, config.world.ground);
  const redraw = () => {
    redrawTree();
    playerRenderer.rebuild();
    collision.rebuild(tree, config.world.ground, !stream || stream.hasSwamp);
    stats.branches = tree.branches.length;
    stats.anchors = tree.anchors.length;
  };
  const regenerate = () => {
    stream = mode === 'endless' ? newStream() : null;
    tree = stream ? stream.world : generateTree(config.world);
    camera.setBounds(worldBounds());
    redraw();
    wind.rebuild(windSeed(), windLayout());
    parallax.rebuild(config.world.seed);
    forgetFlight();
    player.setWorld(collision, tree.anchors); // placeClimb below hands it the hookable anchors
    juice.reset();
    weather.reset();
    placeClimb();
    resetClimb();
  };
  /** Climb again (the same tree) or on a new one, from the start: the next archetype, a new seed. */
  function newClimb(newTree: boolean): void {
    if (newTree) {
      // The run's first archetype (in endless mode the tree's lowest chunk may be another one).
      config.world.archetype = nextArchetype(config.world, config.world.archetype);
      config.world.seed = Math.floor(Math.random() * WORLD_SEED_RANGE);
      regenerate();
      devPanel.refresh(); // shows the new tree; its change events would only regenerate again
      worldDirty = false;
    } else if (stream) {
      regenerate(); // endless: start the stream over from the swamp
    }
    resetClimb(); // first, so the spawn refills dashes without last climb's unlocks
    spawnPlayer();
  }
  /** Classic climb <-> endless mode, from the start (results screen E, or the DevPanel). */
  function switchMode(to: 'classic' | 'endless' = mode === 'endless' ? 'classic' : 'endless'): void {
    mode = to;
    regenerate();
    resetClimb();
    spawnPlayer();
  }
  /** The mist tide on or off for the next endless run (T on its results), remembered. */
  function toggleTide(): void {
    tideConfig.enabled = !tideConfig.enabled;
    keepTideChoice();
    devPanel.refresh();
  }
  /** The switch was flipped here or in the DevPanel: remember it and show it on the results. */
  function keepTideChoice(): void {
    records.setTide(tideConfig.enabled);
    results.setTide(tideConfig.enabled);
  }
  const applyResolution = () => {
    const resolution = Math.min(window.devicePixelRatio || 1, config.render.display.resolutionCap);
    app.renderer.resize(app.screen.width, app.screen.height, resolution);
  };
  redraw();

  // Cursor in world space, from the camera state the physics step sees.
  const aim: Vec2 = { x: 0, y: 0 };
  const updateAim = () => {
    const zoom = config.world.camera.zoom;
    aim.x = camera.x + (input.pointer.x - app.screen.width / 2) / zoom;
    aim.y = tree.groundY - camera.altitude + (input.pointer.y - app.screen.height / 2) / zoom;
  };

  const shake: Vec2 = { x: 0, y: 0 };
  const renderCamera = { x: 0, altitude: 0 };
  const renderPlayer: Vec2 = { x: 0, y: 0 };
  let lastSimTime = 0;
  const loop = new GameLoop(config.physics.loop, {
    update: (dt) => {
      // Hitstop: a frozen step simulates nothing (input stays queued) and holds every pose.
      if (juice.consumeFrozenStep(dt)) {
        player.hold();
        camera.hold();
        return;
      }
      input.beginStep(dt);
      updateAim();
      weather.update(dt, weatherAltitude(altitudeOf(player.feetY)), player.body.pos.x);
      // At the summit the climber stands still under the results screen.
      if (run.finished) {
        pendingStrike = null; // the storm is only scenery behind the results
        player.hold();
        camera.hold();
        return;
      }
      if (!run.started && ACTIONS.some((action) => input.wasPressed(action) || input.isDown(action))) run.begin();
      if (input.wasPressed('grapple') && !player.stunned) sound.playGrappleFire(); // stunned: no hook
      player.grip = weather.grip; // a wet trunk in the storm is slippery
      player.update(dt, input, aim);
      // Endless: chunks stream in above and out below as the climber moves.
      if (stream && stream.update(altitudeOf(player.feetY))) applyStream();
      const { body } = player;
      const size = config.physics.player;
      gainSeeds(seedField.collect(SeedField.sweep(body.prevPos, body.pos, size.width, size.height)));
      if (run.update(dt, altitudeOf(player.feetY), summit)) {
        combo.bank(); // the summit ends the last chain, before the results read the total
        events.emit('run:finish', { time: run.time, seeds: run.seeds, total: seedField.spots.length });
      }
      if (!run.assisted && chase.passed(run.bestAltitude)) hud.announce('超越最高海拔紀錄！');
      // Endless: sinking into the clouds under the lowest kept chunk, or the tide, ends the run.
      tide.update(dt, run.started, run.bestAltitude);
      const pit = pitBelow();
      if (pit && altitudeOf(player.feetY) < pit.killAltitude && run.end()) {
        combo.discard(); // the chain in flight is lost with the fall
        events.emit('run:fall', { time: run.time, seeds: run.seeds, altitude: run.bestAltitude, cause: pit.cause });
      }
      // After the move, so a hit's hitstop freezes the player right where the bolt ends;
      // a strike on the step that reached the summit is only scenery.
      if (pendingStrike !== null) {
        if (!run.finished) applyStrike(pendingStrike);
        pendingStrike = null;
      }
      // After lightning, so a knock-off is seen as a stun and not as a let-go; nothing after the
      // summit, whose step already banked the last chain for the results.
      if (!run.finished) {
        specials.update(dt, player, weather.storm);
        combo.step(dt, wind.thermalLift(body.pos.x, body.pos.y, player.time), player.state === 'gliding');
      }
      juice.stepSquash(dt);
      // prevPos, so a ghost is never drawn ahead of the interpolated player; dense while dashing.
      const speed = Math.hypot(body.vel.x, body.vel.y);
      juice.recordTrail(body.prevPos.x, body.prevPos.y, speed, body.facing, dt, player.state === 'dashing');
      if (debug.cameraFollow) camera.setTarget(body.pos.x, altitudeOf(body.pos.y));
      else camera.clearTarget();
      camera.update(dt);
    },
    render: (alpha) => {
      const zoom = config.world.camera.zoom;
      const a = debug.interpolation ? alpha : 1;
      const camX = camera.renderX(a);
      const camAltitude = camera.renderAltitude(a);
      renderCamera.x = camX;
      renderCamera.altitude = camAltitude;
      player.renderPosition(a, renderPlayer);
      // Shake moves only the drawn world, never the simulation camera or the aim.
      juice.shakeOffset(shake);
      world.scale.set(zoom);
      world.position.set(
        app.screen.width / 2 - camX * zoom + shake.x,
        app.screen.height / 2 - (tree.groundY - camAltitude) * zoom + shake.y,
      );
      playerRenderer.render(player, a, performance.now() / 1000, juice.ghosts, juice.squash);
      const halfW = app.screen.width / 2 / zoom;
      const halfH = app.screen.height / 2 / zoom;
      const centreY = tree.groundY - camAltitude;
      windRenderer.render(wind, tree.groundY, player.time, {
        left: camX - halfW,
        right: camX + halfW,
        top: centreY - halfH,
        bottom: centreY + halfH,
      });
    },
  });
  // The ticker has been running since app.init(); its first frame spans init and the first draw.
  loop.reset();

  // Panel edits only mark work; it is done once per frame, before the loop ticks.
  let worldDirty = false;
  let visualsDirty = false;
  /** Changes with the pictures in use. The background takes them every frame, the tree when it is drawn. */
  const picturesInUse = () => `${assets.mode} ${assets.version}`;
  let drawnPictures = picturesInUse();
  const devPanel = new DevPanel(config, debug, stats, {
    onWorldChanged: () => (worldDirty = true),
    onVisualsChanged: () => (visualsDirty = true),
    onDisplayChanged: applyResolution,
    onJumpAltitude: (altitude) => camera.setAltitude(altitude),
    onAutoPanChanged: (enabled) => (camera.autoPan = enabled),
    onShowAnchorsChanged: (visible) => {
      treeStack.showAnchors = visible;
      specialView.view.visible = visible;
    },
    // Endless: the spawn is down in the swamp's chunk, so respawning starts the run over.
    onRespawn: () => (stream ? newClimb(false) : spawnPlayer()),
    onPlayerLookChanged: () => (visualsDirty = true),
    onWindChanged: () => wind.rebuild(windSeed(), windLayout()),
    onShowWindChanged: (visible) => (windRenderer.visible = visible),
    onTestJuice: () => juice.onGrappleHit(),
    onRefillEnergy: () => {
      run.markAssisted();
      player.energy.reset();
    },
    onPreviewAltitude: (altitude) => {
      previewAt(altitude);
      run.markAssisted(); // after: the preview may start the run over, which clears the mark
    },
    onWeatherModeChanged: (mode) => (weather.mode = mode),
    onEnvironmentChanged: () => parallax.rebuild(),
    onToggleMute: () => toggleMute(),
    onSeedsChanged: () => {
      stream?.replant(); // endless: the loaded chunks' seeds from the new settings
      placeClimb();
      resetClimb();
      run.markAssisted();
    },
    onUnlocksChanged: () => applyAbilities(),
    onCollectSeeds: (all) => {
      const next = all ? seedField.remaining : seedField.remaining.slice(0, 1);
      run.markAssisted();
      gainSeeds(next.filter((spot) => seedField.take(spot.id)));
    },
    onRestartClimb: () => newClimb(false),
    onSpecialsChanged: () => {
      stream?.replant();
      placeSpecialAnchors();
    },
    onChargeRods: () => {
      run.markAssisted();
      specials.chargeRods();
    },
    onSwitchMode: (to) => switchMode(to),
    onEndlessChanged: () => {
      if (stream) worldDirty = true; // a fresh endless world from the swamp
    },
    onTideToggled: () => keepTideChoice(),
    onReloadPictures: () => void assets.reload(),
    onGoSummit: () => {
      if (stream) return; // endless has no summit
      run.markAssisted();
      previewAt(summit);
      // A raised summit (summit.offset > 0) is above every branch: stand at the line itself.
      // Just above the line: the next step's gravity must not drop it back under before the check.
      if (altitudeOf(player.feetY) < summit) player.spawn(player.body.pos.x, tree.groundY - summit - GO_SUMMIT_MARGIN);
    },
  });

  app.ticker.add((ticker) => {
    const picturesChanged = picturesInUse() !== drawnPictures;
    drawnPictures = picturesInUse();
    if (worldDirty) {
      regenerate();
      if (stream) spawnPlayer(); // a new endless world starts from the swamp
      run.markAssisted(); // a tree edited mid-climb is not a fair time
    }
    else if (visualsDirty) redraw();
    else if (picturesChanged) redrawTree();
    if (visualsDirty) {
      applyMuteStyle();
      hud.applyStyle();
      comboHud.applyStyle();
      refreshBands();
    }
    worldDirty = visualsDirty = false;
    if (devPanel.visible) {
      checkRules(); // the only place the rules can be changed
      stats.figure = playerRenderer.figureInfo;
      stats.pictures = pictureSummary(assets);
      stats.pictureList = pictureList(assets);
    }

    // elapsedMS is raw (not capped by the ticker's minFPS); GameLoop does its own clamping.
    const frameMs = ticker.elapsedMS;
    const report = loop.tick(frameMs / 1000);
    // Shake and the HUD run in real time (also during hitstop), clamped like the loop's frames.
    const frameSeconds = Math.min(frameMs / 1000, config.physics.loop.maxFrameTime);
    juice.updateFrame(frameSeconds);
    energyBar.render(player.energy, dash.cooldown, frameSeconds);

    // Biome, parallax, particles and weather follow the drawn camera.
    const sample = sampleBiome(renderCamera.altitude);
    const zoom = config.world.camera.zoom;
    treeStack.setZoom(zoom); // anchors keep a minimum screen size when zoomed out (redrawn only on change)
    const halfW = app.screen.width / 2 / zoom;
    const halfH = app.screen.height / 2 / zoom;
    const centreY = tree.groundY - renderCamera.altitude;
    const viewRect = { left: renderCamera.x - halfW, right: renderCamera.x + halfW, top: centreY - halfH, bottom: centreY + halfH };
    app.renderer.background.color = sample.palette.background;
    // Simulation time, so hitstop and a paused loop freeze the background too.
    const simNow = player.time;
    const simDt = Math.max(0, simNow - lastSimTime);
    lastSimTime = simNow;
    const species = stream ? speciesAt(renderCamera.altitude, config.world) : [{ id: tree.archetype, weight: 1 }];
    parallax.render(app.screen.width, app.screen.height, renderCamera.x, renderCamera.altitude, sample, simNow, species);
    haze.render(app.screen.width, app.screen.height, renderCamera.x, renderCamera.altitude, sample, simNow, weather.mist);
    particles.update(simDt, viewRect, sample.atmosphere, weather.gustTilt(wind, renderCamera.x, centreY, player.time));
    parallax.renderParticles(particles, sample);
    weatherView.render(weather, sample, tree, wind, viewRect, app.screen.width, app.screen.height, player.time, boltTarget);
    // Fog, rain and drifting particles would only hide the wireframe's lines.
    weatherView.screenView.visible = haze.view.visible = parallax.cloudView.visible = parallax.particleView.visible = assets.mode !== 'wireframe';
    updraftView.render(tree.terrain.updrafts, tree.groundY, viewRect, simNow);
    collectibles.step(simDt);
    collectibles.render(seedField.spots, (id) => seedField.isCollected(id), summitPoint, simNow);
    specialView.render(specials.spots, config.world.specialAnchors, viewRect, zoom, simNow, simDt);
    cloudSea.render(stream && !stream.hasSwamp ? tree.groundY - stream.floor : null, viewRect, simNow, stream ? paletteAt(stream.floor) : null);
    mistTide.render(tide.active ? tree.groundY - tide.altitude : null, viewRect, simNow);
    airflow.update(simDt, run.has('airflowSight') && player.state === 'gliding');
    airflow.render(wind, renderPlayer.x, renderPlayer.y, simNow);
    hud.render(
      {
        altitude: altitudeOf(player.feetY),
        bestAltitude: run.bestAltitude,
        summit,
        time: run.time,
        seeds: seedField.spots,
        isCollected: (id) => seedField.isCollected(id),
        collected: seedField.collected,
        bandColors,
        endless: stream !== null,
      },
      app.screen.width,
      app.screen.height,
      frameSeconds,
    );
    endlessHud.view.visible = stream !== null;
    if (stream) {
      endlessHud.render(
        {
          altitude: altitudeOf(player.feetY),
          bestAltitude: run.bestAltitude,
          record: previousRecord?.altitude ?? null,
          below: pitBelow(),
          seeds: seedField.spots,
          isCollected: (id) => seedField.isCollected(id),
          assisted: run.assisted,
        },
        app.screen.height,
      );
    }
    comboHud.render(
      {
        links: combo.links,
        multiplier: combo.multiplier,
        points: combo.points,
        timeLeft: combo.timeLeft,
        total: combo.total,
        minLinks: config.abilities.combo.minLinks,
      },
      app.screen.width,
      frameSeconds,
    );
    stats.climb = `${seedField.collected}${stream ? '' : `/${seedField.spots.length}`} ${formatTime(run.time)} ${run.unlocked().join(',') || '-'}${run.finished ? ' ✓' : ''}`;
    const sightSeeds = config.abilities.unlocks.airflowSight.seeds;
    stats.airflow = `${run.has('airflowSight') ? '已解鎖' : `未解鎖 ${run.seeds}/${sightSeeds}`} · ${player.state === 'gliding' ? '滑翔中' : player.state} · ${Math.round(airflow.visibility * 100)}% · ${airflow.streakCount} 條`;
    stats.flow = combo.links > 0
      ? `×${combo.multiplier.toFixed(2)} ${combo.links}連 ${combo.points}分 剩${Math.round(combo.timeLeft * 100)}% · 總${combo.total}`
      : `— · 總${combo.total} 最長${combo.bestLinks}連`;
    stats.specials = describeSpecials(specials.spots);
    stats.endless = stream
      ? `無盡 · 樹段 ${stream.chunks.map((c) => c.index).join(',')} · 雲海 ${stream.hasSwamp ? '—' : Math.round(stream.floor)} · 頂 ${Math.round(tree.height)} · 山嵐 ${tide.active ? `${Math.round(tide.altitude)}（${tide.speed.toFixed(1)} px/s）` : '關'}`
      : '經典';
    const speedNow = Math.hypot(player.body.vel.x, player.body.vel.y);
    sound.updateWind(speedNow, weatherAltitude(altitudeOf(player.feetY)), player.state === 'gliding');
    stats.biome = sample.blend > 0 ? `${sample.name} (${Math.round(sample.blend * 100)}%)` : sample.name;
    stats.weather = `${weather.mode} 霧${weather.mist.toFixed(1)} 雷${weather.storm.toFixed(1)} 抓${weather.grip.toFixed(2)}`;

    if (frameMs > 0) stats.fps = stats.fps === 0 ? 1000 / frameMs : lerp(stats.fps, 1000 / frameMs, FPS_SMOOTHING);
    stats.stepsPerFrame = report.steps;
    stats.alpha = report.alpha;
    stats.droppedMs += report.droppedTime * 1000;
    stats.totalSteps = loop.totalSteps;
    stats.cameraAltitude = camera.altitude;
    stats.playerState = player.state;
    stats.playerSpeed = Math.hypot(player.body.vel.x, player.body.vel.y);
    stats.playerAltitude = altitudeOf(player.feetY);
    stats.ropeLength = player.anchor ? player.ropeLength : 0;
    const w = wind.sample(player.body.pos.x, player.body.pos.y, player.time);
    stats.windX = w.x;
    stats.windY = w.y;
    stats.energy = player.energy.value;
    stats.dashCooldown = player.energy.cooldown;
    backdrop.render(app.renderer); // everything behind the tree is up to date now
    assets.releaseRetired(); // last: nothing on the stage shows the replaced pictures any more
  });

  // Dev-only handle for automated browser checks (Playwright, Antigravity); not in production builds.
  if (import.meta.env.DEV) Object.assign(window, { __game: { player, camera, input, aim, config, wind, juice, events, biomes, weather, sound, run, airflow, climb: () => ({ seedField, summit, results }), specials, combo, world: () => ({ tree, collision }), endless: () => ({ mode, stream, switchMode, tide, records, previousRecord }), treeStack, assets, app } });

  // Preview: stand on the branch closest to an altitude (or on the swamp), camera on it.
  function previewAt(altitude: number): void {
    if (stream) {
      // Endless: a run that is over, or an altitude under the clouds or the tide, means a fresh run;
      // above, stream the chunks there first.
      if (run.finished || altitude < Math.max(stream.floor, pitBelow()?.altitude ?? 0)) {
        regenerate();
        if (!stream) return;
      }
      for (let i = 0; i < PREVIEW_STREAM_STEPS && stream.update(altitude); i++);
      applyStream();
    }
    let best: { x: number; feetY: number } = { x: config.physics.player.spawnX, feetY: tree.groundY };
    // With the swamp gone, a branch however far is better than a fall into the clouds.
    let bestGap = stream && !stream.hasSwamp ? Infinity : altitude;
    const pit = pitBelow()?.altitude ?? -Infinity;
    for (const b of tree.branches) {
      const gap = Math.abs(b.altitude - altitude);
      if (gap >= bestGap || b.altitude < pit) continue; // never onto a branch already under the tide
      const mid = Math.floor(b.points.length / 2);
      best = { x: b.points[mid]!.x, feetY: b.points[mid]!.y - b.widths[mid]! / 2 };
      bestGap = gap;
    }
    forgetFlight();
    player.spawn(best.x, best.feetY);
    juice.reset();
    weather.reset();
    camera.setPosition(player.body.pos.x, altitudeOf(player.body.pos.y) + config.world.camera.lookAhead);
  }

  // On-screen mute toggle (also the M key), drawn from render.config muteButton.
  const muteButton = document.createElement('button');
  muteButton.type = 'button';
  function applyMuteStyle(): void {
    const mb = config.render.muteButton;
    Object.assign(muteButton.style, {
      position: 'fixed', left: `${mb.left}px`, bottom: `${mb.bottom}px`, width: `${mb.size}px`, height: `${mb.size}px`,
      borderRadius: `${mb.radius}px`, border: `${mb.borderWidth}px solid ${mb.border}`, background: mb.background,
      color: mb.foreground, opacity: String(mb.alpha), fontSize: `${Math.round(mb.size * mb.iconScale)}px`, cursor: 'pointer', padding: '0',
    });
  }
  applyMuteStyle();
  const refreshMute = () => {
    muteButton.textContent = sound.muted ? '🔇' : '🔊';
    muteButton.setAttribute('aria-label', sound.muted ? 'Unmute sound' : 'Mute sound');
    muteButton.setAttribute('aria-pressed', String(sound.muted));
  };
  function toggleMute(): void {
    sound.toggleMute(); // mute first: a context created now starts silent
    sound.unlock();
    refreshMute();
  }
  muteButton.addEventListener('click', toggleMute);
  window.addEventListener('keydown', (e) => {
    if (!results.visible || e.repeat) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return; // typing in the DevPanel
    if (e.code === 'Enter' && t?.tagName === 'BUTTON') return; // the focused button acts on Enter itself
    if (e.code === 'KeyT' && results.offersTide) {
      e.preventDefault();
      toggleTide();
      return;
    }
    const replay = e.code === 'KeyR' || e.code === 'Enter';
    if (e.code === 'KeyE') {
      e.preventDefault();
      switchMode();
      return;
    }
    if (!replay && e.code !== 'KeyN') return;
    e.preventDefault();
    newClimb(!replay);
  });
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null;
    if (e.code === 'KeyM' && !e.repeat && !(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'))) toggleMute();
  });
  refreshMute();
  document.body.appendChild(muteButton);

  // Coming back to a hidden tab should not replay or drop a burst of steps.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveRun(); // the tab may never come back
    else loop.reset();
  });
}

/** DevPanel readout: how many of each special, and how many are cracking, broken or charged. */
function describeSpecials(spots: readonly SpecialState[]): string {
  let springs = 0;
  let coiled = 0;
  let twigs = 0;
  let broken = 0;
  let cracking = 0;
  let rods = 0;
  let charged = 0;
  for (const s of spots) {
    if (s.spot.kind === 'spring') {
      springs++;
      if (s.phase === 'ready') coiled++;
    } else if (s.spot.kind === 'deadwood') {
      twigs++;
      if (s.phase === 'broken') broken++;
      if (s.phase === 'cracking') cracking++;
    } else {
      rods++;
      if (s.charge >= 1) charged++;
    }
  }
  return `藤芽 ${coiled}/${springs} · 枯枝 ${twigs}（裂${cracking} 斷${broken}） · 銅花 ${rods}（滿${charged}）`;
}

bootstrap().catch((error: unknown) => {
  console.error('[bootstrap] failed to start', error);
  const message = document.createElement('pre');
  message.textContent = `Failed to start: ${error instanceof Error ? error.message : String(error)}`;
  document.body.appendChild(message);
});
