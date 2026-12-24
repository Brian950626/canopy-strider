import { Container, type RenderTexture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { BackdropPass, type BackdropTarget } from '../../src/rendering/BackdropPass';

function rig(width = 1920, height = 1080, resolution = 1) {
  const calls: { container: Container; target: RenderTexture }[] = [];
  const renderer = { screen: { width, height }, resolution, render: (o: (typeof calls)[number]) => void calls.push(o) };
  return { calls, renderer, target: renderer as unknown as BackdropTarget };
}

describe('BackdropPass', () => {
  it('paints its layers, back to front, into one texture that fills the screen', () => {
    const [far, near] = [new Container({ label: 'far' }), new Container({ label: 'near' })];
    const pass = new BackdropPass(createConfig().render.display, far, near);
    const { calls, target } = rig();
    pass.render(target);
    expect(calls[0]!.container.children).toEqual([far, near]);
    expect(calls[0]!.target).toBe(pass.view.texture);
    expect([pass.view.width, pass.view.height]).toEqual([1920, 1080]);
    expect(pass.view.texture.source.antialias).toBe(false);
  });

  it('keeps the texture from frame to frame and only sizes it again with the window or its resolution', () => {
    const style = { ...createConfig().render.display, backdropResolution: 1 };
    const pass = new BackdropPass(style, new Container());
    const { renderer, target } = rig(1280, 800, 2);
    pass.render(target);
    const { texture } = pass.view;
    const px = () => [texture.source.pixelWidth, texture.source.pixelHeight];
    expect(px()).toEqual([2560, 1600]);
    let resized = 0;
    texture.source.on('resize', () => resized++);
    pass.render(target);
    expect(resized).toBe(0);
    renderer.screen.width = 640;
    pass.render(target);
    expect([pass.view.texture, px(), pass.view.width]).toEqual([texture, [1280, 1600], 640]);
    style.backdropResolution = 0.5;
    pass.render(target);
    expect([px(), pass.view.width]).toEqual([[640, 800], 640]);
  });

  it('skips a window without a size', () => {
    const { calls, target } = rig(0, 0);
    new BackdropPass(createConfig().render.display, new Container()).render(target);
    expect(calls).toHaveLength(0);
  });
});
