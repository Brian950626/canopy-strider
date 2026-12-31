/**
 * The pause page of a touch game, in the journal look of the results (theme.ts): carry on, start
 * over, and what each control does. A game with keyboard and mouse has no pause and never shows it.
 */
import type { RenderConfig } from '../config';
import { iconElement } from './icons';
import { focusPage, pageVars } from './ResultsOverlay';
import { onTap } from './tap';
import { TOUCH_GUIDE } from './TouchLayer';

export class PauseOverlay {
  private root: HTMLElement | null = null;
  private place = element('span', '');
  private first: HTMLButtonElement | null = null;

  constructor(
    private readonly style: RenderConfig['results'],
    private readonly onResume: () => void,
    private readonly onRestart: () => void,
  ) {}

  get visible(): boolean {
    return this.root !== null && this.root.style.display !== 'none';
  }

  /** `place`: what is being climbed. */
  show(place: string): void {
    const root = (this.root ??= this.build());
    for (const [name, value] of Object.entries(pageVars(this.style))) root.style.setProperty(name, value);
    this.place.textContent = place;
    root.style.display = '';
    document.body.classList.add('cs-over');
    if (this.first) focusPage(root, this.first);
  }

  hide(): void {
    if (!this.root || !this.visible) return;
    this.root.style.display = 'none';
    document.body.classList.remove('cs-over');
  }

  private build(): HTMLElement {
    const root = element('div', 'cs-results');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '暫停');
    const page = element('div', 'cs-page');
    const top = element('div', 'cs-eyebrow');
    top.append(element('span', '', '林間探險誌'), this.place);
    const guide = element('dl', 'cs-guide');
    for (const { icon, name, text } of TOUCH_GUIDE) {
      const row = document.createElement('div');
      const label = document.createElement('dt');
      label.append(iconElement(icon), name);
      row.append(label, element('dd', '', text));
      guide.append(row);
    }
    const actions = element('div', 'cs-actions');
    this.first = button('繼續攀爬', this.onResume);
    this.first.classList.add('cs-main');
    actions.append(this.first, button('重新開始', this.onRestart));
    page.append(top, element('h2', 'cs-title', '歇一會兒'), guide, actions);
    root.append(page);
    document.body.append(root);
    return root;
  }
}

function element(tag: string, className: string, text = ''): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
}

function button(name: string, act: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'cs-plaque';
  b.textContent = name;
  onTap(b, act);
  return b;
}
