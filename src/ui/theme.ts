/**
 * The look of everything that is DOM (render.config.json `ui`): HUD panel, buttons, keycaps,
 * results screen and the DevPanel. Deep forest shade panels, wooden plaques, cream keycaps;
 * a brush-like heading font, a plain body font and lining, equal-width figures.
 * Fonts are the player's own (no download), each with fallbacks.
 *
 * themeVars turns the config into CSS variables; the rules below only use those.
 */
import type { UiConfig } from '../config';
import { lerpColor, parseHex } from '../core/Color';
import { clamp } from '../core/MathUtils';

/** '#rrggbb' and an opacity as rgba(). */
export function rgba(hex: string, alpha: number): string {
  const n = parseHex(hex);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${clamp(alpha, 0, 1)})`;
}

const mix = (a: string, b: string, t: number): string => `#${lerpColor(parseHex(a), parseHex(b), t).toString(16).padStart(6, '0')}`;

export function themeVars(u: UiConfig): Record<string, string> {
  const px = (v: number) => `${v}px`;
  const field = mix(u.panel, u.woodLight, 0.22);
  return {
    '--cs-heading': u.headingFont,
    '--cs-body': u.bodyFont,
    '--cs-number': u.numberFont,
    '--cs-panel': rgba(u.panel, u.panelAlpha),
    '--cs-edge': rgba(u.edge, u.edgeAlpha),
    '--cs-text': u.text,
    '--cs-muted': u.muted,
    '--cs-accent': u.accent,
    '--cs-wood': u.wood,
    '--cs-wood-light': u.woodLight,
    '--cs-wood-dark': u.woodDark,
    '--cs-ink': u.ink,
    '--cs-keycap': u.keycap,
    '--cs-keycap-ink': u.keycapInk,
    '--cs-track': rgba(u.track, 0.72),
    '--cs-warn': u.hpLow,
    '--cs-hurt': u.hurtEdge,
    '--cs-left': px(u.left),
    '--cs-top': px(u.top),
    '--cs-width': px(u.width),
    '--cs-padding': px(u.padding),
    '--cs-radius': px(u.radius),
    '--cs-bar': px(u.barHeight),
    '--cs-gap': px(u.barGap),
    '--cs-size': px(u.fontSize),
    '--cs-small': px(u.smallSize),
    '--cs-hints-bottom': px(u.hintsBottom),
    // Tweakpane reads these (its own theming hooks).
    '--tp-base-font-family': u.numberFont,
    '--tp-base-background-color': rgba(u.panel, 0.94),
    '--tp-base-shadow-color': 'rgba(0, 0, 0, 0.45)',
    '--tp-button-background-color': u.wood,
    '--tp-button-background-color-hover': mix(u.wood, u.woodLight, 0.5),
    '--tp-button-background-color-focus': mix(u.wood, u.woodLight, 0.7),
    '--tp-button-background-color-active': u.woodLight,
    '--tp-button-foreground-color': u.ink,
    '--tp-container-background-color': rgba(u.woodLight, 0.16),
    '--tp-container-background-color-hover': rgba(u.woodLight, 0.24),
    '--tp-container-background-color-focus': rgba(u.woodLight, 0.3),
    '--tp-container-background-color-active': rgba(u.woodLight, 0.36),
    '--tp-container-foreground-color': u.accent,
    '--tp-groove-foreground-color': rgba(u.track, 0.6),
    '--tp-input-background-color': field,
    '--tp-input-background-color-hover': mix(field, u.woodLight, 0.15),
    '--tp-input-background-color-focus': mix(field, u.woodLight, 0.3),
    '--tp-input-background-color-active': mix(field, u.woodLight, 0.4),
    '--tp-input-foreground-color': u.text,
    '--tp-label-foreground-color': u.muted,
    '--tp-monitor-background-color': rgba(u.track, 0.7),
    '--tp-monitor-foreground-color': u.staminaHigh,
  };
}

const CSS = `
.cs-num { font-family: var(--cs-number); font-variant-numeric: tabular-nums lining-nums; font-feature-settings: "tnum" 1, "lnum" 1; }
.tp-dfwv, .tp-rotv { font-variant-numeric: tabular-nums; }
.cs-hud, .cs-chips, .cs-hints { position: fixed; z-index: 5; pointer-events: none; box-sizing: border-box; color: var(--cs-text); font-family: var(--cs-body); font-size: var(--cs-size); line-height: 1.35; }
.cs-hud { left: var(--cs-left); top: var(--cs-top); width: var(--cs-width); max-width: calc(100vw - 2 * var(--cs-left)); padding: var(--cs-padding); display: grid; gap: var(--cs-gap);
  background: var(--cs-panel); border: 1px solid var(--cs-edge); border-radius: var(--cs-radius); box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 240, 205, 0.07); }
.cs-meter { display: grid; grid-template-columns: 16px 1fr 2.6em; align-items: center; gap: 8px; color: var(--c); }
.cs-meter svg { width: 16px; height: 16px; display: block; }
.cs-meter b { font-weight: 600; text-align: right; color: var(--cs-text); }
.cs-track { position: relative; height: var(--cs-bar); border-radius: calc(var(--cs-bar) / 2); background: var(--cs-track); overflow: hidden; box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.6); }
.cs-track i { position: absolute; inset: 0; transform-origin: 0 50%; border-radius: inherit; }
.cs-ghost { background: var(--cs-text); opacity: 0.55; }
.cs-fill { background: linear-gradient(rgba(255, 255, 255, 0.32), rgba(255, 255, 255, 0) 45%, rgba(0, 0, 0, 0.22)), var(--c); }
.cs-ticks { background: repeating-linear-gradient(90deg, transparent 0 calc(var(--step) - 2px), var(--cs-panel) calc(var(--step) - 2px) var(--step)); }
.cs-low .cs-fill { animation: cs-pulse 0.7s ease-in-out infinite alternate; }
.cs-flash .cs-track { box-shadow: 0 0 0 2px var(--cs-warn); }
.cs-row { display: flex; justify-content: space-between; gap: 12px; color: var(--cs-muted); }
.cs-row b { color: var(--cs-text); font-weight: 600; }
.cs-row.cs-warn, .cs-row.cs-warn b { color: var(--cs-warn); }
.cs-chips { left: calc(var(--cs-left) + 40px); display: grid; gap: 6px; justify-items: start; }
.cs-chip { display: flex; align-items: center; gap: 8px; padding: 4px 12px 4px 4px; border-radius: 18px; background: var(--cs-panel); border: 1px solid var(--cs-edge); font-size: var(--cs-small); }
.cs-chip > span:first-child { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; color: var(--c); background: radial-gradient(closest-side, var(--cs-panel) 78%, transparent 80%), conic-gradient(var(--c) calc(var(--share) * 360deg), rgba(255, 255, 255, 0.14) 0); }
.cs-chip svg { width: 14px; height: 14px; }
.cs-chip strong { display: block; font-weight: 600; }
.cs-chip small { display: block; font-size: 11px; color: var(--cs-muted); }
.cs-chip.cs-bad strong { color: var(--cs-warn); }
.cs-hints { left: 50%; bottom: var(--cs-hints-bottom); transform: translateX(-50%); display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 16px; width: max-content; max-width: calc(100vw - 180px); padding: 8px 16px; border-radius: 999px; background: var(--cs-panel); border: 1px solid var(--cs-edge); font-size: var(--cs-small); }
.cs-hints span { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.cs-key { display: inline-block; min-width: 1.5em; padding: 1px 6px 2px; box-sizing: border-box; text-align: center; border-radius: 5px; font: 600 0.86em/1.35 var(--cs-number); color: var(--cs-keycap-ink); background: linear-gradient(#fffaf0, var(--cs-keycap)); border: 1px solid var(--cs-wood-dark); box-shadow: 0 2px 0 var(--cs-wood-dark); }
.cs-plaque { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 8px 14px; cursor: pointer; white-space: nowrap; font-family: var(--cs-body); font-weight: 600; color: var(--cs-ink); text-shadow: 0 1px 1px rgba(0, 0, 0, 0.55);
  border: 1px solid var(--cs-wood-dark); border-radius: 9px; background: repeating-linear-gradient(178deg, rgba(0, 0, 0, 0.09) 0 1px, transparent 1px 7px), linear-gradient(var(--cs-wood), color-mix(in srgb, var(--cs-wood), var(--cs-wood-dark) 55%));
  box-shadow: inset 0 1px 0 rgba(255, 236, 200, 0.35), inset 0 0 0 2px rgba(255, 220, 160, 0.08), 0 3px 0 var(--cs-wood-dark), 0 6px 12px rgba(0, 0, 0, 0.35); transition: filter 0.12s, transform 0.08s; }
.cs-plaque .cs-key { text-shadow: none; }
.cs-plaque:hover { filter: brightness(1.14); }
.cs-plaque:active { transform: translateY(2px); box-shadow: inset 0 1px 0 rgba(255, 236, 200, 0.25), 0 1px 0 var(--cs-wood-dark); }
.cs-plaque.cs-main { background: repeating-linear-gradient(178deg, rgba(0, 0, 0, 0.07) 0 1px, transparent 1px 7px), linear-gradient(var(--cs-wood-light), var(--cs-wood)); }
.cs-plaque:focus-visible, .cs-badge:focus-visible { outline: 3px solid var(--cs-accent); outline-offset: 2px; }
.cs-badge { box-shadow: inset 0 2px 2px rgba(255, 236, 200, 0.35), 0 3px 0 var(--cs-wood-dark), 0 5px 10px rgba(0, 0, 0, 0.35); }
.cs-sr { position: fixed; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.cs-hurt { position: fixed; inset: 0; z-index: 4; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, transparent 55%, var(--cs-hurt)); }
@keyframes cs-pulse { to { filter: brightness(1.45); } }
@media (prefers-reduced-motion: reduce) { .cs-low .cs-fill { animation: none; } .cs-plaque { transition: none; } }
@media (max-width: 900px), (max-height: 520px) { .cs-hints { display: none; } }
`;

/** Put the theme on the page, or bring it up to date after a DevPanel edit. */
export function applyTheme(u: UiConfig): void {
  const id = 'cs-theme';
  if (!document.getElementById(id)) {
    const style = document.createElement('style');
    style.id = id;
    style.textContent = CSS;
    document.head.append(style);
  }
  for (const [name, value] of Object.entries(themeVars(u))) document.documentElement.style.setProperty(name, value);
}

/** 'Climb again (R)' as its text and its key; no key without the brackets. */
export function splitKey(label: string): { text: string; key: string | null } {
  const m = /^(.*\S)\s*\(([^()]+)\)$/.exec(label);
  return m ? { text: m[1]!, key: m[2]! } : { text: label, key: null };
}

export function keycap(key: string): HTMLElement {
  const k = document.createElement('kbd');
  k.className = 'cs-key';
  k.textContent = key;
  return k;
}
