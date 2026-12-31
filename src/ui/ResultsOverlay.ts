/**
 * Results screen, a page of the explorer's journal (DOM; sizes in render.config.json `results`,
 * look in theme.ts): on reaching the summit the climb time, wind seeds, unlocked abilities and
 * this tree's best time this session, with "climb again" (R / Enter) and "new tree" (N). After an
 * endless run: the height reached, each value beside its saved record, and the mist tide switch
 * (T) for the next run. A classic climb that ended early shows how far it got. At the summit the
 * page waits a moment and keeps to the bottom, so that the crown is seen first.
 * summarizeRun and resultsPage are the pure parts.
 */
import type { RenderConfig } from '../config';
import type { DefeatCause } from '../core/GameEvents';
import { formatTime } from '../rendering/ProgressHud';
import { compareRun, recordOf, type EndlessRecord } from '../world/EndlessRecords';
import { typeset } from './Numerals';
import { onTap } from './tap';
import { keycap, splitKey } from './theme';

export interface RunResult {
  /** Classic: reached the summit (the default). Endless: fell into the clouds. */
  mode?: 'classic' | 'endless';
  /** The highest altitude reached (endless, or a classic climb that ended early). */
  altitude?: number;
  /** Classic: how high the summit is. */
  summit?: number;
  /** Classic: the name of the tree that was climbed. */
  tree?: string;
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
  /** What was climbed. */
  place: string;
  /** 'win': the summit, or a record. */
  tone: 'win' | 'loss';
  rows: [label: string, value: string][];
  badges: string[];
}

/** The mark of a run that sets no record. */
const ASSISTED = '除錯輔助';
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
  if (r.assisted) badges.push(ASSISTED);
  else if (r.total > 0 && r.seeds >= r.total) badges.push('全收集');
  if (r.best !== null) {
    const newBest = !r.assisted && !r.cause && r.time < r.best;
    rows.push(['本棵樹最佳', formatTime(newBest ? r.time : r.best)]);
    if (newBest) badges.push('新紀錄');
  }
  return { title: r.cause ? DEFEAT[r.cause] : '抵達樹冠之巔', place: r.tree ?? '經典模式', tone: r.cause ? 'loss' : 'win', rows, badges };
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
  if (r.assisted) badges.push(ASSISTED);
  else if (r.record && beat.first && run.altitude > 0) badges.push('首次紀錄');
  else if (beat.altitude || beat.chain || beat.flow) badges.push('新紀錄');
  return { title: DEFEAT[r.cause ?? 'clouds'], place: '無盡模式', tone: badges.includes('新紀錄') ? 'win' : 'loss', rows, badges };
}

export interface ResultsLine {
  label: string;
  value: string;
  /** The record the value is held against, or ''. */
  note: string;
}

/** What a run is about, most telling first. */
const TELLING = ['最高海拔', '用時', '風之種子', '風流分數'];

/** The rows as they are set on the page: three large figures, and a list of the others. */
export function resultsPage(view: ResultsView): { figures: ResultsLine[]; lines: ResultsLine[] } {
  const rows = view.rows.map(([label, text]) => {
    const [value = '', note = ''] = text.split(' · ');
    return { label, value, note };
  });
  const figures = TELLING.flatMap((label) => rows.filter((r) => r.label === label)).slice(0, 3);
  return { figures, lines: rows.filter((r) => !figures.includes(r)) };
}

/** The mist tide switch: what the next endless run will have. */
export function tideButtonLabel(on: boolean): string {
  return `山嵐潮汐：${on ? '開' : '關'} (T)`;
}

/** Sizes of a journal page for the style sheet; `atSummit`: over the crown, which is seen first. */
export function pageVars(s: RenderConfig['results'], atSummit = false): Record<string, string> {
  return {
    '--cs-dim': String(atSummit ? s.summitBackdropAlpha : s.backdropAlpha),
    '--cs-delay': `${s.summitDelay}s`,
    '--cs-page-width': `${s.width}px`,
    '--cs-page-radius': `${s.radius}px`,
    '--cs-page-title': `${s.titleSize}px`,
    '--cs-page-figure': `${s.figureSize}px`,
    '--cs-page-text': `${s.textSize}px`,
    '--cs-page-label': `${s.labelSize}px`,
  };
}

/** A page that opens takes the focus: its first button, or with fingers the page itself, for a ring round a button means nothing to them. */
export function focusPage(page: HTMLElement, first: HTMLElement): void {
  page.tabIndex = -1;
  (document.body.classList.contains('cs-touch') ? page : first).focus({ preventScroll: true });
}

export class ResultsOverlay {
  private readonly root = element('div', 'cs-results');
  private readonly page = element('div', 'cs-page');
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
    // Tab goes round the buttons here and never to what is behind.
    this.root.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const buttons = [...this.page.querySelectorAll('button')];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(at + (e.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
      e.preventDefault();
    });
    this.root.style.display = 'none';
    this.root.append(this.page);
    document.body.append(this.root);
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
    const view = summarizeRun(result);
    const { figures, lines } = resultsPage(view);
    const endless = result.mode === 'endless';
    const atSummit = !endless && !result.cause;
    this.root.classList.toggle('cs-summit', atSummit);
    this.root.setAttribute('aria-label', `結算：${view.title}`);
    for (const [name, value] of Object.entries(pageVars(this.style, atSummit))) this.root.style.setProperty(name, value);

    const top = element('div', 'cs-eyebrow');
    top.append(element('span', '', '林間探險誌'), element('span', '', view.place));
    const head = element('div', 'cs-head');
    head.append(element('h2', view.tone === 'win' ? 'cs-title' : 'cs-title cs-loss', view.title));
    if (view.badges.length > 0) {
      const stamps = element('div', 'cs-stamps');
      stamps.append(...view.badges.map((b) => element('span', b === ASSISTED ? 'cs-stamp cs-dull' : 'cs-stamp', b)));
      head.append(stamps);
    }

    const buttons = element('div', 'cs-actions');
    const first = this.button('再爬一次 (R)', this.onReplay);
    first.classList.add('cs-main');
    buttons.append(first, this.button('換一棵樹 (N)', this.onNewTree), this.button(endless ? '經典模式 (E)' : '無盡模式 (E)', this.onSwitchMode));
    this.tideButton = null;
    if (endless) {
      this.tideButton = this.button('', this.onToggleTide);
      this.tideButton.classList.add('cs-wide');
      this.setTide(tide);
      buttons.append(this.tideButton);
    }

    this.page.replaceChildren(top, head, readings('cs-figures', figures), readings('cs-lines', lines), buttons);
    // display, not the hidden attribute: a display in the style sheet would override [hidden]
    // and leave an invisible overlay blocking every click.
    this.root.style.display = '';
    document.body.classList.add('cs-over'); // the key hints are for the climb
    focusPage(this.root, first);
    this.page.scrollTop = 0;
  }

  hide(): void {
    this.root.style.display = 'none';
    document.body.classList.remove('cs-over');
  }

  private button(name: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cs-plaque';
    label(b, name);
    onTap(b, onClick);
    return b;
  }
}

function element(tag: string, className: string, text = ''): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
}

/** Labels with their values, and the record beside a value that has one. */
function readings(className: string, lines: readonly ResultsLine[]): HTMLElement {
  const list = element('dl', className);
  for (const line of lines) {
    const row = document.createElement('div');
    const value = document.createElement('dd');
    typeset(value, line.value);
    row.append(element('dt', '', line.label), value);
    if (line.note) {
      const note = element('dd', line.note.startsWith('新紀錄') ? 'cs-note cs-new' : 'cs-note');
      typeset(note, line.note);
      row.append(note);
    }
    list.append(row);
  }
  return list;
}

/** A button's text, its key as a keycap. */
function label(button: HTMLButtonElement, name: string): void {
  const { text, key } = splitKey(name);
  button.replaceChildren(text, ...(key ? [keycap(key)] : []));
}
