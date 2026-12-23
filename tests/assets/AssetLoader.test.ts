import { Texture, TextureSource } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { AssetLoader } from '../../src/assets/AssetLoader';
import { createConfig } from '../../src/config';

const FAR = 'biomes/root-swamp/far.webp';
const BARK = 'species/banyan/trunk.png';
const LEAVES = 'species/banyan/canopy.png';
const THREE = { [FAR]: '1', [BARK]: '1', [LEAVES]: '1' };
const SLOTS = ['rootSwamp.far', 'banyan.trunk', 'banyan.canopy'] as const;

const picture = () => new Texture({ source: new TextureSource({ width: 8, height: 8 }) });

/** A loader over the real config; `load` answers each URL, by default with a new picture. */
function make(files: Record<string, string>, load: (url: string) => Promise<Texture | null> = async () => picture()) {
  const { assets: config } = createConfig();
  const io = { load: vi.fn(load), unload: vi.fn(async (_url: string) => {}) };
  return { config, io, assets: new AssetLoader(config, files, io) };
}

let warn: MockInstance;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('AssetLoader', () => {
  it('requests nothing, warns of nothing and draws every slot when there are no pictures', async () => {
    const { assets, io } = make({});
    await assets.load();
    expect(io.load).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    for (const { id } of assets.slots) {
      expect(assets.texture(id)).toBeNull();
      expect(assets.state(id)).toBe('missing');
    }
    expect(assets.active).toBe(false);
    expect(assets.version).toBe(0);
  });

  it.each<[string, () => Promise<Texture | null>]>([
    ['fails to load', () => Promise.reject(new Error('cannot decode'))],
    ['makes the loader throw', () => { throw new Error('document is not defined'); }],
    ['comes back empty', () => Promise.resolve(null)],
  ])('a picture that %s empties only its own slot, and says so once', async (_how, fail) => {
    const { assets } = make(THREE, (url) => (url.includes(BARK) ? fail() : Promise.resolve(picture())));
    await assets.load();
    expect(SLOTS.map((id) => assets.state(id))).toEqual(['ready', 'broken', 'ready']);
    expect(assets.texture('banyan.trunk')).toBeNull();
    expect(assets.active).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain(BARK);
  });

  it('a picture still on its way holds up no other, and fills its slot when it arrives', async () => {
    let arrive!: (texture: Texture) => void;
    const slow = new Promise<Texture>((resolve) => (arrive = resolve));
    const { assets } = make(THREE, (url) => (url.includes(LEAVES) ? slow : Promise.resolve(picture())));
    const all = assets.load();
    await vi.waitFor(() => expect(assets.state('rootSwamp.far')).toBe('ready'));
    expect(assets.state('banyan.canopy')).toBe('loading');
    expect(assets.texture('banyan.canopy')).toBeNull();
    const before = assets.version;
    const late = picture();
    arrive(late);
    await all;
    expect(assets.texture('banyan.canopy')).toBe(late);
    expect(assets.version).toBeGreaterThan(before); // what is drawn only once knows to redraw
  });

  it('gives pictures only in hybrid mode, and has them back at once', async () => {
    const { assets, config } = make(THREE);
    await assets.load();
    const far = assets.texture('rootSwamp.far');
    expect(far).not.toBeNull();
    for (const mode of ['procedural', 'wireframe']) {
      config.renderMode = mode;
      expect(assets.mode).toBe(mode);
      expect(assets.texture('rootSwamp.far')).toBeNull();
      expect(assets.active).toBe(false);
    }
    config.renderMode = 'hybrid';
    expect(assets.texture('rootSwamp.far')).toBe(far);
  });

  it('names the files no slot asks for, so a misspelt name shows', () => {
    const { assets } = make({ [FAR]: '1', 'biomes/root-swamp/far.png': '1', 'biomes/rootswamp/mid.webp': '1' });
    expect(assets.unused).toEqual(['biomes/root-swamp/far.png', 'biomes/rootswamp/mid.webp']);
  });
});

describe('AssetLoader.reload', () => {
  it('fetches every picture again past the cache, showing the old one until the new one is there', async () => {
    let answer = async (_url: string): Promise<Texture> => picture();
    const { assets, io } = make({ [FAR]: '1' }, (url) => answer(url));
    await assets.load();
    const old = assets.texture('rootSwamp.far')!;
    const firstUrl = io.load.mock.calls[0]![0];

    let arrive!: (texture: Texture) => void;
    answer = () => new Promise((resolve) => (arrive = resolve));
    const reloaded = assets.reload();
    expect(assets.texture('rootSwamp.far')).toBe(old);
    const fresh = picture();
    arrive(fresh);
    await reloaded;
    expect(assets.texture('rootSwamp.far')).toBe(fresh);
    expect(io.load.mock.calls[1]![0]).not.toBe(firstUrl);

    // The old one may still be on screen: it is freed only when told that all is redrawn.
    expect(io.unload).not.toHaveBeenCalled();
    assets.releaseRetired();
    expect(io.unload.mock.calls).toEqual([[firstUrl]]);
    assets.releaseRetired();
    expect(io.unload).toHaveBeenCalledTimes(1);
  });

  it('finds out that a picture broke, and that it was repaired', async () => {
    let good = true;
    const { assets } = make({ [FAR]: '1' }, async () => (good ? picture() : null));
    await assets.load();
    good = false;
    await assets.reload();
    expect(assets.state('rootSwamp.far')).toBe('broken');
    expect(assets.texture('rootSwamp.far')).toBeNull();
    good = true;
    await assets.reload();
    expect(assets.state('rootSwamp.far')).toBe('ready');
  });

  it('drops an answer from before the reload that comes after it', async () => {
    const arrivals: ((texture: Texture) => void)[] = [];
    const { assets, io } = make({ [FAR]: '1' }, () => new Promise((resolve) => arrivals.push(resolve)));
    const first = assets.load();
    const second = assets.reload();
    const fresh = picture();
    arrivals[1]!(fresh);
    arrivals[0]!(picture());
    await Promise.all([first, second]);
    expect(assets.texture('rootSwamp.far')).toBe(fresh);
    assets.releaseRetired();
    expect(io.unload.mock.calls).toEqual([[io.load.mock.calls[0]![0]]]);
  });
});

describe('AssetLoader.setFiles', () => {
  it('fetches only what was added or changed, and empties the slot of what is gone', async () => {
    const { assets, io } = make({ [FAR]: '1', [BARK]: '1' });
    await assets.load();
    const far = assets.texture('rootSwamp.far');
    const bark = assets.texture('banyan.trunk');
    io.load.mockClear();
    const before = assets.version;

    await assets.setFiles({ [FAR]: '1', [LEAVES]: '1' });
    expect(io.load.mock.calls.map(([url]) => url)).toEqual([expect.stringContaining(LEAVES)]);
    expect(assets.texture('rootSwamp.far')).toBe(far);
    expect(assets.state('banyan.canopy')).toBe('ready');
    expect(assets.state('banyan.trunk')).toBe('missing');
    expect(assets.texture('banyan.trunk')).toBeNull();
    expect(assets.version).toBeGreaterThan(before);

    await assets.setFiles({ [FAR]: '2', [LEAVES]: '1' }); // the same name, another picture
    expect(assets.texture('rootSwamp.far')).not.toBe(far);
    expect(bark!.destroyed).toBe(false); // freeing is up to releaseRetired
  });

  it('keeps a file that two slots share until neither uses it', async () => {
    const { assets: config } = createConfig();
    config.biomes.rootSwamp.mid = config.biomes.rootSwamp.far;
    const answers: ((texture: Texture) => void)[] = [];
    const io = { load: vi.fn((_url: string) => new Promise<Texture>((resolve) => answers.push(resolve))), unload: vi.fn(async (_url: string) => {}) };
    const assets = new AssetLoader(config, { [FAR]: '1' }, io);
    const loaded = assets.load();
    answers.forEach((answer) => answer(picture()));
    await loaded;
    const url = io.load.mock.calls[0]![0];

    const reloaded = assets.reload();
    answers[2]!(picture());
    await vi.waitFor(() => expect(assets.state('rootSwamp.far')).toBe('ready'));
    assets.releaseRetired();
    expect(io.unload).not.toHaveBeenCalled(); // mid still shows it
    answers[3]!(picture());
    await reloaded;
    assets.releaseRetired();
    expect(io.unload.mock.calls).toEqual([[url]]);
  });
});
