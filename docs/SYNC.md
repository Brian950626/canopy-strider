# 兩台電腦同步

兩台電腦透過 GitHub 交換進度：一台 `git push`，另一台執行 `npm run sync`，就會抓取、比對、更新。

公開倉庫：<https://github.com/Brian950626/canopy-strider>

## 1. 平常的步驟

**在改東西的那台**

1. 開始前先執行 `npm run sync`，從最新的版本開始改。
2. 改完、測試過，再提交：`git add -A`，`git commit -m "說明"`。
3. `git push`。

**在另一台**

1. 想先看有什麼不同：`npm run sync:check`。只比對，不改任何檔案。
2. 更新：`npm run sync`。
3. 報告提到套件有變時，再執行 `npm install`。

## 2. 結果是什麼意思

每次都會印出報告，並存到 `sync-reports/`（不進 git）。`latest.md` 是最近一次的結果；有差異時另外留一份，檔名是日期加兩邊的提交編號。報告裡有兩邊的提交、變更的檔案和差異摘要。這些檔案可以隨時刪除。

| 結果 | 發生什麼事 | 接下來 |
|---|---|---|
| 兩邊一樣 | 沒有要更新的 | 不用做什麼 |
| 已更新 | 這台已經是最新的 | 套件有變才要 `npm install` |
| 兩邊的提交一樣，但有改動還沒提交 | 另一台還拿不到這些改動 | 提交後 `git push` |
| 這台比 GitHub 多 N 筆提交 | 還沒推上去 | `git push` |
| 沒有更新：改動還沒提交 | 停下來，檔案都沒動 | 依序 `git stash -u`、`npm run sync`、`git stash pop` |
| 沒有更新：兩邊各有對方沒有的提交 | 停下來。報告會說試合併有沒有衝突、是哪些檔案 | `git merge origin/master`，確認遊戲正常後 `git push`；想放棄合併用 `git merge --abort` |
| 沒有更新：合併或 rebase 還沒做完 | 停下來 | `git status` 會說明怎麼完成或放棄 |
| 沒有更新：不在 master | 停下來 | `git switch master`，再 `npm run sync` |
| 沒有更新：檔案正被其他程式使用 | 停下來，檔案都沒動。報告會列出是哪些檔案 | 關掉那個程式，再 `npm run sync` |
| 沒有更新：git 拒絕了 | 通常是這台有一個被忽略的檔案，和新檔案同名 | 照報告裡 git 的訊息，把那個檔案改名或移走 |
| 只更新了一半 | 很少見：git 在更新途中被中斷，例如磁碟滿了 | 照報告的步驟，把換到一半的檔案收起來，再更新一次 |
| 沒有比對 | 連不上 GitHub、還沒設定 origin，或 GitHub 上沒有 `master` | 看報告裡 git 的訊息；要設定 origin 看第 4 節 |

它只會「直接往前更新」。它不會 push、合併、stash 或強制覆蓋；需要您決定的時候就停下來。

## 3. 背景檢查（Windows 工作排程器）

預設是關的，每台電腦各自決定要不要開。

| 要做什麼 | 指令 |
|---|---|
| 啟用，每 30 分鐘一次 | `npm run sync:on` |
| 改成每 60 分鐘 | `npm run sync:on -- 60`（5～1440 分鐘） |
| 停用並移除 | `npm run sync:off` |
| 看上次和下次的時間（PowerShell） | `Get-ScheduledTaskInfo 'Canopy Strider sync'` |

- 登入後才會執行，沒有視窗，用電池時也會跑。睡眠時錯過的，醒來會補跑一次。
- GitHub 有新提交時，會跳一則 Windows 通知，說明已經更新，或為什麼停下來。同一件事只通知一次。
- 沒有網路時不會通知，下一次再試。想確認它有沒有在跑，看 `sync-reports/latest.md` 的時間。
- 搬動專案資料夾或改名之後，要再執行一次 `npm run sync:on`。

也可以打開 Windows 的「工作排程器」，在「工作排程器程式庫」找到 `Canopy Strider sync`，按右鍵停用或刪除。

## 4. 第一次在另一台電腦設定

需要先安裝 Git 和 Node.js 22.12 以上的 LTS 版本。

```powershell
git clone https://github.com/Brian950626/canopy-strider.git
cd canopy-strider
git config user.name "您的名字"
git config user.email "您的 GitHub 信箱"
npm install
npm run dev
```

- 姓名和信箱會出現在公開的提交紀錄裡。不想公開信箱，可以改用 GitHub 提供的 noreply 信箱（GitHub 網站的 Settings → Emails）。
- 抓取不用登入。第一次 `git push` 才需要登入 GitHub：照跳出的視窗登入，或先執行 `gh auth login`。

## 5. 不會同步的東西

這些只留在原本的電腦：`node_modules/`、`dist/`、`.playwright-mcp/`（檢查用的截圖和腳本）、`assets-original/`、`sync-reports/`，還有放在專案外的原圖和待驗收草稿。
