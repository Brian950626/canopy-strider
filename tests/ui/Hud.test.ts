import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { hudAlert, hudView, type HudState } from '../../src/ui/HudPanel';
import { ICONS } from '../../src/ui/icons';
import { splitKey, themeVars } from '../../src/ui/theme';
import { parseHex } from '../../src/core/Color';
import { contrastRatio } from '../helpers/contrast';

const contrast = (a: string, b: string) => contrastRatio(parseHex(a), parseHex(b));
const config = createConfig();
const { ui } = config.render;
const state = (over: Partial<HudState> = {}): HudState => ({
  hp: { value: 100, max: 100 },
  stamina: { value: 100, max: 100, exhausted: false },
  energy: { value: 50, max: 100, cooldown: 0 },
  dashCost: 50,
  seeds: 0,
  seedTotal: 12,
  time: 0,
  altitude: ['', ''],
  below: '',
  belowWarn: false,
  buffs: [],
  leeches: 0,
  resting: false,
  carried: false,
  free: false,
  ...over,
});
const view = (over: Partial<HudState> = {}) => hudView(state(over), ui, config.buffs.kinds);

describe('hudView', () => {
  it('colours health by thirds: green, amber, red', () => {
    const at = (value: number) => view({ hp: { value, max: 100 } }).hp;
    expect(at(90)).toMatchObject({ color: ui.hpHigh, low: false, text: '90' });
    expect(at(50)).toMatchObject({ color: ui.hpMid, low: false });
    expect(at(20)).toMatchObject({ color: ui.hpLow, low: true });
  });

  it('never shows 0 while there is health left, nor more than the bar holds', () => {
    expect(view({ hp: { value: 0.2, max: 100 } }).hp.text).toBe('1');
    expect(view({ hp: { value: 0, max: 100 } }).hp).toMatchObject({ text: '0', share: 0 });
    expect(view({ hp: { value: 150, max: 100 } }).hp).toMatchObject({ text: '100', share: 1 });
  });

  it('shows stamina as low, spent, or free of cost', () => {
    const at = (value: number, exhausted = false, free = false) => view({ stamina: { value, max: 100, exhausted }, free }).stamina.color;
    expect(at(80)).toBe(ui.staminaHigh);
    expect(at(20)).toBe(ui.staminaLow);
    expect(at(5, true)).toBe(ui.staminaEmpty);
    expect(at(80, false, true)).toBe(ui.staminaFree);
  });

  it('lists the buffs with their time, then what holds on and where the climber rests', () => {
    const { chips } = view({ buffs: [{ id: 'longHook', seconds: 7.2, share: 0.45 }], leeches: 2, resting: true, carried: true });
    expect(chips.map((c) => c.key)).toEqual(['longHook', 'leech', 'rest']);
    expect(chips[0]).toMatchObject({ title: '磁吸長鉤  8s', share: 0.45, bad: false });
    expect(chips[1]).toMatchObject({ title: '苔蛭 ×2', bad: true });
  });

  it('says in words, not only in colour, that the hands are spent', () => {
    const spent = state({ stamina: { value: 5, max: 100, exhausted: true } });
    expect(hudView(spent, ui, config.buffs.kinds).chips[0]).toMatchObject({ title: '力氣耗盡', bad: true });
    expect(hudAlert(spent, ui)).toBe('力氣耗盡');
  });

  it('tells a screen reader about danger only while there is some', () => {
    expect(hudAlert(state(), ui)).toBe('');
    expect(hudAlert(state({ hp: { value: 10, max: 100 }, belowWarn: true, leeches: 1 }), ui)).toBe('生命偏低，被苔蛭附著，下方的危險正在逼近');
  });

  it('has an icon for every buff', () => {
    for (const id of Object.keys(config.buffs.kinds)) expect(ICONS[id as keyof typeof ICONS]).toMatch(/^M/);
  });
});

describe('theme', () => {
  it('keeps text readable on its panels, plaques and keycaps (WCAG AA)', () => {
    expect(contrast(ui.text, ui.panel)).toBeGreaterThan(4.5);
    expect(contrast(ui.muted, ui.panel)).toBeGreaterThan(4.5);
    expect(contrast(ui.accent, ui.panel)).toBeGreaterThan(4.5);
    expect(contrast(ui.ink, ui.wood)).toBeGreaterThan(4.5);
    expect(contrast(ui.keycapInk, ui.keycap)).toBeGreaterThan(4.5);
  });

  it('tells the bar colours from the empty bar', () => {
    for (const c of [ui.hpHigh, ui.hpMid, ui.hpLow, ui.staminaHigh, ui.staminaLow, ui.staminaEmpty, ui.staminaFree, ui.wind]) expect(contrast(c, ui.track)).toBeGreaterThan(3);
  });

  it('gives every font a fallback and themes the DevPanel too', () => {
    const vars = themeVars(ui);
    for (const font of [ui.headingFont, ui.bodyFont, ui.numberFont]) expect(font).toMatch(/(serif|sans-serif)$/);
    expect(vars['--tp-base-background-color']).toMatch(/^rgba\(/);
    expect(vars['--cs-panel']).toContain(String(ui.panelAlpha));
  });

  it('reads the key out of a button label', () => {
    expect(splitKey('再爬一次 (R)')).toEqual({ text: '再爬一次', key: 'R' });
    expect(splitKey('關閉')).toEqual({ text: '關閉', key: null });
  });
});
