/**
 * Results screen shown on reaching the summit (DOM, styled from render.config.json
 * `results`): the climb time, wind seeds, unlocked abilities and this tree's best time
 * this session, with "climb again" (R / Enter) and "new tree" (N). After an endless run: the
 * height reached, each value beside its saved record, and the mist tide switch (T) for the next
 * run. A classic climb that ended early shows how far it got. summarizeRun is the pure part.
 */
import type { RenderConfig } from '../config';
import type { DefeatCause } from '../core/GameEvents';
import { formatTime } from '../rendering/ProgressHud';
import { compareRun, recordOf, type EndlessRecord } from '../world/EndlessRecords';
import { keycap, splitKey } from './theme';

export interface RunResult {
  /** Classic: reached the summit (the default). Endless: fell into the clouds. */
  mode?: 'classic' | 'endless';
  /** The highest altitude reached (endless, or a classic climb that ended early). */
  altitude?: number;
  /** Classic: how high the summit is. */
  summit?: number;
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
  /** What ended the run early; endless: the clouds by default. */
  cause?: DefeatCause;
  /** Endless: the run's challenge and that board's records before this run (null: none yet). */
  record?: { tide: boolean; previous: EndlessRecord | null };
}

export interface ResultsView {
  title: string;
  rows: [label: string, value: string][];
  badges: string[];
}

const DEFEAT: Record<DefeatCause, string> = { clouds: '墜入雲海', tide: '沒入山嵐', miasma: '沒入瘴氣', hp: '傷重力竭' };

export function summarizeRun(r: RunResult): ResultsView {
  if (r.mode === 'endless') return summarizeEndless(r);
  const rows: [string, string][] = [
    ['用時', formatTime(r.time)],
    ['風之種子', `${r.seeds} / ${r.total}`],
    ['解鎖能力', r.abilities.length > 0 ? r.abilities.join('、') : '—'],
  ];
  if (r.cause) {
    const height = String(Math.round(r.altitude ?? 0));
    rows.unshift(['最高海拔', r.summit === undefined ? height : `${height} / ${Math.round(r.summit)}`]);
  }
  if (r.flow) {
    rows.push(['風流分數', String(Math.round(r.flow.total))]);
    rows.push(['最長連段', r.flow.bestLinks > 0 ? `${r.flow.bestLinks} 連（${Math.round(r.flow.longestScore)} 分）` : '—']);
  }
  const badges: string[] = [];
  if (r.assisted) badges.push('除錯輔助');
  else if (r.total > 0 && r.seeds >= r.total) badges.push('全收集');
  if (r.best !== null) {
    const newBest = !r.assisted && !r.cause && r.time < r.best;
    rows.push(['本棵樹最佳', formatTime(newBest ? r.time : r.best)]);
    if (newBest) badges.push('新紀錄');
  }
  return { title: r.cause ? DEFEAT[r.cause] : '抵達樹冠之巔', rows, badges };
}

/** An endless run: no summit and no seed total; how high it got, against the saved records. */
function summarizeEndless(r: RunResult): ResultsView {
  const flow = r.flow ?? { total: 0, bestLinks: 0, longestScore: 0 };
  const run = recordOf(r.altitude ?? 0, flow);
  const previous = r.record?.previous ?? null;
  const beat = compareRun(run, previous);
  /** The value, then the record it beat or fell short of. */
  const versus = (value: string, isRecord: boolean, old: string | null) => {
    if (old === null) return value;
    return isRecord && !r.assisted ? `${value} · 新紀錄（原 ${old}）` : `${value} · 紀錄 ${old}`;
  };
  const chain = (links: number, score: number) => (links > 0 ? `${links} 連（${score} 分）` : '—');

  const rows: [string, string][] = [['最高海拔', versus(String(run.altitude), beat.altitude, previous && String(previous.altitude))]];
  if (r.record) rows.push(['挑戰', r.record.tide ? '山嵐潮汐' : '純攀升']);
  rows.push(
    ['用時', formatTime(r.time)],
    ['風之種子', String(r.seeds)],
    ['解鎖能力', r.abilities.length > 0 ? r.abilities.join('、') : '—'],
  );
  if (r.flow) {
    rows.push(['風流分數', versus(String(run.flow), beat.flow, previous && String(previous.flow))]);
    const oldChain = previous && (previous.links > 0 || run.links > 0) ? chain(previous.links, previous.chainScore) : null;
    rows.push(['最長連段', versus(chain(run.links, run.chainScore), beat.chain, oldChain)]);
  }

  const badges: string[] = [];
  if (r.assisted) badges.push('除錯輔助');
  else if (r.record && beat.first && run.altitude > 0) badges.push('首次紀錄');
  else if (beat.altitude || beat.chain || beat.flow) badges.push('新紀錄');
  return { title: DEFEAT[r.cause ?? 'clouds'], rows, badges };
}

/** The mist tide switch: what the next endless run will have. */
export function tideButtonLabel(on: boolean): string {
  return `山嵐潮汐：${on ? '開' : '關'} (T)`;
}

export class ResultsOverlay {
  private readonly root = document.createElement('div');
  private readonly panel = document.createElement('div');
  /** The mist tide switch, on an endless run's results only. */
  private tideButton: HTMLButtonElement | null = null;

  constructor(
    private readonly style: RenderConfig['results'],
    private readonly onReplay: () => void,
    private readonly onNewTree: () => void,
    /** Switch between the classic climb and endless mode (E). */
    private readonly onSwitchMode: () => void = () => {},
    /** Turn the mist tide on or off for the next endless run (T). */
    private readonly onToggleTide: () => void = () => {},
  ) {
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', '結算');
    // Tab goes round the buttons here and never to what is behind.
    this.root.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const buttons = [...this.panel.querySelectorAll('button')];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(at + (e.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
      e.preventDefault();
    });
    this.root.style.display = 'none';
    this.root.appendChild(this.panel);
    document.body.appendChild(this.root);
  }

  get visible(): boolean {
    return this.root.style.display !== 'none';
  }

  /** Whether T has a switch to work on now. */
  get offersTide(): boolean {
    return this.visible && this.tideButton !== null;
  }

  /** Show the tide choice for the next run. */
  setTide(on: boolean): void {
    if (!this.tideButton) return;
    label(this.tideButton, tideButtonLabel(on));
    this.tideButton.setAttribute('aria-pressed', String(on));
  }

  /** `tide`: the choice for the next endless run. */
  show(result: RunResult, tide = false): void {
    const s = this.style;
    const view = summarizeRun(result);
    Object.assign(this.root.style, {
      position: 'fixed', inset: '0', alignItems: 'center', justifyContent: 'center',
      background: hexAlpha(s.background, s.backdropAlpha), fontFamily: s.fontFamily, zIndex: '10',
    });
    Object.assign(this.panel.style, {
      width: `${s.width}px`, maxWidth: '90vw', padding: '28px 32px', borderRadius: `${s.radius}px`,
      background: hexAlpha(s.panelColor, 0.94), color: s.textColor, border: '2px solid var(--cs-wood)', boxSizing: 'border-box',
      boxShadow: 'inset 0 0 0 1px var(--cs-wood-light), 0 18px 48px rgba(0, 0, 0, 0.55)',
    });
    this.panel.replaceChildren();

    const title = document.createElement('h2');
    title.textContent = view.title;
    Object.assign(title.style, { margin: '0 0 6px', fontSize: `${s.titleSize}px`, color: s.accent, fontWeight: '600', fontFamily: 'var(--cs-heading)', letterSpacing: '0.06em' });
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
      dd.className = 'cs-num';
      dd.style.margin = '0';
      list.append(dt, dd);
    }
    this.panel.appendChild(list);

    const buttons = document.createElement('div');
    Object.assign(buttons.style, { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' });
    const other = result.mode === 'endless' ? '經典模式 (E)' : '無盡模式 (E)';
    buttons.append(this.button('再爬一次 (R)', true, this.onReplay), this.button('換一棵樹 (N)', false, this.onNewTree), this.button(other, false, this.onSwitchMode));
    this.panel.appendChild(buttons);
    this.tideButton = null;
    if (result.mode === 'endless') {
      this.tideButton = this.button('', false, this.onToggleTide);
      Object.assign(this.tideButton.style, { width: '100%', marginTop: '12px' });
      this.setTide(tide);
      this.panel.appendChild(this.tideButton);
    }

    // display, not the hidden attribute: an inline display would override [hidden] and
    // leave an invisible overlay blocking every click.
    this.root.style.display = 'flex';
    (buttons.firstElementChild as HTMLButtonElement).focus();
  }

  hide(): void {
    this.root.style.display = 'none';
  }

  private button(name: string, primary: boolean, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = primary ? 'cs-plaque cs-main' : 'cs-plaque';
    b.style.fontSize = `${this.style.textSize - 1}px`;
    label(b, name);
    b.addEventListener('click', onClick);
    return b;
  }
}

/** A button's text, its key as a keycap. */
function label(button: HTMLButtonElement, name: string): void {
  const { text, key } = splitKey(name);
  button.replaceChildren(text, ...(key ? [keycap(key)] : []));
}

/** #rrggbb plus alpha as an rgba() string. */
function hexAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.replace('#', ''), 16) || 0;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
