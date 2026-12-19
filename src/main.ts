/**
 * Milestone 1 entry point: fixed-step GameLoop + procedural greatwood + DevPanel.
 * Wiring only; each system lives in its own module.
 */
import { Application, Container } from 'pixi.js';
import { biomeAt, createConfig } from './config';
import { lerp } from './core/MathUtils';
import { GameLoop } from './core/GameLoop';
import { DevPanel, type DebugState, type LoopStats } from './debug/DevPanel';
import { Camera } from './rendering/Camera';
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
  world.addChild(treeRenderer.view);

  let tree: TreeData = generateTree(config.world);
  const camera = new Camera(config.world.camera, { min: 0, max: tree.height }, config.world.camera.startAltitude);

  const debug: DebugState = {
    interpolation: true,
    showAnchors: true,
    autoPan: false,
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
  };

  const redraw = () => {
    const palette = biomeAt(config.biomes, 0).palette;
    treeRenderer.draw(tree, palette, config.world.ground);
    app.renderer.background.color = palette.background;
    stats.branches = tree.branches.length;
    stats.anchors = tree.anchors.length;
  };
  const regenerate = () => {
    tree = generateTree(config.world);
    camera.setBounds({ min: 0, max: tree.height });
    redraw();
  };
  const applyResolution = () => {
    const resolution = Math.min(window.devicePixelRatio || 1, config.render.display.resolutionCap);
    app.renderer.resize(app.screen.width, app.screen.height, resolution);
  };
  redraw();

  const loop = new GameLoop(config.physics.loop, {
    update: (dt) => camera.update(dt),
    render: (alpha) => {
      const zoom = config.world.camera.zoom;
      const altitude = camera.renderAltitude(debug.interpolation ? alpha : 1);
      world.scale.set(zoom);
      world.position.set(app.screen.width / 2, app.screen.height / 2 - (tree.groundY - altitude) * zoom);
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
  });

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
