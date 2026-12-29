# 樹冠風行者 / Canopy Strider

在瀏覽器裡玩的 2.5D 垂直攀爬動作遊戲。玩家是林間風行者「葵」，用藤蔓擺盪、乘風滑翔，從幽暗的根部沼澤一路爬到雲海上的樹頂。

*A 2.5D vertical climbing action game for the browser: swing on vines, glide on the wind, and climb from a dark swamp to a treetop above the clouds.*

- **經典模式**：爬到樹頂就完成。有古榕、螺旋千尋杉、風洞巨木三種樹，枝條和地形各不相同。
- **無盡模式**：樹會一直往上長，越高越難。最高海拔、最長連段等紀錄存在瀏覽器裡。
- **四個高度帶**：根部沼澤、琥珀瀑布林、迷霧風暴雲杉、雲海日出之巔，天氣也跟著變。
- **能力**：沿路收集「風之種子」，4 顆解鎖二段衝刺，8 顆解鎖滑翔氣流視覺化。

用 TypeScript、Vite 和 PixiJS v8 製作，優先使用 WebGPU，不支援時自動改用 WebGL2。圖片都是選用的，缺圖的部分由程式畫；音效由 Web Audio 即時合成。

## 操作

| 按鍵 | 動作 |
|---|---|
| `A` `D` 或 `←` `→` | 移動；掛在藤蔓上時用來擺盪 |
| 空白鍵 | 跳躍；在空中按住是滑翔 |
| 滑鼠左鍵 | 游標靠近錨點時按住，勾出藤蔓；放開就鬆手 |
| `W` `S` 或 `↑` `↓` | 收短、放長藤蔓 |
| `Shift` 或滑鼠右鍵 | 在空中衝刺，方向看當時按住的移動鍵；會消耗風之能量 |
| `M`、`H` | 靜音、隱藏操作提示 |
| `R`、`N`、`E` | 在結算畫面：再爬一次、換一棵樹、切換經典／無盡模式 |

目前只支援鍵盤加滑鼠，還沒有支援手把。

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

按 `~`（數字 1 左邊的鍵）打開或關閉，也可以在網址加上 `?debug=true`，一開始就打開。

- **看數值**：`Stats` 有幀率、繪圖引擎、玩家狀態、速度和高度。
- **跳到想看的地方**：`Environment · preview` 的 `Go: …` 會到各個高度帶；`Climb · seeds & summit` 的 `Go: summit (finish)` 會到樹頂。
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
| `npm run preview` | 在本機看建構好的版本 |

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
