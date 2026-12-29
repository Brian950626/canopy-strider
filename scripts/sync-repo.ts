/**
 * npm run sync [-- --notify]      npm run sync:check
 *
 * Fetches, compares this copy with origin/master, prints and saves a report, and updates when nothing
 * can get lost (repoSync.ts). With --check it only compares. --notify is for the scheduled run
 * (sync-schedule.ts), which nobody watches: a Windows notification when something new has come in.
 */
// @ts-expect-error the project has no @types/node, and these calls are all of Node this uses
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
// @ts-expect-error see above
import process from 'node:process';
import { syncRepo } from './repoSync.ts';
import { headline, reportOf } from './syncReport.ts';
import { notify } from './windows.ts';

const REPORTS = 'sync-reports';
const LATEST = `${REPORTS}/latest.md`;
const firstLine = (text: string) => text.slice(0, text.indexOf('\n'));

const args = process.argv.slice(2) as string[];
const result = syncRepo(process.cwd(), { update: !args.includes('--check') });
const now = new Date().toLocaleString('sv-SE'); // the one locale that writes 2026-12-29 18:05:12
const report = reportOf(result, now.slice(0, 16));
const text = report.slice(firstLine(report).length + 1);
const last = existsSync(LATEST) ? (readFileSync(LATEST, 'utf8') as string) : '';
// What you have been told so far. A run that could not compare, just after waking up for one, has nothing to add to that.
const note = result.state === 'failed' && last ? firstLine(last) : firstLine(report);

// latest.md is always the last run; a difference also gets a file of its own, which stays when latest.md moves on.
const differs = result.incoming.commits.length + result.outgoing.commits.length > 0;
const file = differs ? `${REPORTS}/${now.slice(0, 10)}_${result.here}-${result.there}.md` : LATEST;
mkdirSync(REPORTS, { recursive: true });
for (const path of new Set([LATEST, file])) writeFileSync(path, `${note}\n${text}`);

console.log(`${text}\n結果：${headline(result)}\n報告：${file}`);
if (args.includes('--notify') && result.incoming.commits.length > 0 && note !== firstLine(last)) notify('樹冠風行者：同步', headline(result));
if (['refused', 'halfway', 'failed'].includes(result.state)) process.exitCode = 1;
