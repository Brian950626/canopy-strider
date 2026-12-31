# 樹冠風行者 / Canopy Strider

在瀏覽器裡玩的 2.5D 垂直攀爬動作遊戲。玩家是林間風行者「葵」，用藤蔓擺盪、乘風滑翔，從幽暗的根部沼澤一路爬到雲海上的樹頂。

*A 2.5D vertical climbing action game for the browser: swing on vines, glide on the wind, and climb from a dark swamp to a treetop above the clouds.*

**線上遊玩：<https://brian950626.github.io/canopy-strider/>**

用瀏覽器打開就能玩，不用安裝。電腦用鍵盤和滑鼠；手機和平板會自動出現螢幕上的搖桿和按鍵，直向、橫向都可以。網址後面加上 `?mode=endless` 會直接進入無盡模式。

- **經典模式**：爬到樹頂就完成。有古榕、螺旋千尋杉、風洞巨木三種樹，枝條和地形各不相同。
- **無盡模式**：樹會一直往上長，越高越難。最高海拔、最長連段等紀錄存在瀏覽器裡。
- **四個高度帶**：根部沼澤、琥珀瀑布林、迷霧風暴雲杉、雲海日出之巔，天氣也跟著變。
- **能力**：沿路收集「風之種子」，4 顆解鎖二段衝刺，8 顆解鎖滑翔氣流視覺化。

用 TypeScript、Vite 和 PixiJS v8 製作，優先使用 WebGPU，不支援時自動改用 WebGL2。圖片都是選用的，缺圖的部分由程式畫；音效由 Web Audio 即時合成。

## 操作

### 電腦

| 按鍵 | 動作 |
|---|---|
| `A` `D` 或 `←` `→` | 移動；掛在藤蔓上時用來擺盪 |
| 空白鍵 | 跳躍；在空中按住是滑翔 |
| 滑鼠左鍵 | 游標靠近錨點時按住，勾出藤蔓；放開就鬆手 |
| `W` `S` 或 `↑` `↓` | 收短、放長藤蔓 |
| `Shift` 或滑鼠右鍵 | 在空中衝刺，方向看當時按住的移動鍵；會消耗風之能量 |
| `M`、`H` | 靜音、隱藏操作提示 |
| `R`、`N`、`E` | 在結算畫面：再爬一次、換一棵樹、切換經典／無盡模式 |

### 手機和平板

| 螢幕上的按鍵 | 動作 |
|---|---|
| 搖桿（左下角，拇指按哪裡就從哪裡推） | 左右推：移動；掛在藤蔓上時用來擺盪。往上推收短藤蔓，往下推放長 |
| 藤蔓 | 按住，鉤住準星標出的枝條；放開就鬆手。也可以直接按住畫面上想鉤的枝條 |
| 跳躍 | 跳起；在空中按住是滑翔 |
| 衝刺 | 在空中朝搖桿的方向衝刺；會消耗風之能量 |
| 右上角的兩顆圓鈕 | 靜音、暫停。暫停後可以繼續或重新開始，切到別的 App 也會自動暫停 |

- 搖桿和按鍵可以同時按。螢幕小的時候鏡頭會自動拉遠，讓上面的枝條留在畫面裡。
- 遊戲會自己判斷要不要顯示觸控按鍵，例如觸控筆電預設是電腦版。想自己決定，就在網址加上 `?touch=1`（打開）或 `?touch=0`（關掉）。

目前還沒有支援手把。

## 本機啟動

需要 [Node.js](https://nodejs.org/) 22.12 以上的 LTS 版本。

```bash
git clone https://github.com/Brian950626/canopy-strider.git
cd canopy-strider
npm install
npm run dev
```

啟動後打開 <http://localhost:5173>。網址後面加上 `?mode=endless` 會直接進入無盡模式。

## 除錯面板

按 `~`（數字 1 左邊的鍵）打開或關閉，也可以在網址加上 `?debug=true`，一開始就打開；手機沒有 `~` 鍵，用這個方法。

- **看數值**：`Stats` 有幀率、繪圖引擎、玩家狀態、速度和高度。
- **跳到想看的地方**：`Environment · preview` 的 `Go: …` 會到各個高度帶；`Climb · seeds & summit` 的 `Go: summit (finish)` 會到樹頂。
- **在電腦上試觸控按鍵**：`觸控 Touch` 的「觸控模式」選「開」，用滑鼠就能按；搖桿和按鍵的大小、位置、透明度也在這裡調。
- **調整手感和畫面**：其他資料夾的滑桿對應 `src/config/` 的設定檔，拖動後馬上生效，重新整理就還原。
- **留下調好的數值**：按最下面的 `Export config JSON`，所有設定會複製到剪貼簿，再貼回對應的設定檔。

調過血量、危害、Buff 或難度之後，那一次的無盡模式紀錄不會列入。

## 測試與建構

| 指令 | 用途 |
|---|---|
| `npm run typecheck` | 型別檢查 |
| `npm run test` | 執行全部測試 |
| `npm run assets:check` | 檢查圖檔的檔名、尺寸、透明度、接縫和大小；缺圖不算錯 |
| `npm run build` | 依序做圖檔檢查、型別檢查，再建構到 `dist/` |
| `npm run preview` | 在本機看建構好的版本：<http://localhost:4173/canopy-strider/> |

## 網頁版自動部署

每次 push 到 `master`，GitHub 就會自動檢查型別、建構，再更新線上的版本。流程寫在 [.github/workflows/deploy.yml](.github/workflows/deploy.yml)；任何一步失敗就不會更新，線上維持原本的版本。

**第一次要先啟用 GitHub Pages**，只要做一次：

1. 在 GitHub 打開這個倉庫的 **Settings → Pages**。
2. 在 **Build and deployment** 的 **Source** 選 **GitHub Actions**。
3. 到 **Actions → Deploy to GitHub Pages**，按 **Run workflow**，分支選 `master`。跑完後就能打開上面的網址。

網頁版放在子路徑 `/canopy-strider/`，由 `vite.config.ts` 的 `PAGES_BASE` 決定，倉庫改名時要一起改。`npm run dev` 不受影響，仍然是 <http://localhost:5173>。

## 跨裝置同步

兩台電腦透過 GitHub 交換進度：一台 `git push`，另一台比對後更新。

| 指令 | 用途 |
|---|---|
| `npm run sync:check` | 只比對並存一份報告，不改專案的檔案 |
| `npm run sync` | 比對後更新到最新版本 |

這台有未提交的改動，或兩邊都有新提交時，`npm run sync` 會停下來說明原因，不會強制覆蓋。完整步驟、每種結果的意思和背景檢查，都在 [docs/SYNC.md](docs/SYNC.md)。

## 還沒完成的部分

- **7 張圖還是草稿**：琥珀瀑布林的光霧、雲海日出之巔的雲紗、螺旋千尋杉的針葉、風洞巨木的樹皮，以及三種樹的遠景剪影。草稿放在這個倉庫以外的地方，clone 下來不會有；在補上之前由程式畫，遊戲可以完整執行。
- **風流分數的獎勵還沒定案**：連續擺盪、乘熱氣流、衝刺會累積風流分數。目前分數只用來顯示和記錄，沒有獎勵；要不要換成能量或種子，等試玩後再決定。

## 其他文件

- [SPEC.md](SPEC.md)：遊戲規格與架構
- [PROGRESS.md](PROGRESS.md)：開發紀錄與下一步
- [public/assets/README.md](public/assets/README.md)：每張圖的檔名、尺寸與要求
- [docs/ASSET_PIPELINE_AND_SHELL.md](docs/ASSET_PIPELINE_AND_SHELL.md)：圖檔上線前的處理步驟，以及桌面版的提案

## 授權

[MIT License](LICENSE)，Copyright (c) 2026 Brian950626。
