/**
 * How a line with figures in it is set: figures large and even, what they are measured against
 * ('/ 12') small, words plain. `numerals` is the pure part; `typeset` writes it to the page and
 * touches only the pieces that changed, since some of these lines change in every frame.
 */
export interface Piece {
  kind: 'num' | 'of' | 'word';
  text: string;
}

const FIGURES = /(\s*\/\s*\d[\d:.,]*)|([+×]?\d[\d:.,]*)/g;
const CLASS: Readonly<Record<Piece['kind'], string>> = { num: 'cs-num', of: 'cs-of', word: 'cs-word' };

export function numerals(text: string): Piece[] {
  const pieces: Piece[] = [];
  let from = 0;
  for (const m of text.matchAll(FIGURES)) {
    if (m.index > from) pieces.push({ kind: 'word', text: text.slice(from, m.index) });
    pieces.push({ kind: m[1] === undefined ? 'num' : 'of', text: m[0] });
    from = m.index + m[0].length;
  }
  if (from < text.length) pieces.push({ kind: 'word', text: text.slice(from) });
  return pieces;
}

const written = new WeakMap<HTMLElement, { text: string; kinds: string; parts: HTMLElement[] }>();

/** Set `text` in `e`, which then belongs to this function. */
export function typeset(e: HTMLElement, text: string): void {
  const was = written.get(e);
  if (was?.text === text) return;
  const pieces = numerals(text);
  const kinds = pieces.map((p) => p.kind).join();
  if (was?.kinds === kinds) {
    was.text = text;
    pieces.forEach((p, i) => {
      const part = was.parts[i]!;
      if (part.textContent !== p.text) part.textContent = p.text;
    });
    return;
  }
  const parts = pieces.map((p) => {
    const part = document.createElement(p.kind === 'num' ? 'b' : 'span');
    part.className = CLASS[p.kind];
    part.textContent = p.text;
    return part;
  });
  e.replaceChildren(...parts);
  written.set(e, { text, kinds, parts });
}
