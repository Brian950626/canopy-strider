// @ts-expect-error the project has no @types/node, and these calls are all of Node this uses
import { spawn, spawnSync } from 'node:child_process';
// @ts-expect-error see above
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
// @ts-expect-error see above
import { tmpdir } from 'node:os';
// @ts-expect-error see above
import { env, execPath, platform } from 'node:process';
// @ts-expect-error see above
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { syncRepo } from '../../scripts/repoSync';
import { nextSteps } from '../../scripts/syncReport';

/**
 * Real repositories in a temporary folder: here/ is this device and remote.git stands in for GitHub.
 * The other device, there/, commits straight into it, which saves a push. Every test starts from a
 * fresh copy in which both hold the same commit.
 */
const SLOW = { timeout: 30_000 }; // each test starts a dozen git processes or more

let root = '';
let dir = '';
let copies = 0;

function git(place: string, ...args: string[]): string {
  const at = place === 'there' ? ['--git-dir=../remote.git', '--work-tree=.'] : [];
  const done = spawnSync('git', [...at, ...args], { cwd: `${dir}/${place}`, encoding: 'utf8' });
  if (done.status !== 0) throw new Error(`git ${args.join(' ')}: ${done.stderr}`);
  return (done.stdout as string).trim();
}
const write = (place: string, file: string, text: string) => writeFileSync(`${dir}/${place}/${file}`, text);
const read = (file: string) => readFileSync(`${dir}/here/${file}`, 'utf8') as string;
const head = (place: string) => git(place, 'rev-parse', 'HEAD');
const sync = (options?: { update: boolean }) => syncRepo(`${dir}/here`, options);

function commit(place: string, file: string, text: string, message: string): void {
  write(place, file, text);
  git(place, 'add', '--force', '--', file);
  git(place, 'commit', '--quiet', '-m', message);
}
/** The other device has finished something, and it is on GitHub. */
const fromThere = (file: string, text: string, message: string) => commit('there', file, text, message);

/** Another program opens a file of this copy and does not share it, until the function this returns is called. */
async function hold(file: string): Promise<() => Promise<void>> {
  const script = "$file = [IO.File]::Open($env:HELD, 'Open', 'Read', 'None'); 'held'; [Console]::In.ReadLine()";
  const program = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...env, HELD: `${dir}/here/${file}` } });
  await new Promise((resolve) => program.stdout.once('data', resolve));
  return () => new Promise((resolve) => program.once('exit', () => resolve()).stdin.end());
}

beforeAll(() => {
  root = (mkdtempSync(`${tmpdir()}/canopy-sync-`) as string).replaceAll('\\', '/');
  // Nobody's own git settings: this has to come out the same on every device. And no housekeeping, to save time.
  const settings = { user: { name: 'Test', email: 'test@example.com' }, init: { defaultBranch: 'master', templateDir: `${root}/none` }, core: { autocrlf: false }, gc: { auto: 0 }, maintenance: { auto: false } };
  const text = Object.entries(settings).map(([part, values]) => [`[${part}]`, ...Object.entries(values).map(([key, value]) => `\t${key} = ${value}`)].join('\n'));
  writeFileSync(`${root}/gitconfig`, `${text.join('\n')}\n`);
  env.GIT_CONFIG_GLOBAL = `${root}/gitconfig`;
  env.GIT_CONFIG_NOSYSTEM = '1';
  dir = `${root}/start`;
  for (const place of ['remote.git', 'there', 'here', '../none']) mkdirSync(`${dir}/${place}`, { recursive: true });
  git('remote.git', 'init', '--quiet', '--bare');
  git('here', 'init', '--quiet');
  git('here', 'remote', 'add', 'origin', '../remote.git');
  // The project's own rules, so that they are what keeps the reports out of the way.
  commit('there', '.gitignore', `${readFileSync('.gitignore', 'utf8')}\nnotes.txt\n`, 'chore: what to leave out');
  fromThere('tree.txt', 'oak\n', 'feat: an oak');
  git('here', 'pull', '--quiet', 'origin', 'master');
}, SLOW.timeout);

beforeEach(() => {
  dir = `${root}/${copies++}`;
  cpSync(`${root}/start`, dir, { recursive: true });
});

afterAll(() => {
  delete env.GIT_CONFIG_GLOBAL;
  delete env.GIT_CONFIG_NOSYSTEM;
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

describe('syncRepo', SLOW, () => {
  it('brings a clean copy up to date with what the other device pushed', () => {
    fromThere('tree.txt', 'oak\nfir\n', 'feat: a fir');
    const result = sync();
    expect(result.state).toBe('updated');
    expect(read('tree.txt')).toBe('oak\nfir\n');
    expect(head('here')).toBe(head('remote.git'));
    expect(result.incoming.commits.map((c) => c.subject)).toEqual(['feat: a fir']);
    expect(result.incoming.files).toEqual([{ change: '修改', path: 'tree.txt' }]);
  });

  it('tells apart what both sides did since they parted, with names in any script', () => {
    fromThere('樹.txt', 'camphor\n', 'feat: 樟樹');
    git('here', 'mv', 'tree.txt', 'oak.txt');
    git('here', 'commit', '--quiet', '-m', 'refactor: call it an oak');
    const { incoming, outgoing } = sync();
    expect([incoming.commits, outgoing.commits].map((side) => side.map((c) => c.subject))).toEqual([['feat: 樟樹'], ['refactor: call it an oak']]);
    expect(incoming.files).toEqual([{ change: '新增', path: '樹.txt' }]);
    expect(outgoing.files).toEqual([{ change: '改名', path: 'tree.txt → oak.txt' }]);
    expect(incoming.stat).toMatch(/樹\.txt[\s\S]*1 file changed, 1 insertion\(\+\)/);
  });

  it('gives a way out for uncommitted work that brings it back', () => {
    fromThere('leaf.txt', 'leaf\n', 'feat: a leaf');
    write('here', 'tree.txt', 'oak, half way to a fir\n');
    write('here', 'idea.txt', 'mine\n');
    expect(nextSteps(sync()).join('')).toMatch(/git stash -u.*npm run sync.*git stash pop/);
    git('here', 'stash', '-u');
    expect(sync().state).toBe('updated');
    git('here', 'stash', 'pop');
    expect([read('tree.txt'), read('idea.txt'), read('leaf.txt')]).toEqual(['oak, half way to a fir\n', 'mine\n', 'leaf\n']);
  });

  it('has nothing to do when both sides are the same', () => {
    expect(sync().state).toBe('same');
  });

  it('only compares when it is told not to update', () => {
    const before = head('here');
    fromThere('tree.txt', 'oak\nfir\n', 'feat: a fir');
    const result = sync({ update: false });
    expect(result.state).toBe('behind');
    expect(result.incoming.commits).toHaveLength(1);
    expect(head('here')).toBe(before);
    expect(read('tree.txt')).toBe('oak\n');
  });

  it('stops at uncommitted work, even where git itself would go ahead', () => {
    const before = head('here');
    fromThere('leaf.txt', 'leaf\n', 'feat: a leaf'); // another file than the one being worked on
    write('here', 'tree.txt', 'oak, half way to a fir\n');
    const result = sync();
    expect(result.state).toBe('dirty');
    expect(result.uncommitted).toEqual(['tree.txt']);
    expect(head('here')).toBe(before);
    expect(read('tree.txt')).toBe('oak, half way to a fir\n');
  });

  it('counts a file that was never added as uncommitted work', () => {
    const before = head('here');
    fromThere('leaf.txt', 'leaf\n', 'feat: a leaf');
    write('here', 'idea.txt', 'mine\n');
    const result = sync();
    expect(result.state).toBe('dirty');
    expect(result.uncommitted).toEqual(['idea.txt']);
    expect(head('here')).toBe(before);
  });

  it('stops when both sides have commits of their own, and says that they fit together', () => {
    fromThere('leaf.txt', 'leaf\n', 'feat: a leaf');
    commit('here', 'root.txt', 'root\n', 'feat: a root');
    const before = head('here');
    const result = sync();
    expect(result.state).toBe('diverged');
    expect(result.conflicts).toEqual([]);
    expect(result.outgoing.commits.map((c) => c.subject)).toEqual(['feat: a root']);
    expect(head('here')).toBe(before);
  });

  it('names the files in which both sides changed the same place', () => {
    fromThere('tree.txt', 'fir\n', 'feat: a fir instead');
    commit('here', 'tree.txt', 'elm\n', 'feat: an elm instead');
    const result = sync();
    expect(result.state).toBe('diverged');
    expect(result.conflicts).toEqual(['tree.txt']);
    expect(read('tree.txt')).toBe('elm\n');
    expect(git('here', 'status', '--porcelain')).toBe('');
  });

  it('never pushes: a commit that is only here stays here', () => {
    const shared = head('remote.git');
    commit('here', 'root.txt', 'root\n', 'feat: a root');
    const result = sync();
    expect(result.state).toBe('ahead');
    expect(result.outgoing.files).toEqual([{ change: '新增', path: 'root.txt' }]);
    expect(head('remote.git')).toBe(shared);
  });

  it('does not write over an ignored file that now comes from the other side', () => {
    const before = head('here');
    write('here', 'notes.txt', 'mine\n');
    fromThere('notes.txt', 'theirs\n', 'docs: notes after all');
    const result = sync();
    expect(result.state).toBe('refused');
    expect(result.detail).toContain('notes.txt');
    expect(read('notes.txt')).toBe('mine\n');
    expect(head('here')).toBe(before);
  });

  it('stays off every branch but master', () => {
    git('here', 'switch', '--quiet', '-c', 'idea');
    const before = head('here');
    fromThere('leaf.txt', 'leaf\n', 'feat: a leaf');
    const result = sync();
    expect(result.state).toBe('branch');
    expect(result.branch).toBe('idea');
    expect(head('here')).toBe(before);
  });

  it('does not call both sides the same while another branch is checked out', () => {
    git('here', 'switch', '--quiet', '-c', 'idea');
    expect(sync().state).toBe('branch');
  });

  it.each(['merge', 'rebase'])('leaves a %s alone that is not finished yet', (how) => {
    fromThere('tree.txt', 'fir\n', 'feat: a fir instead');
    commit('here', 'tree.txt', 'elm\n', 'feat: an elm instead');
    git('here', 'fetch', '--quiet', 'origin');
    expect(() => git('here', how, 'origin/master')).toThrow(); // both changed the same line
    write('here', 'tree.txt', 'elm and fir\n');
    git('here', 'add', 'tree.txt');
    const before = git('here', 'status');
    expect(sync().state).toBe('unfinished');
    expect(git('here', 'status')).toBe(before);
  });

  it.runIf(platform === 'win32')('touches nothing while another program holds one of the files', async () => {
    fromThere('leaf.txt', 'leaf\n', 'feat: a leaf');
    fromThere('tree.txt', 'oak\nfir\n', 'feat: a fir');
    git('here', 'status'); // git takes note of how the files look, as in every copy that is in use
    const release = await hold('tree.txt');
    const result = sync();
    await release();
    expect(result.state).toBe('locked');
    expect(result.inUse).toEqual(['tree.txt']);
    expect(git('here', 'status', '--porcelain')).toBe('');
    expect(sync().state).toBe('updated');
  });

  it('says so when git breaks off half way, and gives a way out that works', () => {
    fromThere('tree.txt', 'oak\nfir\n', 'feat: a fir');
    fromThere('zelkova.txt', 'zelkova\n', 'feat: a zelkova');
    // Git writes the files in alphabetical order, and this makes it give up at the last one.
    mkdirSync(`${dir}/here/.git/info`, { recursive: true });
    write('here', '.git/info/attributes', 'zelkova.txt filter=broken\n');
    for (const [key, value] of [['required', 'true'], ['clean', 'cat'], ['smudge', 'exit 1']] as const) git('here', 'config', `filter.broken.${key}`, value);
    const result = sync();
    expect(result.state).toBe('halfway');
    expect(result.uncommitted).toEqual(['tree.txt']);
    expect(nextSteps(result).join('')).toMatch(/git stash -u.*npm run sync.*git stash drop/);
    git('here', 'config', 'filter.broken.smudge', 'cat');
    git('here', 'stash', '-u');
    expect(sync().state).toBe('updated');
    git('here', 'stash', 'drop');
    expect([read('tree.txt'), read('zelkova.txt')]).toEqual(['oak\nfir\n', 'zelkova\n']);
  });

  it('does not take a question git could not answer for a clean copy', () => {
    const before = head('here');
    fromThere('leaf.txt', 'leaf\n', 'feat: a leaf');
    write('here', 'tree.txt', 'oak, half way to a fir\n');
    git('here', 'config', 'status.showUntrackedFiles', 'nonsense'); // git status fails, and only that
    const result = sync();
    expect(result.state).toBe('failed');
    expect(result.detail).toContain('nonsense');
    expect(head('here')).toBe(before);
  });

  it('compares nothing with an old idea of the remote when it cannot be reached', () => {
    const before = head('here');
    fromThere('leaf.txt', 'leaf\n', 'feat: a leaf');
    git('here', 'fetch', '--quiet', 'origin');
    git('here', 'remote', 'set-url', 'origin', '../gone.git');
    const result = sync();
    expect(result.state).toBe('failed');
    expect(result.detail).toContain('gone.git');
    expect(result.incoming.commits).toEqual([]);
    expect(head('here')).toBe(before);
  });

  it('does not compare with a master that GitHub no longer has', () => {
    git('remote.git', 'branch', '--move', 'master', 'main');
    const result = sync();
    expect(result.state).toBe('failed');
    expect(result.detail).toContain('master');
  });
});

describe('npm run sync', SLOW, () => {
  const script = fileURLToPath(new URL('../../scripts/sync-repo.ts', import.meta.url)) as string;
  const npmRunSync = (...args: string[]): { status: number; stdout: string } =>
    spawnSync(execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', script, ...args], { cwd: `${dir}/here`, encoding: 'utf8' });

  it('keeps the report of an update when a later run finds nothing new, and the reports out of git', () => {
    fromThere('tree.txt', 'oak\nfir\n', 'feat: a fir');
    expect(npmRunSync()).toMatchObject({ status: 0, stdout: expect.stringContaining('已更新') });
    expect(npmRunSync()).toMatchObject({ status: 0, stdout: expect.stringContaining('兩邊一樣') });
    const [update, latest, ...others] = (readdirSync(`${dir}/here/sync-reports`) as string[]).sort();
    expect(update).toMatch(/^\d{4}-\d\d-\d\d_[0-9a-f]{7,}-[0-9a-f]{7,}\.md$/);
    expect(read(`sync-reports/${update}`)).toContain('feat: a fir');
    expect(latest).toBe('latest.md');
    expect(read('sync-reports/latest.md')).toContain('兩邊一樣');
    expect(others).toEqual([]);
    expect(git('here', 'status', '--porcelain')).toBe('');
  });

  it('only compares with --check', () => {
    fromThere('tree.txt', 'oak\nfir\n', 'feat: a fir');
    expect(npmRunSync('--check')).toMatchObject({ status: 0, stdout: expect.stringContaining('feat: a fir') });
    expect(read('tree.txt')).toBe('oak\n');
  });

  it('ends with an error when it could not compare, not when it stops for you to decide', () => {
    fromThere('leaf.txt', 'leaf\n', 'feat: a leaf');
    write('here', 'tree.txt', 'elm\n');
    expect(npmRunSync().status).toBe(0);
    git('here', 'remote', 'set-url', 'origin', '../gone.git');
    expect(npmRunSync().status).toBe(1);
  });

  it('keeps the note of what you were told through a run that could not compare', () => {
    const note = () => read('sync-reports/latest.md').split('\n')[0];
    fromThere('leaf.txt', 'leaf\n', 'feat: a leaf');
    write('here', 'tree.txt', 'elm\n');
    npmRunSync();
    const told = note();
    git('here', 'remote', 'set-url', 'origin', '../gone.git');
    expect(npmRunSync().stdout).toContain('沒有比對');
    expect(note()).toBe(told);
  });
});
