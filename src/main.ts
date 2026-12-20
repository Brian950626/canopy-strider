/**
 * Entry point: fixed-step GameLoop, procedural greatwood, wind, the player, game-feel
 * effects and the DevPanel.
 * Wiring only; each system lives in its own module.
 */
import { Application, Container } from 'pixi.js';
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
import { AmbientParticles } from './rendering/AmbientParticles';
import { Camera } from './rendering/Camera';
import { EnergyBar } from './rendering/EnergyBar';
import { JuicyEffects } from './rendering/JuicyEffects';
import { ParallaxBackground } from './rendering/ParallaxBackground';
import { WeatherRenderer } from './rendering/WeatherRenderer';
import { PlayerRenderer } from './rendering/PlayerRenderer';
import { TreeRenderer } from './rendering/TreeRenderer';
import { WindRenderer } from './rendering/WindRenderer';
import { BiomeManager } from './world/BiomeManager';
import { generateTree, trunkAt, type TreeData } from './world/TreeGenerator';
import { WeatherSystem } from './world/WeatherSystem';

/** Exponential smoothing for the FPS readout only. */
const FPS_SMOOTHING = 0.1;
/** Decorrelate wind and shake noise from the tree, which uses the same world seed. */
const WIND_SEED_SALT = 0x3f1d;
const SHAKE_SEED_SALT = 0x51a7;
const WEATHER_SEED_SALT = 0x7e47;
const PARTICLE_SEED_SALT = 0x9a27;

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

  const world = new Container({ label: 'world' });
  app.stage.addChild(world);
  const treeRenderer = new TreeRenderer(config.render);
  const playerRenderer = new PlayerRenderer(config.render, config.physics);
  const windRenderer = new WindRenderer(config.render.wind);
  // Back to front: sky and parallax (screen), the world, then weather veil and HUD (screen).
  const biomes = new BiomeManager(config.biomes);
  const paletteAt = (altitude: number) => biomes.sample(altitude).palette;
  const parallax = new ParallaxBackground(config.render, config.world.seed);
  const weatherView = new WeatherRenderer(config.render.weatherView, config.weather);
  app.stage.addChildAt(parallax.view, 0);
  app.stage.addChild(weatherView.screenView);
  world.addChild(treeRenderer.view, weatherView.worldView, windRenderer.view, parallax.particleView, playerRenderer.view);

  let tree: TreeData = generateTree(config.world);
  const windLayout = (): WindLayout => ({
    groundY: tree.groundY,
    topAltitude: tree.height,
    trunkX: (altitude) => trunkAt(tree, altitude).x,
  });
  const windSeed = () => config.world.seed ^ WIND_SEED_SALT;
  const wind = new WindField(config.physics.wind, windSeed(), windLayout());
  const collision = new CollisionSystem(tree, config.world.ground);
  const camera = new Camera(config.world.camera, { min: 0, max: tree.height }, config.world.camera.startAltitude);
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
  weather.onStrike = () => juice.addTrauma(config.weather.storm.strikeTrauma);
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

  const altitudeOf = (y: number) => tree.groundY - y;
  const spawnPlayer = () => {
    const p = config.physics.player;
    player.spawn(p.spawnX, tree.groundY - p.spawnAltitude);
    juice.reset();
    weather.reset();
    camera.setPosition(player.body.pos.x, altitudeOf(player.body.pos.y) + config.world.camera.lookAhead);
  };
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
    energy: 0,
    dashCooldown: 0,
  };

  const redraw = () => {
    treeRenderer.draw(tree, paletteAt, config.world.ground);
    playerRenderer.rebuild();
    collision.rebuild(tree, config.world.ground);
    stats.branches = tree.branches.length;
    stats.anchors = tree.anchors.length;
  };
  const regenerate = () => {
    tree = generateTree(config.world);
    camera.setBounds({ min: 0, max: tree.height });
    redraw();
    wind.rebuild(windSeed(), windLayout());
    parallax.rebuild(config.world.seed);
    player.setWorld(collision, tree.anchors);
    juice.reset();
    weather.reset();
  };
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
      if (input.wasPressed('grapple')) sound.playGrappleFire();
      weather.update(dt, altitudeOf(player.feetY), player.body.pos.x);
      player.grip = weather.grip; // a wet trunk in the storm is slippery
      player.update(dt, input, aim);
      const { body } = player;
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
  new DevPanel(config, debug, stats, {
    onWorldChanged: () => (worldDirty = true),
    onVisualsChanged: () => (visualsDirty = true),
    onDisplayChanged: applyResolution,
    onJumpAltitude: (altitude) => camera.setAltitude(altitude),
    onAutoPanChanged: (enabled) => (camera.autoPan = enabled),
    onShowAnchorsChanged: (visible) => (treeRenderer.showAnchors = visible),
    onRespawn: spawnPlayer,
    onPlayerLookChanged: () => (visualsDirty = true),
    onWindChanged: () => wind.rebuild(windSeed(), windLayout()),
    onShowWindChanged: (visible) => (windRenderer.visible = visible),
    onTestJuice: () => juice.onGrappleHit(),
    onRefillEnergy: () => player.energy.reset(),
    onPreviewAltitude: (altitude) => previewAt(altitude),
    onWeatherModeChanged: (mode) => (weather.mode = mode),
    onEnvironmentChanged: () => parallax.rebuild(),
    onToggleMute: () => toggleMute(),
  });

  app.ticker.add((ticker) => {
    if (worldDirty) regenerate();
    else if (visualsDirty) redraw();
    if (visualsDirty) applyMuteStyle();
    worldDirty = visualsDirty = false;

    // elapsedMS is raw (not capped by the ticker's minFPS); GameLoop does its own clamping.
    const frameMs = ticker.elapsedMS;
    const report = loop.tick(frameMs / 1000);
    // Shake and the HUD run in real time (also during hitstop), clamped like the loop's frames.
    const frameSeconds = Math.min(frameMs / 1000, config.physics.loop.maxFrameTime);
    juice.updateFrame(frameSeconds);
    energyBar.render(player.energy, dash.cooldown, frameSeconds);

    // Biome, parallax, particles and weather follow the drawn camera.
    const sample = biomes.sample(renderCamera.altitude);
    const zoom = config.world.camera.zoom;
    const halfW = app.screen.width / 2 / zoom;
    const halfH = app.screen.height / 2 / zoom;
    const centreY = tree.groundY - renderCamera.altitude;
    const viewRect = { left: renderCamera.x - halfW, right: renderCamera.x + halfW, top: centreY - halfH, bottom: centreY + halfH };
    app.renderer.background.color = sample.palette.background;
    // Simulation time, so hitstop and a paused loop freeze the background too.
    const simNow = player.time;
    const simDt = Math.max(0, simNow - lastSimTime);
    lastSimTime = simNow;
    parallax.render(app.screen.width, app.screen.height, renderCamera.x, renderCamera.altitude, sample, simNow);
    particles.update(simDt, viewRect, sample.atmosphere, weather.gustTilt(wind, renderCamera.x, centreY, player.time));
    parallax.renderParticles(particles, sample);
    weatherView.render(weather, sample, tree, wind, viewRect, app.screen.width, app.screen.height, player.time);
    const speedNow = Math.hypot(player.body.vel.x, player.body.vel.y);
    sound.updateWind(speedNow, altitudeOf(player.feetY), player.state === 'gliding');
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
  });

  // Dev-only handle for automated browser checks (Playwright, Antigravity); not in production builds.
  if (import.meta.env.DEV) Object.assign(window, { __game: { player, camera, input, aim, config, wind, juice, events, biomes, weather, sound } });

  // Preview: stand on the branch closest to an altitude (or on the swamp), camera on it.
  function previewAt(altitude: number): void {
    let best: { x: number; feetY: number } = { x: config.physics.player.spawnX, feetY: tree.groundY };
    let bestGap = altitude;
    for (const b of tree.branches) {
      const gap = Math.abs(b.altitude - altitude);
      if (gap >= bestGap) continue;
      const mid = Math.floor(b.points.length / 2);
      best = { x: b.points[mid]!.x, feetY: b.points[mid]!.y - b.widths[mid]! / 2 };
      bestGap = gap;
    }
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
    const t = e.target as HTMLElement | null;
    if (e.code === 'KeyM' && !e.repeat && !(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'))) toggleMute();
  });
  refreshMute();
  document.body.appendChild(muteButton);

  // Coming back to a hidden tab should not replay or drop a burst of steps.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loop.reset();
  });
}

bootstrap().catch((error: unknown) => {
  console.error('[bootstrap] failed to start', error);
  const message = document.createElement('pre');
  message.textContent = `Failed to start: ${error instanceof Error ? error.message : String(error)}`;
  document.body.appendChild(message);
});
