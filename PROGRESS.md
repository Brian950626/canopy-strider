# PROGRESS.md — 交接狀態紀錄

## 里程碑 1：GameLoop + 基礎地形（2026-12-20）

### [已完成]
- **專案骨架**：`package.json`（`npm run dev` / `test` / `build` / `typecheck`）、`vite.config.ts`（Vite 6 + Vitest 5）、`tsconfig.json`（TypeScript 5.9 strict）、`index.html`
- **設定檔**（所有數值與顏色的唯一來源）
  - `src/config/physics.config.json`：迴圈參數 `fixedDt` = 1/60、`maxFrameTime`、`maxSubSteps`、`timeScale`
  - `src/config/world.config.json`：seed、樹幹、樹枝、沼澤、鏡頭
  - `src/config/biomes.config.json`：生態帶色票（目前只有 `rootSwamp` 根部沼澤）
  - `src/config/render.config.json`：明暗比例、透明度、線寬、解析度上限
  - `src/config/index.ts`：型別定義、`createConfig()`（可變的深拷貝）、`biomeAt()`
- `src/core/GameLoop.ts`：固定步長累加器，提供插值用的 alpha（[0,1)）。單幀超過 sub-step 上限時丟棄整步、保留殘差，避免 spiral of death。支援 `timeScale` 暫停／慢動作；`reset()` 會丟棄下一幀，供切回分頁時使用
- `src/core/SeededRandom.ts`（mulberry32）、`src/core/MathUtils.ts`
- `src/world/TreeGenerator.ts`：同一個 seed 產生同一棵樹，輸出純資料 `TreeData`
  - 樹幹：由下往上變細、根部外擴、雙正弦擺動
  - 樹枝：左右交錯、二次貝茲曲線彎曲、粗細漸變；末端無法離開樹幹，或伸到地面以下的樹枝會被捨棄
  - 抓鉤錨點：每根樹枝的末端（`tip`），長樹枝另有中段錨點（`mid`）；所有錨點都與樹幹保持 `minTipClearance` 的距離
  - `trunkAt()`：查詢任意高度的樹幹位置與寬度，之後給 CollisionSystem 用
- `src/rendering/TreeRenderer.ts`：PixiJS v8 Graphics 程序化繪製（樹幹假圓柱明暗、樹皮紋、樹枝下側陰影、沼澤與水波紋、錨點光圈），只在設定變更時重建幾何
- `src/rendering/Camera.ts`：以畫面中心的海拔表示位置，在 fixed update 中移動、render 時插值；auto-pan 也兼作 GameLoop 平滑度的探針
- `src/debug/DevPanel.ts`：Tweakpane v4。所有 config 欄位都有範圍限制的滑桿；可監看 FPS、渲染器、steps/frame、alpha、丟步時間；「Export config JSON」可匯出調好的值
- `src/main.ts`：串接以上模組；Pixi 優先使用 WebGPU，自動降級為 WebGL
- **測試**：`tests/` 共 53 個（Vitest），`tsc` strict 與 `vite build` 皆通過

### [待驗證]（請在你自己的瀏覽器確認手感）
- **插值平滑度**：開 `?debug=true` → Camera → 勾 `auto pan`，在 120/144 Hz 螢幕上應完全平滑；取消 `interpolation` 後，應看得出細微抖動
- **WebGL 降級**：在不支援 WebGPU 的瀏覽器（或關閉 WebGPU 旗標）中，Stats 的 `renderer` 應顯示 `webgl`，畫面一致
- **多次熱重載後的 FPS**：自動化測試時，同一個瀏覽器工作階段反覆重載 WebGPU 頁面後，曾出現 rAF 被節流到 1 Hz（主執行緒閒置、沒有 long animation frame；重開瀏覽器即恢復 60 fps）。請留意實際開發時是否出現
- **美術方向**：樹幹寬度、樹枝長度、配色是第一版程序化結果，需要人眼調整後用「Export config JSON」寫回設定檔

### [下一步]
- **單一職責任務：`src/core/InputManager.ts` + `src/entities/player/`（`PlayerEntity`、`PlayerStateMachine`、`GroundedState`、`AirborneState`）**
  - 重力、跑速、跳躍初速、土狼時間、Input Buffer 長度等參數加進 `physics.config.json`，並在 DevPanel 開放調整
  - 先完成在沼澤地面與樹枝上走跳，再進行 `VerletRope` + `SwingingState`
  - 鏡頭改為跟隨玩家（保留 auto-pan 當除錯開關）
