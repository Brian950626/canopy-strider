/**
 * Keeps this copy in step with the other device through GitHub: fetch, compare with origin/master, and
 * move forward only when nothing can get lost. It never pushes, merges, stashes or forces anything;
 * where a decision is needed it stops and says so (syncReport.ts).
 */
// @ts-expect-error the project has no @types/node, and these calls are all of Node this uses
import { spawnSync } from 'node:child_process';
// @ts-expect-error see above
import { existsSync, renameSync } from 'node:fs';
// @ts-expect-error see above
import { resolve } from 'node:path';
// @ts-expect-error see above
import { env } from 'node:process';

const REMOTE = 'origin';
const BRANCH = 'master';
const THERE = `refs/remotes/${REMOTE}/${BRANCH}`;
/** A dead connection must not hold up a background run for ever. Only the fetch may be cut short: it writes no files. */
const FETCH_LIMIT_MS = 120_000;
/** Letters of a commit id that are enough to tell commits apart in a report. */
const SHORT = 7;
const STATUS = ['status', '--porcelain', '--untracked-files=all'];
/** What git keeps while a merge, cherry-pick, revert or rebase waits for somebody to finish it. */
const UNFINISHED = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply'];
/** Which side has the commit (< or >), then id, date, author and subject, with tabs between them. */
const FORMAT = '%m%x09%h%x09%ad%x09%an%x09%s';
const CHANGES: Record<string, string> = { A: '新增', M: '修改', D: '刪除', R: '改名', C: '複製', T: '換類型' };

/**
 * same, ahead: nothing new over there. behind: something new, only looked at. updated: brought in.
 * unfinished, branch, dirty, diverged, locked: stopped before touching anything. refused: git itself
 * would not update. halfway: git broke off with some of the files replaced. failed: git could not tell
 * what there is, and nothing was touched.
 */
export type SyncState = 'same' | 'ahead' | 'behind' | 'updated' | 'unfinished' | 'branch' | 'dirty' | 'diverged' | 'locked' | 'refused' | 'halfway' | 'failed';

export interface Commit {
  id: string;
  date: string;
  author: string;
  subject: string;
}

/** What one side has and the other has not. */
export interface Side {
  commits: Commit[];
  files: { change: string; path: string }[];
  stat: string;
}

export interface SyncResult {
  state: SyncState;
  /** Empty when no branch is checked out. */
  branch: string;
  /** Both ends as they were before any update. */
  here: string;
  there: string;
  incoming: Side;
  outgoing: Side;
  /** Files changed, added or deleted here and in no commit yet; ignored ones do not count. */
  uncommitted: string[];
  /** Files to update that another program holds open. */
  inUse: string[];
  /** Files a merge could not settle by itself; null when that was not tried or could not be. */
  conflicts: string[] | null;
  /** What git said when it failed. */
  detail: string;
}

interface Git {
  /** The answer; an error from git ends the run, so that a question it could not answer never looks like "nothing there". */
  ask(...args: string[]): string;
  run(args: string[], limit?: number): { code: number | null; out: string; err: string };
}

const lines = (text: string) => text.split('\n').filter((line) => line.length > 0);

function gitIn(root: string): Git {
  const run: Git['run'] = (args, limit) => {
    const done = spawnSync('git', ['-c', 'core.quotepath=false', '-c', 'color.ui=false', ...args], {
      cwd: root,
      encoding: 'utf8',
      timeout: limit,
      windowsHide: true,
      maxBuffer: 64 * 1024 * 1024,
      // Fail rather than wait for a password, and never lock out a git command somebody types meanwhile.
      env: { ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_OPTIONAL_LOCKS: '0' },
    });
    return { code: done.status, out: (done.stdout ?? '').trimEnd(), err: (done.stderr || done.error?.message || '').trim() };
  };
  const ask: Git['ask'] = (...args) => {
    const { code, out, err } = run(args);
    if (code !== 0) throw new Error(err || `git ${args[0]}`);
    return out;
  };
  return { ask, run };
}

const NOTHING: Side = { commits: [], files: [], stat: '' };

/** The commits only `from` has, then the ones only `to` has. */
function commitsBetween(git: Git, from: string, to: string): [Commit[], Commit[]] {
  const sides: [Commit[], Commit[]] = [[], []];
  for (const line of lines(git.ask('log', '--left-right', '--no-show-signature', `--format=${FORMAT}`, '--date=format-local:%Y-%m-%d %H:%M', `${from}...${to}`))) {
    const [side, id = '', date = '', author = '', ...subject] = line.split('\t');
    sides[side === '<' ? 0 : 1].push({ id, date, author, subject: subject.join('\t') });
  }
  return sides;
}

/** Everything `to` has changed since the two sides parted: with three dots, what `from` did since then stays out of it. */
function sideOf(git: Git, commits: Commit[], from: string, to: string): Side {
  if (commits.length === 0) return NOTHING;
  const all = lines(git.ask('diff', '--raw', '--stat=100', '-M', `${from}...${to}`));
  const files = all.filter((line) => line.startsWith(':')).map((line) => {
    const [about = '', ...paths] = line.split('\t');
    const status = about.slice(about.lastIndexOf(' ') + 1); // M, A, or R and how alike the two are
    return { change: CHANGES[status[0]!] ?? status, path: paths.join(' → ') };
  });
  return { commits, files, stat: all.filter((line) => !line.startsWith(':')).join('\n') };
}

const pathsIn = (status: string) => lines(status).map((line) => line.slice(3));

/**
 * Windows lets nobody replace a file that another program holds open, and git finds that out on the way,
 * with other files replaced already. Renaming a file to the name it has shows it beforehand and changes nothing.
 */
function heldOpen(root: string, paths: string[]): string[] {
  return paths.filter((path) => {
    try {
      renameSync(resolve(root, path), resolve(root, path));
      return false;
    } catch {
      return true;
    }
  });
}

/** What would collide in a merge; tried out in git's own storage, away from the files. */
function conflictsIn(git: Git, here: string, there: string): string[] | null {
  const trial = git.run(['merge-tree', '--write-tree', '--name-only', '--no-messages', here, there]);
  if (trial.code === 0) return [];
  return trial.code === 1 ? lines(trial.out).slice(1) : null;
}

export function syncRepo(root: string, { update = true }: { update?: boolean } = {}): SyncResult {
  const git = gitIn(root);
  const result: SyncResult = { state: 'failed', branch: '', here: '', there: '', incoming: NOTHING, outgoing: NOTHING, uncommitted: [], inUse: [], conflicts: null, detail: '' };

  // Asks for master by name: a plain fetch succeeds where GitHub has no master any more, and the old one would stay for the comparison.
  const fetched = git.run(['fetch', '--quiet', REMOTE, `+refs/heads/${BRANCH}:${THERE}`], FETCH_LIMIT_MS);
  if (fetched.code !== 0) return { ...result, detail: fetched.err };
  try {
    // From here on by commit id, so that everything below is about the same two commits.
    const [gitDir = '', here = '', there = ''] = lines(git.ask('rev-parse', '--git-dir', 'HEAD', THERE, '--'));
    [result.here, result.there] = [here.slice(0, SHORT), there.slice(0, SHORT)];
    const [mine, theirs] = commitsBetween(git, here, there);
    result.branch = git.ask('branch', '--show-current');
    result.incoming = sideOf(git, theirs, here, there);
    result.outgoing = sideOf(git, mine, there, here);
    result.uncommitted = pathsIn(git.ask(...STATUS));

    if (UNFINISHED.some((name) => existsSync(resolve(root, gitDir, name)))) return { ...result, state: 'unfinished' };
    if (result.branch !== BRANCH) return { ...result, state: 'branch' };
    if (theirs.length === 0) return { ...result, state: mine.length > 0 ? 'ahead' : 'same' };
    if (result.uncommitted.length > 0) return { ...result, state: 'dirty' };
    if (mine.length > 0) return { ...result, state: 'diverged', conflicts: conflictsIn(git, here, there) };
    if (!update) return { ...result, state: 'behind' };
    result.inUse = heldOpen(root, git.ask('diff', '--name-only', '-z', '--no-renames', '--diff-filter=MDT', here, there).split('\0').filter(Boolean));
    if (result.inUse.length > 0) return { ...result, state: 'locked' };

    // Only straight ahead, and not over a file that git ignores here but the other side has added.
    const moved = git.run(['merge', '--ff-only', '--no-overwrite-ignore', '--quiet', there]);
    if (moved.code === 0) return { ...result, state: 'updated' };
    // Nothing was uncommitted a moment ago, so whatever is now had been replaced already when git broke off.
    const uncommitted = pathsIn(git.run(STATUS).out);
    return { ...result, state: uncommitted.length > 0 ? 'halfway' : 'refused', uncommitted, detail: moved.err || moved.out };
  } catch (error) {
    return { ...result, detail: (error as Error).message };
  }
}
