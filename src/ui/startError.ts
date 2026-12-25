/** What the player sees when the game cannot start: the theme's own panel, in words, with the cause in small print. */
import type { UiConfig } from '../config';
import { applyTheme } from './theme';

export function showStartError(error: unknown, ui: UiConfig): void {
  applyTheme(ui);
  const panel = document.createElement('div');
  panel.className = 'cs-page cs-start-error';
  panel.setAttribute('role', 'alert');
  const lines: [tag: string, className: string, text: string][] = [
    ['h2', 'cs-title cs-loss', '遊戲沒能啟動'],
    ['p', '', '請重新整理頁面。還是不行的話，換一個瀏覽器，或更新顯示卡的驅動程式。'],
    ['p', 'cs-note', error instanceof Error ? error.message : String(error)],
  ];
  for (const [tag, className, text] of lines) {
    const line = document.createElement(tag);
    line.className = className;
    line.textContent = text;
    panel.append(line);
  }
  document.body.append(panel);
}
