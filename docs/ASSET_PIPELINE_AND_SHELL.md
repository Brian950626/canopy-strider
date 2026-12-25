# 素材管線、繪圖盤點與桌面殼方案

這份文件記錄三件事：圖檔上線前要跑的步驟、`src/rendering/` 目前怎麼畫（以及哪些值得改成 shader），還有要做桌面版時的分層方案。桌面版**目前只是提案**，沒有安裝任何東西。

## 1. 素材管線

所有工具都在 `scripts/`，只用 Node 內建功能，沒有加任何套件。

| 步驟 | 指令 | 做什麼 | 會改檔嗎 |
|---|---|---|---|
| 裁切 | `npm run slice -- <精靈表.png> scripts/aoi.sheet.json [動作]` | 把精靈表切成一格一格，尺寸與軸心照 `assets.config.json` | 會，寫進 `public/assets/characters/` |
| 檢查 | `npm run assets:check` | 檔名、尺寸、比例、透明度、左右或上下接縫、檔案大小 | 不會 |
| 壓縮（試算） | `npm run assets:optimize` | 縮到欄位需要的尺寸、清掉全透明像素裡藏的顏色、重新壓縮，只列出能省多少 | 不會 |
| 壓縮（寫入） | `npm run assets:optimize -- --write` | 同上並寫回。原檔先留一份在 `assets-original/`（不進 git） | 會 |
| 壓縮（減色） | `npm run assets:optimize -- --colors 256 --write` | 另外降到最多 256 色 | 會 |
| 建置 | `npm run build` | 自動先跑一次檢查，再做型別檢查和打包 | 只寫 `dist/` |

- 檢查發現問題**不會擋住建置**：不能用的圖，遊戲會改用程式畫。想在自動建置時擋下來，用 `npm run assets:check -- --strict`。
- 後面可以加部分路徑，只處理那幾張，例如 `npm run assets:optimize -- species/banyan`。
- 每個欄位的大小上限在 `assets.config.json` 的 `budget`。

**現況（2026-12-25）**：使用中 27 張、缺 14 張（由程式畫），共 2194 KB，全部符合。PNG 部分試算：無失真 612 → 608 KB；減到 256 色 612 → 183 KB，平均每個色版差約 0.5／255。兩種都還**沒有寫入**。

**限制**：Node 沒有 WebP 編碼器，所以 WebP 只檢查、不重壓。真的需要時再考慮加 `sharp`，它是會編譯原生程式的套件，要先評估。

## 2. `src/rendering/` 盤點

原則：不會變的東西只畫一次；每幀重畫的只有畫面內的東西。樹後面的一切由 `BackdropPass` 先畫到一張沒有反鋸齒的紋理，再一次貼上。

瓶頸是「重複塗色」，不是三角形數量，也不是 CPU：加上 `BackdropPass` 之前，1080p 的一格畫面會被塗 16～21 次。加新的半透明大圖層前，先想能不能放進背景那一層。

| 類別 | 模組 | 做法 |
|---|---|---|
| 只畫一次 | `TreeRenderer`、`TreeStack`、`BranchDetail`、`Shading`、`TreePictures`、`CrownRenderer` | 一段樹出現時畫一次，離開時銷毀 |
| 只算一次的小紋理 | `NoiseTextures`（木紋、霧）、`SoftShapes`（柔邊）、`Foliage`（葉叢）、`Conifer`（杉樹冠層）、`LeafClumps`（登頂樹冠的葉簇） | 第一次用到時計算，之後重複貼；樹冠用的在載入時先做好 |
| 只移動、換色 | `ParallaxBackground`、`BackdropPictures`、`HazeRenderer`、`CloudSeaRenderer`、`CrownLight`（只在樹頂附近） | 平鋪紋理或柔邊小圖的位移和染色 |
| 每幀重畫 | `WeatherRenderer`（雨、雪、草）、`StreamRenderer`、`UpdraftRenderer`、`AirflowSight`、`HazardRenderer`、`CollectibleRenderer`、`SpecialAnchorRenderer`、`BuffRenderer`、`PotionRenderer`、`PlayerRenderer` | Graphics，只畫畫面內的 |
| HUD | `src/ui/HudPanel`、`ProgressHud`、`EndlessHud`、`ComboHud` | 面板是 HTML，只有數值變了才更新；高度條是 Graphics |

**關於 shader**：`SPEC.md` 規劃了 `rendering/shaders/`，但專案裡目前**沒有自訂 shader**。這次的木紋、苔蘚、氣壓霧都改用「算一次的小紋理」，理由是 WebGPU 和 WebGL2 完全一致、不必維護 WGSL 與 GLSL 兩份，也能在沒有瀏覽器的測試裡直接驗算。

往後值得做成 shader 的，依效益排序：

1. **雨和雪**（`WeatherRenderer`）：現在每幀重建上百條線。改成一張全螢幕四邊形，由 shader 算位置，CPU 幾乎不用動。
2. **葉叢隨風擺動**（`TreeRenderer` 的樹冠）：現在是靜止的。頂點位移就夠，風的數值直接從 `WindField` 傳入。
3. **沼澤水面反光**：純視覺，放最後。

每一項都要同時提供 WGSL 與 GLSL，並在 `render.config.json` 留一個關閉開關，關掉時回到現在的畫法。

## 3. 桌面殼（可選，尚未安裝）

建議用 **Tauri 2**：它使用系統內建的網頁元件，安裝檔比 Electron 小很多，而這個遊戲本來就是一包靜態檔案。

### 分層

```text
遊戲（src/，完全不知道自己在哪裡執行）
   │  只透過瀏覽器標準功能：localStorage、Web Audio、Canvas
   ▼
建置結果 dist/          ← 網頁版直接放上主機，就是現在這樣
   ▼
src-tauri/（只有視窗設定）← 桌面版，遊戲程式碼一行都不用改
```

規則：`src/` 不可以 import 任何 Tauri 套件。以後若要存檔到檔案或接成就系統，先在 `src/core/` 定義介面，瀏覽器版和桌面版各寫一份實作。

### 設定重點

`src-tauri/tauri.conf.json`：

```json
{
  "build": {
    "beforeDevCommand": "npm run dev",
    "devUrl": "http://localhost:5173",
    "beforeBuildCommand": "npm run build",
    "frontendDist": "../dist"
  }
}
```

`vite.config.ts` 需要加三項：`clearScreen: false`、`server.strictPort: true`、`server.watch.ignored: ['**/src-tauri/**']`。

### 需要先準備的

- **Windows**：Rust、Microsoft C++ Build Tools、WebView2（Windows 11 已內建）。
- **macOS**：Xcode 指令工具，網頁元件是 WKWebView。
- **Linux**：WebKitGTK。官方文件提到部分顯示卡會有空白或閃爍的視窗。

### 風險與做法

- 各系統的網頁元件是否支援 WebGPU **沒有實測過**。遊戲本來就會自動退回 WebGL2，所以桌面版以 WebGL2 為底線，WebGPU 當作加分。
- 瀏覽器版和桌面版的 `localStorage` 是分開的，紀錄不會互通。

### 建議步驟

1. 先在 Windows 做一個只有視窗的外殼，確認 60 fps、聲音、存檔、全螢幕。
2. 沒問題再處理圖示、安裝檔與程式簽章。
3. macOS 與 Linux 各自實測後才對外提供。

資料來源：[Tauri + Vite](https://v2.tauri.app/start/frontend/vite/)、[事前準備](https://v2.tauri.app/start/prerequisites)、[網頁元件版本](https://v2.tauri.app/reference/webview-versions/)、[Linux 繪圖問題](https://v2.tauri.app/develop/debug/linux-graphics/)、[WebGPU 討論](https://github.com/tauri-apps/tauri/issues/6381)
