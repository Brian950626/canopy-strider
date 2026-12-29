import { describe, expect, it } from 'vitest';
import type { Side, SyncResult, SyncState } from '../../scripts/repoSync';
import { headline, nextSteps, reportOf } from '../../scripts/syncReport';

const nothing: Side = { commits: [], files: [], stat: '' };
const side = (subject: string, ...paths: string[]): Side => ({
  commits: [{ id: '1a2b3c4', date: '2026-12-29 17:58', author: 'Brian', subject }],
  files: paths.map((path) => ({ change: '修改', path })),
  stat: ` ${paths.length} files changed`,
});
const result = (state: SyncState, more: Partial<SyncResult> = {}): SyncResult => ({
  state, branch: 'master', here: 'b451655', there: '1a2b3c4', incoming: nothing, outgoing: nothing, uncommitted: [], inUse: [], conflicts: null, detail: '', ...more,
});
const steps = (r: SyncResult) => nextSteps(r).join('\n');

describe('headline', () => {
  it('says first whether anything was updated', () => {
    const incoming = side('feat: a leaf', 'src/leaf.ts');
    expect(headline(result('updated', { incoming }))).toBe('已更新：b451655 → 1a2b3c4，共 1 筆提交、1 個檔案。');
    for (const state of ['unfinished', 'branch', 'dirty', 'diverged', 'locked', 'refused'] as const) expect(headline(result(state, { incoming }))).toMatch(/^沒有更新：/);
    expect(headline(result('halfway', { incoming, uncommitted: ['src/leaf.ts'] }))).toMatch(/^只更新了一半：1 個檔案/);
    expect(headline(result('failed'))).toMatch(/^沒有比對：/);
  });

  it('names the branch it stopped at, or that there is none', () => {
    expect(headline(result('branch', { branch: 'idea' }))).toContain('在 idea 分支');
    expect(headline(result('branch', { branch: '' }))).toContain('不在任何分支上');
  });

  it('does not let work that is in no commit yet pass for something the other device can get', () => {
    const uncommitted = ['src/oak.ts', 'src/elm.ts'];
    expect(headline(result('same'))).toBe('兩邊一樣，沒有要更新的。');
    for (const more of [result('same', { uncommitted }), result('ahead', { uncommitted, outgoing: side('feat: a root', 'src/root.ts') })]) {
      expect(headline(more)).toContain('2 個檔案的改動還沒提交');
      expect(steps(more)).toMatch(/提交.*git push|git push.*提交/);
    }
  });
});

describe('nextSteps', () => {
  it('asks for npm install only when the packages have changed', () => {
    expect(steps(result('updated', { incoming: side('feat: a leaf', 'src/leaf.ts') }))).toBe('');
    expect(steps(result('updated', { incoming: side('chore: packages', 'package.json', 'package-lock.json') }))).toContain('npm install');
  });

  it('merges by hand where both sides went on, also with uncommitted work in the way', () => {
    const both = { incoming: side('feat: a leaf', 'src/leaf.ts'), outgoing: side('feat: a root', 'src/root.ts') };
    expect(steps(result('diverged', { ...both, conflicts: [] }))).toMatch(/沒有衝突.*git merge origin\/master/);
    expect(steps(result('dirty', { ...both, uncommitted: ['src/oak.ts'] }))).toMatch(/git stash -u.*git merge origin\/master.*git stash pop/);
  });

  it('names what will collide and how to give up', () => {
    const said = steps(result('diverged', { conflicts: ['src/a.ts', 'src/b.ts'] }));
    expect(said).toContain('src/a.ts、src/b.ts');
    expect(said).toContain('git merge --abort');
  });

  it('has a merge that is not finished yet finished or given up first, never put away', () => {
    const said = steps(result('unfinished', { uncommitted: ['src/oak.ts'] }));
    expect(said).toContain('git status');
    expect(said).not.toContain('git stash');
  });

  it('names the files that another program holds', () => {
    expect(steps(result('locked', { inUse: ['src/a.ts', 'src/b.ts'] }))).toContain('src/a.ts、src/b.ts');
  });

  it('gives commits that are on no branch a name before leaving them', () => {
    expect(steps(result('branch', { branch: '', outgoing: side('feat: a root', 'src/root.ts') }))).toMatch(/git switch -c [\s\S]*git switch master/);
    expect(steps(result('branch', { branch: 'idea', outgoing: side('feat: a root', 'src/root.ts') }))).not.toContain('git switch -c');
  });

  it('does not call a merge safe that it could not try', () => {
    const said = steps(result('diverged', { conflicts: null }));
    expect(said).toContain('沒辦法先試合併');
    expect(said).not.toContain('git merge');
  });
});

describe('reportOf', () => {
  it('lists the commits, the files and the summary of both sides, and what is in no commit yet', () => {
    const report = reportOf(result('dirty', { incoming: side('feat: a leaf', 'src/leaf.ts'), outgoing: side('feat: a root', 'src/root.ts'), uncommitted: ['src/oak.ts'] }), '2026-12-29 18:05');
    for (const part of ['2026-12-29 18:05', 'feat: a leaf', '- 修改　src/leaf.ts', 'feat: a root', '- 修改　src/root.ts', '1 files changed', '- src/oak.ts', '`b451655`', '`1a2b3c4`']) expect(report).toContain(part);
  });

  it('keeps its first line for as long as there is nothing new to tell', () => {
    const first = (r: SyncResult, when: string) => reportOf(r, when).split('\n')[0];
    expect(first(result('dirty'), '2026-12-29 18:05')).toBe(first(result('dirty'), '2026-12-29 18:35'));
    expect(first(result('dirty'), '')).not.toBe(first(result('dirty', { there: '5d6e7f8' }), ''));
    expect(first(result('dirty'), '')).not.toBe(first(result('updated'), ''));
  });

  it('shows what git said, and no comparison, when there was nothing to compare with', () => {
    const report = reportOf(result('failed', { here: '', there: '', detail: 'fatal: could not read from remote' }), '');
    expect(report).toContain('fatal: could not read from remote');
    expect(report).not.toContain('## ');
  });
});
