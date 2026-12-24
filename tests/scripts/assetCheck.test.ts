import { describe, expect, it } from 'vitest';
import { budgetOf, checkAssets, seams } from '../../scripts/assetCheck';
import { encodeIndexedPng, encodePng } from '../../scripts/png';
import type { Raster } from '../../scripts/spriteSheet';
import { manifestOf } from '../../src/assets/AssetManifest';
import { createConfig } from '../../src/config';

const { assets } = createConfig();

function plain(width: number, height: number, color = [120, 130, 140, 128]): Raster {
  const data = new Uint8Array(width * height * 4);
  for (let at = 0; at < data.length; at += 4) data.set(color, at);
  return { width, height, data };
}
const textsFor = (files: Record<string, Uint8Array>) => checkAssets(assets, files).findings.map((f) => `${f.level} ${f.file} ${f.text}`);

describe('checkAssets', () => {
  it('has nothing to say about an empty folder: every picture is optional', () => {
    expect(checkAssets(assets, {})).toEqual({ findings: [], used: 0, missing: manifestOf(assets).length, bytes: 0 });
  });

  it('is content with a picture as its slot asks for it', () => {
    const report = checkAssets(assets, { 'species/banyan/canopy.png': encodePng(plain(512, 512)) });
    expect(report.findings).toEqual([]);
    expect(report.used).toBe(1);
  });

  it('calls it an error when the game cannot use a file as meant', () => {
    expect(textsFor({ 'species/banyan/canopy.png': Uint8Array.from([1, 2, 3]) })).toEqual([expect.stringMatching(/^error species\/banyan\/canopy\.png 不是能用的圖檔/)]);
    const opaque = encodeIndexedPng(plain(512, 512, [1, 2, 3, 255]))!;
    expect(textsFor({ 'species/banyan/canopy.png': opaque })).toEqual([expect.stringMatching(/^error .*透明/)]);
  });

  it('warns about shape, size, weight, edges that do not meet and names it does not know', () => {
    expect(textsFor({ 'species/banyan/canopy.png': encodePng(plain(512, 256)) })).toEqual([expect.stringContaining('長寬比不合')]);
    expect(textsFor({ 'species/banyan/canopy.png': encodePng(plain(1024, 1024)) })).toEqual([expect.stringContaining('比需要的大')]);
    const split = plain(64, 64, [0, 0, 0, 255]);
    for (let y = 0; y < 64; y++) split.data.fill(255, (y * 64 + 32) * 4, (y * 64 + 64) * 4);
    expect(textsFor({ 'species/banyan/trunk.png': encodePng(split) })).toEqual([expect.stringContaining('左右接不上')]);
    expect(textsFor({ 'species/banyan/trunck.png': encodePng(plain(8, 8)) })).toEqual([expect.stringMatching(/^warning species\/banyan\/trunck\.png 沒有這個圖位/)]);
    const heavy = { ...assets, budget: { ...assets.budget, speciesKB: 0, totalKB: 0 } };
    expect(checkAssets(heavy, { 'species/banyan/canopy.png': encodePng(plain(512, 512)) }).findings.map((f) => f.level)).toEqual(['warning', 'warning']);
  });

  it('gives each kind of picture its own budget', () => {
    const slot = (id: string) => manifestOf(assets).find((s) => s.id === id)!;
    expect(budgetOf(assets, slot('rootSwamp.far'))).toBe(assets.budget.biomeKB);
    expect(budgetOf(assets, slot('banyan.trunk'))).toBe(assets.budget.speciesKB);
    expect(budgetOf(assets, slot('aoi.run.1'))).toBe(assets.budget.characterKB);
  });
});

describe('seams', () => {
  it('compares opposite edges', () => {
    expect(seams(plain(5, 4))).toEqual({ x: 0, y: 0 });
    const lit = plain(2, 1, [0, 0, 0, 0]);
    lit.data.fill(255, 4);
    expect(seams(lit)).toEqual({ x: 255, y: 0 });
  });
});
