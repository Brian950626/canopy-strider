/**
 * Entry point: fixed-step GameLoop, procedural greatwood, the player and the DevPanel.
 * Wiring only; each system lives in its own module.
 */
import { Application, Container } from 'pixi.js';
import { biomeAt, createConfig } from './config';
import { lerp, type Vec2 } from './core/MathUtils';
import { GameLoop } from './core/GameLoop';
import { InputManager } from './core/InputManager';
import { DevPanel, type DebugState, type LoopStats } from './debug/DevPanel';
import { PlayerEntity } from './entities/player/PlayerEntity';
import { CollisionSystem } from './physics/CollisionSystem';
import { Camera } from './rendering/Camera';
import { PlayerRenderer } from './rendering/PlayerRenderer';
import { TreeRenderer } from './rendering/TreeRenderer';
import { generateTree, type TreeData } from './world/TreeGenerator';

/** Exponential smoothing for the FPS readout only. */
const FPS_SMOOTHING = 0.1;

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
  world.addChild(treeRenderer.view, playerRenderer.view);

  let tree: TreeData = generateTree(config.world);
  const collision = new CollisionSystem(tree, config.world.ground);
  const camera = new Camera(config.world.camera, { min: 0, max: tree.height }, config.world.camera.startAltitude);
  const input = new InputManager(config.physics.input);
  input.attach(window, app.canvas);
  const player = new PlayerEntity(config.physics, collision, tree.anchors);

  const altitudeOf = (y: number) => tree.groundY - y;
  const spawnPlayer = () => {
    const p = config.physics.player;
    player.spawn(p.spawnX, tree.groundY - p.spawnAltitude);
    camera.setPosition(player.body.pos.x, altitudeOf(player.body.pos.y) + config.world.camera.lookAhead);
  };
  spawnPlayer();

  const debug: DebugState = {
    interpolation: true,
    showAnchors: true,
    autoPan: false,
    cameraFollow: true,
    jumpAltitude: camera.altitude,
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
  };

  const redraw = () => {
    const palette = biomeAt(config.biomes, 0).palette;
    treeRenderer.draw(tree, palette, config.world.ground);
    playerRenderer.rebuild();
    collision.rebuild(tree, config.world.ground);
    app.renderer.background.color = palette.background;
    stats.branches = tree.branches.length;
    stats.anchors = tree.anchors.length;
  };
  const regenerate = () => {
    tree = generateTree(config.world);
    camera.setBounds({ min: 0, max: tree.height });
    redraw();
    player.setWorld(collision, tree.anchors);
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

  const loop = new GameLoop(config.physics.loop, {
    update: (dt) => {
      input.beginStep(dt);
      updateAim();
      player.update(dt, input, aim);
      if (debug.cameraFollow) camera.setTarget(player.body.pos.x, altitudeOf(player.body.pos.y));
      else camera.clearTarget();
      camera.update(dt);
    },
    render: (alpha) => {
      const zoom = config.world.camera.zoom;
      const a = debug.interpolation ? alpha : 1;
      world.scale.set(zoom);
      world.position.set(
        app.screen.width / 2 - camera.renderX(a) * zoom,
        app.screen.height / 2 - (tree.groundY - camera.renderAltitude(a)) * zoom,
      );
      playerRenderer.render(player, a, performance.now() / 1000);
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
  });

  app.ticker.add((ticker) => {
    if (worldDirty) regenerate();
    else if (visualsDirty) redraw();
    worldDirty = visualsDirty = false;

    // elapsedMS is raw (not capped by the ticker's minFPS); GameLoop does its own clamping.
    const frameMs = ticker.elapsedMS;
    const report = loop.tick(frameMs / 1000);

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
  });

  // Dev-only handle for automated browser checks (Playwright, Antigravity); not in production builds.
  if (import.meta.env.DEV) Object.assign(window, { __game: { player, camera, input, aim, config } });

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
