import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetLoader } from '../../src/assets/AssetLoader';
import { pictureList, pictureSummary, specText } from '../../src/assets/AssetReport';
import { createConfig } from '../../src/config';
import { picture } from '../helpers/pictures';

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

const FILES = {
  'biomes/root-swamp/far.webp': '1', // as asked
  'biomes/root-swamp/mid.PNG': '1', // smaller than asked
  'species/banyan/trunk.png': '1', // will not load
  'species/banyan/canopy.webp': '1', // still on its way
  'biomes/root-swamp/fra.png': '1', // misnamed
};

async function report() {
  const { assets: config } = createConfig();
  const load = async (url: string) => {
    if (url.includes('trunk')) throw new Error('cannot decode');
    if (url.includes('canopy')) return new Promise<never>(() => {});
    return url.includes('far') ? picture(2048, 1536) : picture(1024, 1024);
  };
  const assets = new AssetLoader(config, FILES, { load, unload: async () => {} });
  void assets.load();
  await vi.waitFor(() => expect(['rootSwamp.far', 'rootSwamp.mid', 'banyan.trunk'].map((id) => assets.state(id))).toEqual(['ready', 'ready', 'broken']));
  return assets;
}

describe('specText', () => {
  it('says the size, which edges must meet, and whether it needs transparency', () => {
    const { biomes, species } = createConfig().assets.specs;
    expect(specText(biomes.far)).toBe('2048×1536 · 左右無縫 · 不透明');
    expect(specText(species.far)).toBe('1024×1024 · 四邊無縫 · 透明背景');
    expect(specText(species.hollow)).toBe('256×512 · 不必無縫 · 透明背景');
  });
});

describe('pictureSummary', () => {
  it('counts every state, and the files no slot asks for', async () => {
    const assets = await report();
    expect(pictureSummary(assets).split('\n')).toEqual([`使用中 2／${assets.slots.length} · 缺圖 ${assets.slots.length - 4}`, '載入中 1 · 壞檔 1 · 檔名不符 1']);
  });

  it('keeps it short when all is well', () => {
    const assets = new AssetLoader(createConfig().assets, {}, { load: async () => null, unload: async () => {} });
    expect(pictureSummary(assets)).toBe(`使用中 0／${assets.slots.length} · 缺圖 ${assets.slots.length}`);
  });
});

describe('pictureList', () => {
  it('lists every file to add with what it should be like, and what is wrong with those there', async () => {
    const assets = await report();
    const [where, ...pictures] = pictureList(assets).split(/\n(?! )/); // a picture's further lines are indented
    expect(where).toBe('放進 public/assets/：');
    expect(pictures.length).toBe(assets.slots.length + 1);
    expect(pictures[0]).toBe('✓ biomes/root-swamp/far.webp\n   2048×1536 · 左右無縫 · 不透明');
    expect(pictures[1]).toBe('✓ biomes/root-swamp/mid.PNG\n   2048×2048 · 左右無縫 · 透明背景\n   實際 1024×1024');
    expect(pictures).toContain('– biomes/root-swamp/atmosphere\n   2048×1024 · 左右無縫 · 透明背景');
    expect(pictures).toContain('✗ species/banyan/trunk.png\n   1024×1024 · 四邊無縫 · 不透明\n   壞檔，改用程式畫');
    expect(pictures).toContain('… species/banyan/canopy.webp\n   512×512 · 不必無縫 · 透明背景');
    expect(pictures[pictures.length - 1]).toBe('? biomes/root-swamp/fra.png\n   沒有這個圖位，檔名可能打錯');
  });

  it('tells the real size in every render mode', async () => {
    const assets = await report();
    assets.config.renderMode = 'procedural';
    expect(pictureList(assets)).toContain('實際 1024×1024');
  });
});
