/**
 * Results screen shown on reaching the summit (DOM, styled from render.config.json
 * `results`): the climb time, wind seeds, unlocked abilities and this tree's best time
 * this session, with "climb again" (R / Enter) and "new tree" (N). summarizeRun is the
 * pure part that decides what it says.
 */
import type { RenderConfig } from '../config';
import { formatTime } from '../rendering/ProgressHud';

export interface RunResult {
  /** Classic: reached the summit (the default). Endless: fell into the clouds. */
  mode?: 'classic' | 'endless';
  /** Endless: the highest altitude reached. */
  altitude?: number;
  time: number;
  seeds: number;
  total: number;
  /** Display names of the abilities unlocked this climb. */
  abilities: string[];
  /** Best earlier time on this tree this session, or null for the first climb. */
  best: number | null;
  /** DevPanel tools helped: shown as such, never a record. */
  assisted?: boolean;
  /** Flow combo of the climb: banked total, longest chain (links) and that chain's own score. */
  flow?: { total: number; bestLinks: number; longestScore: number };
}

export interface ResultsView {
  title: string;
  rows: [label: string, value: string][];
  badges: string[];
}

export function summarizeRun(r: RunResult): ResultsView {
  if (r.mode === 'endless') return summarizeEndless(r);
  const rows: [string, string][] = [
    ['用時', formatTime(r.time)],
    ['風之種子', `${r.seeds} / ${r.total}`],
    ['解鎖能力', r.abilities.length > 0 ? r.abilities.join('、') : '—'],
  ];
  if (r.flow) {
    rows.push(['風流分數', String(Math.round(r.flow.total))]);
    rows.push(['最長連段', r.flow.bestLinks > 0 ? `${r.flow.bestLinks} 連（${Math.round(r.flow.longestScore)} 分）` : '—']);
  }
  const badges: string[] = [];
  if (r.assisted) badges.push('除錯輔助');
  else if (r.total > 0 && r.seeds >= r.total) badges.push('全收集');
  if (r.best !== null) {
    const newBest = !r.assisted && r.time < r.best;
    rows.push(['本棵樹最佳', formatTime(newBest ? r.time : r.best)]);
    if (newBest) badges.push('新紀錄');
  }
  return { title: '抵達樹冠之巔', rows, badges };
}

/** An endless run: no summit and no seed total; how high it got before the clouds. */
function summarizeEndless(r: RunResult): ResultsView {
  const rows: [string, string][] = [
    ['最高海拔', String(Math.round(r.altitude ?? 0))],
    ['用時', formatTime(r.time)],
    ['風之種子', String(r.seeds)],
    ['解鎖能力', r.abilities.length > 0 ? r.abilities.join('、') : '—'],
  ];
  if (r.flow) {
    rows.push(['風流分數', String(Math.round(r.flow.total))]);
    rows.push(['最長連段', r.flow.bestLinks > 0 ? `${r.flow.bestLinks} 連（${Math.round(r.flow.longestScore)} 分）` : '—']);
  }
  return { title: '墜入雲海', rows, badges: r.assisted ? ['除錯輔助'] : [] };
}

export class ResultsOverlay {
  private readonly root = document.createElement('div');
  private readonly panel = document.createElement('div');

  constructor(
    private readonly style: RenderConfig['results'],
    private readonly onReplay: () => void,
    private readonly onNewTree: () => void,
    /** Switch between the classic climb and endless mode (E). */
    private readonly onSwitchMode: () => void = () => {},
  ) {
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', '結算');
    this.root.style.display = 'none';
    this.root.appendChild(this.panel);
    document.body.appendChild(this.root);
  }

  get visible(): boolean {
    return this.root.style.display !== 'none';
  }

  show(result: RunResult): void {
    const s = this.style;
    const view = summarizeRun(result);
    Object.assign(this.root.style, {
      position: 'fixed', inset: '0', alignItems: 'center', justifyContent: 'center',
      background: hexAlpha(s.background, s.backdropAlpha), fontFamily: s.fontFamily, zIndex: '10',
    });
    Object.assign(this.panel.style, {
      width: `${s.width}px`, maxWidth: '90vw', padding: '28px 32px', borderRadius: `${s.radius}px`,
      background: s.panelColor, color: s.textColor, border: `2px solid ${s.accent}`, boxSizing: 'border-box',
    });
    this.panel.replaceChildren();

    const title = document.createElement('h2');
    title.textContent = view.title;
    Object.assign(title.style, { margin: '0 0 6px', fontSize: `${s.titleSize}px`, color: s.accent, fontWeight: '600' });
    this.panel.appendChild(title);

    if (view.badges.length > 0) {
      const badges = document.createElement('div');
      badges.textContent = view.badges.join(' · ');
      Object.assign(badges.style, { color: s.accent, fontSize: `${s.textSize}px`, marginBottom: '10px' });
      this.panel.appendChild(badges);
    }

    const list = document.createElement('dl');
    Object.assign(list.style, { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '8px 18px', margin: '14px 0 22px', fontSize: `${s.textSize}px` });
    for (const [label, value] of view.rows) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      dt.style.color = s.mutedColor;
      const dd = document.createElement('dd');
      dd.textContent = value;
      dd.style.margin = '0';
      list.append(dt, dd);
    }
    this.panel.appendChild(list);

    const buttons = document.createElement('div');
    Object.assign(buttons.style, { display: 'flex', gap: '12px' });
    const other = result.mode === 'endless' ? '經典模式 (E)' : '無盡模式 (E)';
    buttons.append(this.button('再爬一次 (R)', true, this.onReplay), this.button('換一棵樹 (N)', false, this.onNewTree), this.button(other, false, this.onSwitchMode));
    this.panel.appendChild(buttons);

    // display, not the hidden attribute: an inline display would override [hidden] and
    // leave an invisible overlay blocking every click.
    this.root.style.display = 'flex';
    (buttons.firstElementChild as HTMLButtonElement).focus();
  }

  hide(): void {
    this.root.style.display = 'none';
  }

  private button(label: string, primary: boolean, onClick: () => void): HTMLButtonElement {
    const s = this.style;
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    Object.assign(b.style, {
      flex: '1', padding: '10px 14px', borderRadius: '10px', cursor: 'pointer', fontSize: `${s.textSize}px`, fontFamily: s.fontFamily,
      border: `2px solid ${s.accent}`, background: primary ? s.accent : 'transparent', color: primary ? s.panelColor : s.textColor,
    });
    b.addEventListener('click', onClick);
    return b;
  }
}

/** #rrggbb plus alpha as an rgba() string. */
function hexAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.replace('#', ''), 16) || 0;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
