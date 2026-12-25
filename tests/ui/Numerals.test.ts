import { describe, expect, it } from 'vitest';
import { numerals } from '../../src/ui/Numerals';

const kinds = (text: string) => numerals(text).map((p) => [p.kind, p.text]);

describe('numerals', () => {
  it('sets the figures of a reading apart from its words', () => {
    expect(kinds('海拔 8953')).toEqual([['word', '海拔 '], ['num', '8953']]);
    expect(kinds('用時 12:05.4')).toEqual([['word', '用時 '], ['num', '12:05.4']]);
    expect(kinds('最長 7 連（620 分）')).toEqual([['word', '最長 '], ['num', '7'], ['word', ' 連（'], ['num', '620'], ['word', ' 分）']]);
    expect(kinds('苔蛭 ×2')).toEqual([['word', '苔蛭 '], ['num', '×2']]);
    expect(kinds('+35')).toEqual([['num', '+35']]);
  });

  it('makes what a figure is measured against less important than the figure', () => {
    expect(kinds('風之種子 3 / 12')).toEqual([['word', '風之種子 '], ['num', '3'], ['of', ' / 12']]);
    expect(kinds('4211 / 9233')).toEqual([['num', '4211'], ['of', ' / 9233']]);
  });

  it('never loses or adds a character', () => {
    for (const text of ['', '—', '第 4 層 天穹層', '23457 · 新紀錄（原 21000）', '二段衝刺、滑翔氣流視覺化', '5 連（300 分） · 紀錄 7 連（620 分）', 'a / b', '0:59.9']) {
      expect(numerals(text).map((p) => p.text).join('')).toBe(text);
    }
  });
});
