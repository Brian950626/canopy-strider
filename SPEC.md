# SPEC.md — 《樹冠風行者：千尋巨木》(Canopy Strider: The Endless Greatwood)

## 1. 專案願景與核心循環 (Core Loop)
一款具備唯美動態光影與真實物理手感的 2.5D 垂直攀爬動作冒險遊戲。玩家扮演林間風行者，從幽暗潮濕的巨木根部沼澤出發，利用「動能藤蔓抓鉤」與「風場滑翔翼」向上突破層層生態高度帶，在多變的山林氣候中尋找散落的「風之種子」，最終飛躍雲海抵達陽光樹冠之巔。

- **核心迴圈 (Core Loop)**：
  1. **觀察與預判**：在垂直卷軸中判讀樹枝錨點、上升熱對流與側風風向。
  2. **動能擺盪 (Swing)**：射出藤蔓抓鉤，透過半徑收縮與離心力累積動能。
  3. **釋放與滑翔 (Glide & Boost)**：抓準切線時機放開抓鉤，展開滑翔翼切入上升氣流，或消耗「風之能量」進行空中衝刺。
  4. **生態演進與成長**：收集「風之種子」解鎖高階能力（二段衝刺、雷電避雷針鉤爪、滑翔氣流視覺化），並觸發海拔高度帶的視覺與天氣轉場。

---

## 2. 技術棧與最新繪圖引擎鎖定 (Tech Stack & Version Lock)
為確保最高渲染效能（60+ FPS）、現代化著色器特效與高度模組化架構，本專案嚴格鎖定以下前端技術棧：

- **建構工具與語言**：Vite 6.x + TypeScript 5.x (Strict Mode)
- **核心渲染引擎**：**PixiJS v8**（優先啟用 **WebGPU Renderer**，並自動降級支援 WebGL2）。
  - *選用理由*：PixiJS v8 具備極高吞吐量的粒子容器（`ParticleContainer`）、原生濾鏡管線（`Filter` / Custom GLSL & WGSL Shaders）、圖層混合模式（Blend Modes），非常適合程序化繪製多層次光影森林與動態天氣。
- **物理與數學核心**：
  - 角色與擺盪物理：**自研確定性 2D 剛體與 Verlet 積分系統**（固定時間步長 Fixed Timestep `dt = 1/60s`，確保高幀率螢幕下物理手感一致，避免通用物理引擎在抓鉤擺盪時的數值抖動）。
  - 藤蔓繩索與披風布料：**Verlet Integration 質點彈簧鏈**。
- **程序化音效**：原生 **Web Audio API**（無外部音檔依賴，透過粉紅噪音濾波器模擬風聲/雨聲，FM 合成器生成抓鉤發射與風鈴收集音效）。
- **即時除錯面板**：**Tweakpane v4**（透過 URL 參數 `?debug=true` 或快捷鍵 `~` 切換顯示）。

---

## 3. 模組化專案目錄結構 (Modular Architecture)
嚴禁單一巨型檔案，所有系統必須依職責拆分：

```text
/src
├── config/
│   ├── physics.config.json      # 重力、擺盪張力、空氣阻力、土狼時間等純數值
│   ├── biomes.config.json       # 四大生態高度帶色票、霧氣濃度、粒子參數
│   ├── abilities.config.json    # 衝刺冷卻、滑翔升力係數、種子解鎖條件
│   ├── survival.config.json     # 血量、回血藥水、力氣、瘴氣下邊界、氣流帶、難度曲線
│   ├── hazards.config.json      # 怪物與危害，各樹種的組合權重
│   ├── buffs.config.json        # 五種 Buff 的效果、時間、出現高度
│   └── touch.config.json        # 觸控：搖桿死區、按鍵大小與位置、鏡頭拉遠、自動瞄準
├── core/
│   ├── GameLoop.ts              # 固定步長物理更新與變動步長渲染分離迴圈
│   ├── EventBus.ts              # 系統間解耦事件匯流排（觸發震動、音效、粒子）
│   ├── InputManager.ts          # 支援鍵盤/滑鼠/手把，內建 Input Buffering 佇列
│   └── TouchControls.ts         # 每根手指在做什麼：搖桿與按鍵轉成 InputManager 的動作（純計算）
├── entities/
│   └── player/
│       ├── PlayerEntity.ts      # 玩家物理本體與渲染容器
│       ├── PlayerStateMachine.ts# 有限狀態機管理器
│       ├── Stamina.ts           # 力氣：抓握、滑翔、衝刺消耗，落腳回復
│       ├── AutoAim.ts           # 觸控的「藤蔓」鍵該鉤哪個枝條（純計算）
│       └── states/              # 獨立狀態檔案
│           ├── GroundedState.ts
│           ├── AirborneState.ts
│           ├── SwingingState.ts
│           ├── GlidingState.ts
│           └── DashingState.ts
├── physics/
│   ├── VerletRope.ts            # 抓鉤藤蔓與披風布料模擬
│   ├── WindField.ts             # 柏林噪音 (Perlin Noise) 動態陣風與熱對流計算
│   └── CollisionSystem.ts       # 樹幹、樹枝錨點、氣流區空間雜湊碰撞檢測
├── world/
│   ├── TreeGenerator.ts         # 程序化分形樹幹、樹枝與可抓握節點生成器
│   ├── BiomeManager.ts          # 隨海拔 Y 軸平滑插值色票、背景視差與天氣狀態
│   ├── WeatherSystem.ts         # 晴朗、山嵐濃霧、雷雨（樹幹變滑＋落雷預警）、高空降雪
│   ├── SurvivalSystem.ts        # 統籌血量、危害、Buff、氣流帶與瘴氣
│   ├── Health.ts / KillPlane.ts / Difficulty.ts
│   └── Hazards.ts / Buffs.ts / Potions.ts / AirStreams.ts
├── rendering/
│   ├── ParallaxBackground.ts    # 5 層深度視差森林剪影與體積光 (God Rays)
│   ├── BackdropPass.ts          # 樹後面的一切先畫到一張紋理，省下反鋸齒的成本
│   ├── CrownShape.ts            # 樹頂收尖與樹冠的形狀（純計算，不改樹的資料）
│   ├── CrownRenderer.ts / LeafClumps.ts / CrownLight.ts # 樹冠繪製、葉簇紋理、天光與浮塵
│   ├── JuicyEffects.ts          # 頓幀 (Hitstop)、螢幕微震動、殘影拖尾、擠壓拉伸
│   └── shaders/                 # 自訂 PixiJS v8 着色器（風吹樹葉擺動、水面反光）
├── ui/                          # HTML 介面：狀態面板、結算、主題（木牌、鍵帽、三種字體、等寬數字）
│   ├── TouchLayer.ts / TouchLayout.ts # 觸控搖桿與按鍵；依螢幕大小、方向與安全區域排版（純計算）
│   └── PauseOverlay.ts / tap.ts # 觸控模式的暫停頁；手指點按鈕的判定
├── audio/
│   └── SoundSynthesizer.ts      # Web Audio API 動態風速音量與互動音效合成
└── debug/
    └── DevPanel.ts              # Tweakpane 即時物理參數滑桿與狀態機監控面板
```

---

## 4. 生存與難度規則 (Survival & Difficulty)
- **血量**：受傷後有短暫無敵；歸零即結算。**不會自己回復**，只能撿樹枝上的回血藥水瓶；滿血時不會喝掉，瓶子留在原地。藥水每隔一段高度一瓶，站在樹幹外側的樹枝上，並與 Buff 保持距離；一般模式登頂前的最後一小段不放。
- **力氣**：抓藤蔓、收放、滑翔、衝刺會消耗，海拔越高越費力；歸零會滑手，回到門檻才能再抓。
- **下邊界**：瘴氣跟著最高海拔上升、不會後退；無盡模式與雲海、山嵐取最高的一條。
- **危害必須可預判**：落石與雷擊一定先畫警示線，且標示寬度等於實際命中範圍；衝刺可以撞開甲蟲與胡蜂。
- **難度**：一般模式依高度分層、層間平滑過渡；無盡模式隨高度連續增加並有上限。調間距後仍須保證從地面爬得到頂（`tests/world/Species.test.ts`）。
- **結算後**：登頂或倒下的那一刻起，不再撿到種子，雷擊不再命中，也不再震動畫面。
- **樹冠只是外觀**：一般模式的樹頂收成尖、罩上樹冠，但碰撞、錨點、樹枝與登頂位置都不變，葉子也不會畫在踏面前面。
- **公平**：動過血量、危害、Buff 或難度的設定，該次無盡紀錄不列入。
