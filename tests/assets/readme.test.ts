import { describe, expect, it } from 'vitest';
import { manifestOf } from '../../src/assets/AssetManifest';
import { createConfig, type BiomeId } from '../../src/config';
import readme from '../../public/assets/README.md?raw';

const EDGES = { x: '左右', xy: '四邊', none: '—' } as Record<string, string>;

describe('public/assets/README.md', () => {
  it('lists every picture of assets.config.json with its size and needs', () => {
    const { assets } = createConfig();
    for (const { path, spec } of manifestOf(assets)) {
      const row = `| \`${path}\` | ${spec.width}×${spec.height} | ${EDGES[spec.seamless]} | ${spec.transparent ? '要' : '—'} | ${spec.note} |`;
      expect(readme, path).toContain(row);
    }
  });

  it('lists none the game does not know', () => {
    const known = new Set(manifestOf(createConfig().assets).map((slot) => slot.path));
    const listed = [...readme.matchAll(/^\| `([^`]+)` \| \d+×\d+ \|/gm)].map((m) => m[1]!);
    expect(listed.length).toBe(known.size);
    for (const path of listed) expect(known.has(path), path).toBe(true);
  });

  it('gives each biome its name and colours as they are in the game', () => {
    const { assets, biomes } = createConfig();
    for (const { id, name, palette: p } of biomes.biomes) {
      const folder = assets.biomes[id as BiomeId].far!.replace(/\/far$/, '');
      expect(readme, id).toContain(`| \`${folder}\` | ${name} | \`${p.background}\` | \`${p.farSilhouette}\` | \`${p.nearSilhouette}\` |`);
    }
  });
});
