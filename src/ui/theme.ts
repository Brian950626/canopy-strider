/**
 * The look of everything that is DOM (render.config.json `ui`): HUD panel, buttons, keycaps,
 * results page and the DevPanel, as pages of a forest explorer's journal. Deep forest shade
 * panels, wooden plaques, cream keycaps; heavy book type for headings, a plain font for small
 * words, and sturdy figures that are all equally wide and high, so that a running number never
 * moves its neighbours. The texts on the canvas take the same fonts and colours.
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
    '--cs-heading-weight': String(u.headingWeight),
    '--cs-body': u.bodyFont,
    '--cs-number': u.numberFont,
    '--cs-panel': rgba(u.panel, u.panelAlpha),
    '--cs-page': rgba(u.panel, 0.95),
    '--cs-edge': rgba(u.edge, u.edgeAlpha),
    '--cs-rule': rgba(u.accent, 0.28),
    '--cs-text': u.text,
    '--cs-muted': u.muted,
    '--cs-accent': u.accent,
    '--cs-gold': u.gold,
    '--cs-mint': u.mint,
    '--cs-ember': u.ember,
    '--cs-gain': u.hpHigh,
    '--cs-gain-time': `${u.gainTime}s`,
    '--cs-wood': u.wood,
    '--cs-wood-light': u.woodLight,
    '--cs-wood-dark': u.woodDark,
    '--cs-ink': u.ink,
    '--cs-keycap': u.keycap,
    '--cs-keycap-ink': u.keycapInk,
    '--cs-track': rgba(u.track, 0.72),
    '--cs-shade': u.track,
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
    '--cs-number-size': px(u.numberSize),
    '--cs-hints-bottom': px(u.hintsBottom),
    // Tweakpane reads these (its own theming hooks).
    '--tp-base-font-family': u.bodyFont,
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
html { font-family: var(--cs-body); color: var(--cs-text); background: var(--cs-shade); scrollbar-color: var(--cs-wood-light) transparent; }
.cs-num, .cs-of { font-family: var(--cs-number); font-variant-numeric: tabular-nums lining-nums; font-feature-settings: "tnum" 1, "lnum" 1; font-weight: 700; }
.cs-of { font-size: 0.76em; font-weight: 600; color: var(--cs-muted); }
.tp-dfwv, .tp-rotv { font-variant-numeric: tabular-nums; }
.tp-dfwv { scrollbar-width: thin; scrollbar-color: var(--cs-wood-light) var(--cs-track); border-radius: 6px; }
.tp-dfwv select, .tp-dfwv option { font-family: var(--cs-body); }
.tp-dfwv option { color: var(--cs-text); background: var(--cs-page); }
.cs-hud, .cs-chips, .cs-hints { position: fixed; z-index: 5; pointer-events: none; box-sizing: border-box; color: var(--cs-text); font-family: var(--cs-body); font-size: var(--cs-size); line-height: 1.35; }
.cs-hud { left: var(--cs-left); top: var(--cs-top); width: var(--cs-width); max-width: calc(100vw - 2 * var(--cs-left)); padding: var(--cs-padding); display: grid; gap: var(--cs-gap);
  background: var(--cs-panel); border: 1px solid var(--cs-edge); border-radius: var(--cs-radius); box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 240, 205, 0.07); }
.cs-meter { display: grid; grid-template-columns: 17px 1fr calc(var(--cs-number-size) * 3.7); align-items: center; gap: 8px; line-height: 1.1; color: var(--c); }
.cs-meter > * { grid-row: 1; }
.cs-meter svg { width: 17px; height: 17px; display: block; }
.cs-value { grid-column: 3; text-align: right; white-space: nowrap; font-size: var(--cs-number-size); color: var(--cs-text); }
.cs-value .cs-of { font-size: 0.7em; }
.cs-low .cs-value .cs-num { color: var(--c); }
/* No height of its own: what comes up over the bar must not push the lines below it down. */
.cs-gain { grid-column: 2; z-index: 1; justify-self: end; height: 0; line-height: 0; margin-right: 6px; font-size: calc(var(--cs-number-size) + 2px); color: var(--cs-text); text-shadow: 0 1px 2px #000, 0 0 5px #000, 0 0 9px var(--cs-gain); opacity: 0; }
.cs-gained .cs-gain { animation: cs-rise var(--cs-gain-time) ease-out both; }
.cs-track { grid-column: 2; position: relative; height: var(--cs-bar); border-radius: calc(var(--cs-bar) / 2); background: var(--cs-track); overflow: hidden; box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.6); }
.cs-track i { position: absolute; inset: 0; transform-origin: 0 50%; border-radius: inherit; }
.cs-ghost { background: var(--cs-text); opacity: 0.55; }
.cs-fill { background: linear-gradient(rgba(255, 255, 255, 0.32), rgba(255, 255, 255, 0) 45%, rgba(0, 0, 0, 0.22)), var(--c); }
.cs-ticks { background: repeating-linear-gradient(90deg, transparent 0 calc(var(--step) - 2px), var(--cs-panel) calc(var(--step) - 2px) var(--step)); }
.cs-low .cs-fill { animation: cs-pulse 0.7s ease-in-out infinite alternate; }
.cs-flash .cs-track { box-shadow: 0 0 0 2px var(--cs-warn); }
.cs-gained .cs-track { box-shadow: 0 0 0 2px var(--cs-gain), 0 0 12px var(--cs-gain); }
.cs-rows { display: grid; gap: 2px; padding-top: calc(var(--cs-gap) - 1px); border-top: 1px solid var(--cs-rule); }
.cs-row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; white-space: nowrap; font-size: 13px; color: var(--cs-muted); }
.cs-row .cs-num { font-size: var(--cs-number-size); color: var(--cs-text); }
/* Places are kept for figures yet to come (ch: one figure), so that no word moves when a value gains one. */
.cs-altitude .cs-num:last-child, .cs-clock .cs-num, .cs-below .cs-num { display: inline-block; min-width: 5ch; text-align: right; }
.cs-altitude > :first-child .cs-num, .cs-clock > :first-child .cs-num { min-width: 6.2ch; }
.cs-altitude > :first-child .cs-num { color: var(--cs-gold); }
.cs-altitude > :last-child .cs-num { font-size: 1.1em; }
.cs-clock > :last-child .cs-num { min-width: 2ch; color: var(--cs-mint); }
.cs-row.cs-warn, .cs-row.cs-warn .cs-num { color: var(--cs-warn); }
.cs-chips { left: calc(var(--cs-left) + 40px); display: grid; gap: 6px; justify-items: start; }
.cs-chip { display: flex; align-items: center; gap: 8px; padding: 4px 12px 4px 4px; border-radius: 18px; background: var(--cs-panel); border: 1px solid var(--cs-edge); font-size: var(--cs-small); }
.cs-chip > span:first-child { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; color: var(--c); background: radial-gradient(closest-side, var(--cs-panel) 78%, transparent 80%), conic-gradient(var(--c) calc(var(--share) * 360deg), rgba(255, 255, 255, 0.14) 0); }
.cs-chip svg { width: 14px; height: 14px; }
.cs-chip strong { display: block; font-weight: 600; }
.cs-chip .cs-num { display: inline-block; min-width: 1.1em; text-align: right; font-size: 1.14em; line-height: 1; }
.cs-chip small { display: block; font-size: 11px; color: var(--cs-muted); }
.cs-chip.cs-bad strong { color: var(--cs-warn); }
.cs-hints { left: 50%; bottom: var(--cs-hints-bottom); transform: translateX(-50%); display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 16px; width: max-content; max-width: calc(100vw - 180px); padding: 8px 16px; border-radius: 999px; background: var(--cs-panel); border: 1px solid var(--cs-edge); font-size: var(--cs-small); }
.cs-over .cs-hints { visibility: hidden; }
.cs-hints span { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.cs-key { display: inline-block; min-width: 1.5em; padding: 1px 6px 2px; box-sizing: border-box; text-align: center; border-radius: 5px; font: 700 0.84em/1.4 var(--cs-body); letter-spacing: 0; color: var(--cs-keycap-ink); background: linear-gradient(#fffaf0, var(--cs-keycap)); border: 1px solid var(--cs-wood-dark); box-shadow: 0 2px 0 var(--cs-wood-dark); }
.cs-plaque { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 8px 14px; cursor: pointer; white-space: nowrap; font: var(--cs-heading-weight) 16px/1.2 var(--cs-heading); letter-spacing: 0.05em; color: var(--cs-ink); text-shadow: 0 1px 1px rgba(0, 0, 0, 0.55);
  border: 1px solid var(--cs-wood-dark); border-radius: 9px; background: repeating-linear-gradient(178deg, rgba(0, 0, 0, 0.09) 0 1px, transparent 1px 7px), linear-gradient(var(--cs-wood), color-mix(in srgb, var(--cs-wood), var(--cs-wood-dark) 55%));
  box-shadow: inset 0 1px 0 rgba(255, 236, 200, 0.35), inset 0 0 0 2px rgba(255, 220, 160, 0.08), 0 3px 0 var(--cs-wood-dark), 0 6px 12px rgba(0, 0, 0, 0.35); transition: filter 0.12s, transform 0.08s; }
.cs-plaque .cs-key { text-shadow: none; }
.cs-plaque:hover { filter: brightness(1.14); }
.cs-plaque:active { transform: translateY(2px); box-shadow: inset 0 1px 0 rgba(255, 236, 200, 0.25), 0 1px 0 var(--cs-wood-dark); }
.cs-plaque.cs-main { background: repeating-linear-gradient(178deg, rgba(0, 0, 0, 0.07) 0 1px, transparent 1px 7px), linear-gradient(var(--cs-wood-light), var(--cs-wood)); }
.cs-plaque:focus-visible, .cs-badge:focus-visible { outline: 3px solid var(--cs-accent); outline-offset: 2px; }
.cs-badge { position: fixed; z-index: 5; box-sizing: border-box; display: grid; place-items: center; padding: 0; cursor: pointer; color: var(--cs-ink); border: 0 solid var(--cs-wood-light); background: radial-gradient(circle at 35% 28%, var(--cs-wood), var(--cs-wood-dark)); box-shadow: inset 0 2px 2px rgba(255, 236, 200, 0.35), 0 3px 0 var(--cs-wood-dark), 0 5px 10px rgba(0, 0, 0, 0.35); }
.cs-badge:hover { filter: brightness(1.14); }
.cs-results { position: fixed; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: 24px; box-sizing: border-box; animation: cs-appear 0.25s ease-out both; }
.cs-results:focus { outline: none; }
.cs-results::before { content: ''; position: absolute; inset: 0; background: var(--cs-shade); opacity: var(--cs-dim); }
.cs-results.cs-summit { align-items: flex-end; animation: cs-appear 0.7s ease-out var(--cs-delay) both; }
/* The crown stays in full light: the shade only gathers behind the page. */
.cs-results.cs-summit::before { background: linear-gradient(transparent 30%, var(--cs-shade)); }
.cs-page { position: relative; box-sizing: border-box; width: var(--cs-page-width, 560px); max-width: 100%; max-height: 100%; overflow: auto; padding: 22px 30px 28px; border-radius: var(--cs-page-radius, 14px); color: var(--cs-text); background: var(--cs-page); border: 2px solid var(--cs-wood); box-shadow: inset 0 0 0 1px var(--cs-wood-light), 0 18px 48px rgba(0, 0, 0, 0.55); font-size: var(--cs-page-text, 16px); line-height: 1.45; }
.cs-eyebrow { display: flex; justify-content: space-between; gap: 12px; white-space: nowrap; font: var(--cs-heading-weight) var(--cs-page-label, 13px)/1.6 var(--cs-heading); letter-spacing: 0.2em; color: var(--cs-accent); }
.cs-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 16px; }
.cs-title { margin: 0; font: var(--cs-heading-weight) var(--cs-page-title, 42px)/1.3 var(--cs-heading); letter-spacing: 0.06em; color: var(--cs-gold); text-shadow: 0 2px 0 rgba(0, 0, 0, 0.45); }
.cs-title.cs-loss { color: var(--cs-ember); }
.cs-stamps { display: flex; gap: 8px; }
.cs-stamp { padding: 2px 9px 3px; border: 2px solid var(--cs-accent); border-radius: 5px; transform: rotate(-3deg); font: var(--cs-heading-weight) 14px/1.4 var(--cs-heading); letter-spacing: 0.12em; color: var(--cs-accent); }
.cs-stamp.cs-dull { color: var(--cs-muted); border-color: var(--cs-muted); }
.cs-page dl, .cs-page dd { margin: 0; }
.cs-page dt { font-size: var(--cs-page-label, 13px); letter-spacing: 0.08em; color: var(--cs-muted); }
.cs-figures { display: grid; grid-template-columns: repeat(3, auto); justify-content: space-between; gap: 8px 24px; padding: 11px 0 12px; border-top: 1px solid var(--cs-rule); border-bottom: 1px solid var(--cs-rule); }
.cs-page .cs-figures { margin: 10px 0 12px; }
.cs-figures dd { line-height: 1.2; }
.cs-figures .cs-num { font-size: var(--cs-page-figure, 30px); }
.cs-figures .cs-of { font-size: calc(var(--cs-page-figure, 30px) * 0.56); }
.cs-figures > :first-child .cs-num { color: var(--cs-gold); }
.cs-lines { display: grid; grid-template-columns: 1fr auto auto; row-gap: 5px; align-items: baseline; }
.cs-lines > div { display: contents; }
.cs-lines dt { grid-column: 1; display: flex; align-items: baseline; gap: 10px; white-space: nowrap; }
.cs-lines dt::after { content: ''; flex: 1; min-width: 18px; margin-right: 10px; border-bottom: 2px dotted var(--cs-rule); }
.cs-lines dd { grid-column: 2; text-align: right; }
.cs-lines .cs-note { grid-column: 3; padding-left: 14px; text-align: left; }
.cs-lines .cs-num { font-size: 1.1em; }
.cs-page .cs-note, .cs-page .cs-note .cs-num { font-size: var(--cs-page-label, 13px); color: var(--cs-muted); }
.cs-page .cs-note.cs-new, .cs-page .cs-note.cs-new .cs-num { color: var(--cs-gold); }
.cs-actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-top: 20px; }
.cs-actions .cs-wide { grid-column: 1 / -1; }
/* Touch mode (TouchLayer): nothing here is text to select, and key caps are of no use to a finger. */
.cs-touch { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
.cs-touch .cs-hints, .cs-touch .cs-plaque .cs-key { display: none; }
/* The debug panel's fields still take text. */
.cs-touch input { -webkit-user-select: text; user-select: text; }
/* Two invisible boxes, as large as what a notch, round corners and system bars take from the left and top, and from the right and bottom. */
.cs-safe { position: fixed; left: 0; top: 0; width: env(safe-area-inset-left, 0px); height: env(safe-area-inset-top, 0px); visibility: hidden; pointer-events: none; }
.cs-safe-end { width: env(safe-area-inset-right, 0px); height: env(safe-area-inset-bottom, 0px); }
.cs-pads { position: fixed; inset: 0; z-index: 6; pointer-events: none; color: var(--cs-text); font-family: var(--cs-body); }
.cs-stick, .cs-pad { position: absolute; box-sizing: border-box; border-radius: 50%; border: 2px solid var(--cs-edge); background: var(--cs-panel); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35); touch-action: none; }
.cs-stick { opacity: var(--cs-touch-stick); }
.cs-stick svg { position: absolute; inset: 0; opacity: 0.55; }
.cs-knob { position: absolute; left: 50%; top: 50%; width: var(--cs-touch-knob); height: var(--cs-touch-knob); margin: calc(var(--cs-touch-knob) / -2) 0 0 calc(var(--cs-touch-knob) / -2); border-radius: 50%; background: radial-gradient(circle at 35% 28%, var(--cs-wood-light), var(--cs-wood-dark)); box-shadow: inset 0 2px 2px rgba(255, 236, 200, 0.4), 0 2px 6px rgba(0, 0, 0, 0.45); }
.cs-pad { pointer-events: auto; opacity: var(--cs-touch-alpha); display: grid; place-content: center; justify-items: center; gap: 2px; font-size: var(--cs-touch-label); line-height: 1.1; letter-spacing: 0.08em; text-indent: 0.08em; font-weight: 600; text-shadow: 0 1px 2px var(--cs-shade); }
.cs-pad svg { display: block; width: calc(var(--d) * var(--cs-touch-icon)); height: calc(var(--d) * var(--cs-touch-icon)); filter: drop-shadow(0 1px 2px var(--cs-shade)); }
.cs-pad-vine { border-color: var(--cs-mint); }
.cs-stick.cs-held, .cs-pad.cs-held { opacity: var(--cs-touch-held); border-color: var(--cs-accent); }
.cs-pad.cs-held { color: var(--cs-gold); transform: scale(0.94); }
.cs-pause { position: absolute; z-index: 0; pointer-events: auto; touch-action: none; border-width: 2px; border-radius: 50%; }
.cs-pause svg { width: 45%; height: 45%; }
.cs-tip { position: absolute; box-sizing: border-box; width: fit-content; margin: 0 auto; padding: 8px 14px; border-radius: 12px; text-align: center; text-wrap: balance; font-size: var(--cs-size); line-height: 1.45; background: var(--cs-panel); border: 1px solid var(--cs-edge); }
/* The pages on a small screen: as large as the safe area, their buttons always in reach of a thumb. */
.cs-touch .cs-results { padding: max(10px, env(safe-area-inset-top, 0px)) max(10px, env(safe-area-inset-right, 0px)) max(10px, env(safe-area-inset-bottom, 0px)) max(10px, env(safe-area-inset-left, 0px)); }
.cs-touch .cs-page { touch-action: pan-y; overscroll-behavior: contain; padding: min(22px, 4vmin) min(30px, 5vmin) 1px; }
.cs-touch .cs-title { font-size: min(var(--cs-page-title, 42px), 8.4vmin); }
.cs-touch .cs-figures { gap: 8px min(24px, 4vmin); }
.cs-touch .cs-figures .cs-num { font-size: min(var(--cs-page-figure, 30px), 6.2vmin); }
.cs-touch .cs-actions { position: sticky; bottom: 1px; margin-top: 8px; padding: 10px 0 min(24px, 4vmin); background: var(--cs-page); animation: cs-guard var(--cs-touch-guard) linear backwards; }
.cs-touch .cs-summit .cs-actions { animation-delay: var(--cs-delay); }
.cs-guide { display: grid; gap: 7px; padding: 11px 0 12px; border-top: 1px solid var(--cs-rule); border-bottom: 1px solid var(--cs-rule); }
.cs-page .cs-guide { margin: 8px 0 0; }
.cs-guide > div { display: grid; grid-template-columns: auto 1fr; gap: 14px; }
.cs-page .cs-guide dt { display: flex; align-items: center; gap: 8px; height: 1.45em; font-size: inherit; letter-spacing: 0; white-space: nowrap; color: var(--cs-accent); }
.cs-guide svg { flex: none; width: 1.15em; height: 1.15em; }
.cs-start-error { position: fixed; z-index: 30; left: 50%; top: 50%; transform: translate(-50%, -50%); max-width: calc(100vw - 32px); }
.cs-sr { position: fixed; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.cs-hurt { position: fixed; inset: 0; z-index: 4; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, transparent 55%, var(--cs-hurt)); }
@keyframes cs-pulse { to { filter: brightness(1.45); } }
@keyframes cs-rise { 0% { opacity: 0; transform: translateY(7px); } 12%, 70% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(-9px); } }
@keyframes cs-appear { from { opacity: 0; pointer-events: none; } }
/* A thumb still busy with the climb must not press what comes up under it. */
@keyframes cs-guard { from { opacity: 0.3; pointer-events: none; } to { opacity: 1; pointer-events: none; } }
@media (prefers-reduced-motion: reduce) { .cs-low .cs-fill, .cs-results, .cs-results.cs-summit { animation: none; } .cs-touch .cs-summit .cs-actions { animation-delay: 0s; } .cs-gained .cs-gain { animation: none; opacity: 1; } .cs-plaque { transition: none; } }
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
