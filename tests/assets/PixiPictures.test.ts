import { Assets, BindGroup, DOMAdapter, loadTextures, type Texture } from 'pixi.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { pixiPictures } from '../../src/assets/PixiPictures';

const BARK = '/assets/species/banyan/trunk.webp?v=1';
const LEAVES = '/assets/species/banyan/canopy.webp?v=1';

/** Node has no page and decodes no pictures. All the rest is Pixi's own loading and freeing. */
beforeAll(async () => {
  DOMAdapter.set({ ...DOMAdapter.get(), getBaseUrl: () => 'http://localhost/', fetch: async () => new Response('a picture') });
  loadTextures.config!.preferWorkers = false;
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1024, height: 512, close: () => {} }));
  await Assets.init({ skipDetections: true });
});

let warn: MockInstance;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/** Bind a picture as drawing it does. Pixi never drops such a group again. */
const draw = (texture: Texture) => new BindGroup({ 0: texture.source, 1: texture.source.style });

describe('pixiPictures', () => {
  it('frees a picture that was on screen, without a warning', async () => {
    const texture = (await pixiPictures.load(BARK))!;
    expect([texture.width, texture.height]).toEqual([1024, 512]);
    draw(texture);
    await pixiPictures.unload(BARK);
    expect(texture.source).toBeNull(); // destroyed
    expect(warn).not.toHaveBeenCalled();
  });

  it('is needed for that: Pixi alone warns (when this fails after an update, use Assets.unload)', async () => {
    draw(await Assets.load<Texture>(LEAVES));
    await Assets.unload(LEAVES);
    expect(warn).toHaveBeenCalled();
  });

  it('has smaller versions made of a picture, so one drawn at a fraction of its size does not flicker', async () => {
    const texture = (await pixiPictures.load('/assets/species/spiral-fir/trunk.webp?v=1'))!;
    expect(texture.source.autoGenerateMipmaps).toBe(true);
  });

  it('loads a picture afresh once it was freed', async () => {
    const first = (await pixiPictures.load(BARK))!;
    await pixiPictures.unload(BARK);
    const second = (await pixiPictures.load(BARK))!;
    expect(second).not.toBe(first);
    expect(second.source.destroyed).toBe(false);
  });
});
