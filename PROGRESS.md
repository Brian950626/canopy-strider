# PROGRESS.md — 交接狀態紀錄

## 里程碑 2：玩家狀態機 + VerletRope 藤蔓擺盪（2026-12-20）

### [已完成]
- `src/core/InputManager.ts`：鍵盤＋滑鼠。DOM 事件只會排入佇列，每個固定步長開頭的 `beginStep(dt)` 才套用，所以一幀跑 3 步或 0 步都不會掉輸入或重複觸發。按鍵進入 `input.bufferTime` 秒的緩衝（跳躍緩衝、抓鉤緩衝）。同一動作可綁多個鍵；視窗失焦時全部放開；抓鉤只接受畫布上的點擊（點 DevPanel 不會射出藤蔓）。按鍵：A/D 或 ←/→ 移動、Space 跳、W/S 收放藤蔓、S 在樹枝上往下穿、**滑鼠左鍵按住＝勾住並擺盪，放開＝鬆手**
- `src/physics/CollisionSystem.ts`：沼澤是實心半平面；樹枝頂緣是單向平台（由下往上可穿過、由上落下才著地）；樹幹不是實體（2.5D，玩家畫在樹幹前面）
- `src/physics/VerletRope.ts`：藤蔓質點鏈，兩端每步釘在錨點與玩家手上，中間質點受重力、保留 Verlet 慣性，只抗拉伸。鬆弛時會下垂、甩動；接近繃緊時（`rope.straightenFrom`）融合到弦線上，避免「繃緊卻彎著」。**只負責畫面**，不會把能量灌回玩家
- `src/entities/player/`
  - `PlayerStateMachine.ts`：每步最多一次轉換（先 exit 再 enter），有轉換監聽與狀態計時
  - `PlayerEntity.ts`（純模擬，無 Pixi）＋ `PlayerContext.ts`（所有可變狀態）＋ `PlayerMotion.ts`（共用移動函式）＋ `Grapple.ts`（`pickAnchor`：選游標附近、射程內、且不比 `swing.minLength` 近的錨點）
  - `states/GroundedState.ts`：跑、跳（緩衝）、S 下穿樹枝、走出邊緣才給**土狼時間**
  - `states/AirborneState.ts`：下落重力倍率、可變跳高（只限真正的跳躍）、土狼跳、空中轉向不會煞住擺盪拋出的速度
  - `states/SwingingState.ts`：藤蔓是**單向彈簧-阻尼**（只在被拉長時出力，力沿錨點方向），以 `swing.substeps` 個子步做半隱式 Euler。中心力不改變角動量，所以自由擺盪不掉能量；**W 收繩縮短半徑時切線速度自然變成 r₀/r 倍**（SPEC 的「半徑收縮累積動能」）。**`swing.tension`（擺盪張力）**＝ 彈簧角頻率 tension/h，1 幾乎不可伸長，越低越像彈力繩；`stretchDamping` 是隱式求解的阻尼比，任何值都穩定。擺盪時忽略樹枝、沼澤仍是實心；A/D 在空中是推盪、站在沼澤上是走路
- `src/rendering/Camera.ts`：改為 2D，以 `1 - e^(-k·dt)` 平滑跟隨玩家（`camera.followSharpness`），並往上預留 `camera.lookAhead`；auto-pan 保留為除錯開關
- `src/rendering/PlayerRenderer.ts`：程序化風行者（斗篷、兜帽、會隨速度飄的圍巾）、藤蔓（畫在角色前方）、準心（目標錨點）、淡色射程圈；全部在插值位置繪製
- `src/debug/DevPanel.ts`：最上方新增 **Feel 資料夾：「擺盪張力 tension」與「土狼時間 coyote」滑桿**；另有 Player（含 Respawn 按鈕、input 緩衝）、Swing（含 grapple、rope 子資料夾）、Camera 的 follow 開關／跟隨銳利度／lookAhead；Stats 增加 player state、speed、player alt、vine length；Render style 的顏色欄位自動變成色票
- 設定檔新增：`physics.config.json` 的 `input`／`player`／`swing`／`grapple`／`rope`，`world.config.json` 的 `camera.followSharpness`／`lookAhead`，`render.config.json` 的 `player`／`rope`／`aim`
- `src/main.ts`：串接以上模組。dev 模式下有 `window.__game`（player、camera、input、aim、config）供 Playwright／Antigravity 自動驗收使用，production build 不包含
- **測試**：139 個（新增 86 個：InputManager 12、VerletRope 9、CollisionSystem 11、PlayerStateMachine 7、Grapple 5、PlayerEntity 36、Camera 6）。全部先紅後綠；另用突變測試確認「拿掉土狼時間」「沒按住也能勾」「擺盪多加阻力」都會被測試抓到。`tsc` strict 與 `vite build` 通過
- **Antigravity 交叉審查後修正**（每項都先寫會失敗的測試或在瀏覽器重現）：在 DevPanel 輸入框打完數字再點畫布，焦點會卡在輸入框、遊戲按鍵全部失效（畫布 pointerdown 的 preventDefault 擋掉了焦點轉移）；土狼時間少算一步；dropThroughTime 小於一步時落回同一根樹枝、設 0 時永不解除；重生後殘留土狼跳與下穿狀態；撞到沼澤邊界速度沒歸零；收繩卡到 minLength 那個子步仍以全速拉；勾住那一步 aimTarget 未清；補上 pointercancel
- **瀏覽器實測**（Playwright，WebGPU，60 fps，主控台 0 錯誤 0 警告）：瞄準顯示準心 → 按住左鍵勾住（繩長 459）→ W 收繩到 273、離地 186 px → A 推盪 → 放開變 airborne → 落地 grounded；跳起後在上升途中勾住，可看到鬆弛藤蔓下垂

### [待驗證]（請在你自己的瀏覽器確認手感）
- **擺盪張力**：`?debug=true` → Feel → 調「擺盪張力」後勾同一根約 200 px 的藤蔓，瀏覽器實測最大拉伸：1.00 → 0.6 px（硬繩）、0.10 → 8 px（微彈）、0.03 → 58 px（彈力藤）。再把 Swing → `stretchDamping` 從 1 降到 0.2 會拉到 93 px 並來回彈。有手感的區間集中在 0.02–0.15，若覺得滑桿太敏感，可改成對數刻度
- **土狼時間**：走出樹枝邊緣後立刻按 Space，100 ms 內仍可起跳；把「土狼時間」拉到 0 後就跳不起來
- **動能擺盪**：勾住後按住 W 收繩，擺盪應明顯變快；在擺到前方高點前放開左鍵，角色應沿切線被拋出、圍巾往反方向飄
- **跳躍高度（已決定）**：試玩後採用 Antigravity 的建議，`player.jumpSpeed` 改為 700，跳躍頂點約 94 px（離散積分實際約 100 px），低於樹枝最小間距約 136 px，往上爬必須用抓鉤。請確認站在沼澤上跳不到第一根樹枝（海拔 380）
- **從地面勾住**：站在地上勾住時繩子剛好繃緊，角色不會自己離地；要按 W 收繩或往反方向跑才會盪起來。是否要加「勾住時自動拉起」由你試玩後決定
- **DevPanel 極值（已知、未修）**：站在平台上把 Player → height 一次加大超過 groundSnap（12 px）會穿過腳下平台；headRadius 大於身高一半時斗篷會畫成負高度。只影響除錯滑桿的極端值
- **樹枝根部**：樹枝最內側埋在樹幹裡，沿樹枝往樹幹走會在樹幹前方掉下去（因為樹幹不是實體）

### [下一步]
- **單一職責任務：`GlidingState` + `src/physics/WindField.ts`**（放開藤蔓後按住 Space 展開滑翔翼、柏林噪音陣風與上升熱氣流），參數加進新的 `src/config/abilities.config.json` 並在 DevPanel 開放
- 之後：`DashingState`（風之能量衝刺）、手把支援（InputManager 已預留 `InputReader` 介面）、`JuicyEffects`（頓幀、擠壓拉伸）

---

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

### [下一步]（已於里程碑 2 完成）
- **單一職責任務：`src/core/InputManager.ts` + `src/entities/player/`（`PlayerEntity`、`PlayerStateMachine`、`GroundedState`、`AirborneState`）**
  - 重力、跑速、跳躍初速、土狼時間、Input Buffer 長度等參數加進 `physics.config.json`，並在 DevPanel 開放調整
  - 先完成在沼澤地面與樹枝上走跳，再進行 `VerletRope` + `SwingingState`
  - 鏡頭改為跟隨玩家（保留 auto-pan 當除錯開關）
