/** What a sync run (repoSync.ts) has to say: in one line, as steps to take, and as a whole report in Markdown. */
import type { Side, SyncResult } from './repoSync.ts';

export function headline({ state, branch, here, there, incoming, outgoing, uncommitted, inUse }: SyncResult): string {
  const [theirs, mine, loose] = [incoming.commits.length, outgoing.commits.length, uncommitted.length];
  const news = theirs > 0 ? `GitHub 多 ${theirs} 筆提交，但` : '';
  switch (state) {
    case 'same':
      return loose > 0 ? `兩邊的提交一樣，但這台有 ${loose} 個檔案的改動還沒提交。` : '兩邊一樣，沒有要更新的。';
    case 'ahead':
      return `這台比 GitHub 多 ${mine} 筆提交，還沒推上去${loose > 0 ? `；另有 ${loose} 個檔案的改動還沒提交` : ''}。`;
    case 'behind':
      return `GitHub 比這台多 ${theirs} 筆提交，可以直接更新。`;
    case 'updated':
      return `已更新：${here} → ${there}，共 ${theirs} 筆提交、${incoming.files.length} 個檔案。`;
    case 'unfinished':
      return `沒有更新：${news}這台有一個合併或 rebase 還沒做完。`;
    case 'branch':
      return `沒有更新：${news}這台${branch ? `在 ${branch} 分支` : '不在任何分支上'}，不是 master。`;
    case 'dirty':
      return `沒有更新：${news}這台有 ${loose} 個檔案的改動還沒提交。`;
    case 'diverged':
      return `沒有更新：兩邊各有對方沒有的提交（GitHub 多 ${theirs} 筆，這台多 ${mine} 筆）。`;
    case 'locked':
      return `沒有更新：${news}要更新的檔案有 ${inUse.length} 個正被其他程式使用。`;
    case 'refused':
      return '沒有更新：git 拒絕了這次更新。';
    case 'halfway':
      return `只更新了一半：${loose} 個檔案已經換掉，其餘還是舊的。`;
    case 'failed':
      return '沒有比對：git 沒有完成，什麼都沒有動。';
  }
}

export function nextSteps({ state, branch, incoming, outgoing, uncommitted, inUse, conflicts }: SyncResult): string[] {
  const [mine, loose] = [outgoing.commits.length, uncommitted.length];
  switch (state) {
    case 'same':
      return loose > 0 ? ['要讓另一台拿到：先提交，再 `git push`。'] : [];
    case 'ahead':
      return [`要讓另一台拿到：\`git push\`。${loose > 0 ? '還沒提交的改動不會一起上去。' : ''}`];
    case 'behind':
      return ['要更新：`npm run sync`。'];
    case 'updated':
      return incoming.files.some((file) => file.path === 'package-lock.json') ? ['套件有變，請跑一次 `npm install`。'] : [];
    case 'unfinished':
      return ['先執行 `git status`，照它的說明完成或放棄，再跑一次 `npm run sync`。'];
    case 'branch':
      return [
        ...(branch === '' && mine > 0 ? [`這裡有 ${mine} 筆提交不屬於任何分支，先給它們一個名字，才不會找不到：\`git switch -c 新分支名\`。`] : []),
        '回到 master 再更新：`git switch master`，然後 `npm run sync`。',
      ];
    case 'dirty':
      return [`先把改動收起來，更新後再放回來，依序執行：\`git stash -u\`、\`${mine > 0 ? 'git merge origin/master' : 'npm run sync'}\`、\`git stash pop\`。`];
    case 'diverged':
      if (conflicts === null) return ['沒辦法先試合併（git 太舊），請先看過下面兩邊的提交再決定。'];
      if (conflicts.length === 0) return ['試合併過，沒有衝突。要合併：`git merge origin/master`，確認遊戲正常後再 `git push`。'];
      return [`兩邊改到同一個地方，合併時要自己決定留哪一邊：${conflicts.join('、')}。`, '開始合併：`git merge origin/master`。想放棄：`git merge --abort`。'];
    case 'locked':
      return [`關掉正在使用它們的程式，再跑一次 \`npm run sync\`：${inUse.join('、')}。`];
    case 'refused':
      return ['照下面 git 的說明處理（通常是把列出的檔案改名或移走），再跑一次 `npm run sync`。'];
    case 'halfway':
      return [
        '原因在下面 git 的訊息裡，先排除它。',
        '再把換到一半的檔案收起來，重新更新，依序執行：`git stash -u`、`npm run sync`。',
        '收起來的應該只有這次更新的一部分。用 `git stash show -u` 看過，確定沒有自己的改動，才用 `git stash drop` 丟掉。',
      ];
    case 'failed':
      return ['原因在下面 git 的訊息裡。最常見的是沒有網路，或還沒有照 `docs/SYNC.md` 設定 origin。'];
  }
}

const list = (items: string[]) => (items.length > 0 ? items.map((item) => `- ${item}`).join('\n') : '沒有。');

const section = (title: string, { commits, files, stat }: Side) =>
  commits.length === 0
    ? `## ${title}\n\n沒有。`
    : [
        `## ${title}：${commits.length} 筆，${files.length} 個檔案`,
        list(commits.map((c) => `\`${c.id}\` ${c.date}　${c.author}　${c.subject}`)),
        `變更的檔案：\n\n${list(files.map((file) => `${file.change}　${file.path}`))}`,
        `差異摘要：\n\n\`\`\`text\n${stat}\n\`\`\``,
      ].join('\n\n');

/** The first line is for the next run: as long as it stays the same there is nothing new to tell. */
export function reportOf(result: SyncResult, when: string): string {
  const { state, branch, here, there, incoming, outgoing, uncommitted, detail } = result;
  const steps = nextSteps(result);
  const compared = state !== 'failed';
  return [
    `<!-- ${state} ${here} ${there} -->\n# 同步報告　${when}`,
    `**${headline(result)}**`,
    ...(steps.length > 0 ? [`接下來：\n\n${list(steps)}`] : []),
    ...(detail ? [`git 的訊息：\n\n\`\`\`text\n${detail}\n\`\`\``] : []),
    ...(compared
      ? [
          list([`這台（${branch || '不在任何分支上'}）：\`${here}\``, `GitHub（origin/master）：\`${there}\``]),
          section('GitHub 上的新提交', incoming),
          section('這台還沒推上去的提交', outgoing),
          `## 這台還沒提交的改動\n\n${list(uncommitted)}`,
        ]
      : []),
  ].join('\n\n') + '\n';
}
