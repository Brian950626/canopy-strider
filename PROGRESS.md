# PROGRESS.md — 交接狀態紀錄

## 里程碑 8：特殊錨點與風流連段（2026-12-23）

延續里程碑 7 的拆分順序：地形拉開 → **特殊錨點與不落地連段（本段）** → 無盡模式。

### [已完成]
- **特殊錨點** `src/world/SpecialAnchors.ts`，設定在 `world.config.json` 的 `specialAnchors`，執行時即時讀取：
  - `placeSpecials` 用獨立的亂數流，從樹本身的錨點中挑選，所以不會移動任何樹枝。
    - 每個錨點最多一種。
    - 橫樑（缺口的起跳台和降落台）的錨點永遠不會被選。
  - **彈性藤芽 spring**（約 10%，海拔 400 以上）：
    - 至少掛 `springMinHang` 0.1 秒後放手，會沿擺盪方向加速 `springBoost` 420，再往上加 `springLift` 260。
    - 速度上限 `springMaxSpeed` 1500；原本就比上限快時，維持原本的速度。
    - 永遠不會往下加速。
    - 用過後要 `springRecharge` 3 秒重新捲起，這段時間只是普通錨點。
  - **限時枯枝 deadwood**（約 10%，海拔 900 以上，一根樹枝最多一個）：
    - 勾住後開始計時，`deadwoodBreakTime` 1.5 秒後斷掉。中途放手也會繼續計時。
    - 斷的時候還掛著：先發出 `deadwood:snap`，再切斷藤蔓。
    - 至少掛 `deadwoodMinHang` 0.25 秒再放手，算「逃脫」。一段裂痕只算一次。
    - 斷掉後無法再勾，`deadwoodRegrowTime` 4.5 秒後長回來。
  - **避雷銅花 rod**（`rodCount` 4 朵，只出現在雷雨帶，依海拔平均分成四段）：
    - 充電速度是 `rodChargeRate` 0.035 × 雷雨強度（每秒）。
    - 落雷預警時，如果銅花在預警點的 `rodAttractRadius` 220 以內，而且玩家在銅花的 `rodAttractHeight` 320 高度以內，就把落雷改到銅花身上（`WeatherSystem.redirectStrike`）。這時預警柱和雷都落在銅花上，銅花直接充滿，玩家不會被雷打到。
    - 勾住充滿的銅花會放電：`rodDischargeEnergy` 100 點風之能量，而且會突破落雷造成的回充暫停（`WindEnergy.charge`），並補回空中衝刺。
  - **玩家介面**：
    - `PlayerEntity` 新增 `setAnchors`（換可勾清單，不重生）、`dropVine`、`refreshAirDashes`。
    - `TreeRenderer.setHiddenAnchors`：特殊錨點不畫一般的圓點。
- **風流連段** `src/world/FlowCombo.ts`，設定在 `abilities.config.json` 的 `combo`：
  - **連段來源**：
    - 勾到新的錨點（再勾同一顆不算）。
    - 滑翔時進入熱氣流。離開氣流 `thermalRearmTime` 1 秒後才會再算。
    - 空中衝刺。
    - 藤芽彈射、枯枝逃脫、銅花放電。
  - **倍率**：
    - 跟前兩步都不同的動作加 `newKindStep` 0.5，否則只加 `repeatStep` 0.1，上限 `maxMultiplier` 5。
    - 所以「擺盪 → 熱氣流 → 衝刺」這種三拍節奏最划算，兩個動作來回刷不划算。
  - **結算**：分數 = 原始分 × 倍率。
    - 落地、`linkTimeout` 4 秒沒有新動作、或登頂時結算。登頂會在結算畫面出現前先結算。
    - 短於 `minLinks` 2 的連段不計分。
    - 滑翔乘在熱氣流裡時，計時暫停。
  - **中斷**：被雷打到硬直，或枯枝在腳下斷掉。中斷的連段不計分。
  - 重生和傳送時，進行中的連段直接作廢，不結算。
- **回饋**：
  - 音效（9 種，Antigravity 寫的）：枯枝嘎吱聲和斷裂聲、藤芽彈射、銅花充滿、吸雷電擊、放電、每一步連段（五聲音階，越往後越高）、結算琶音、中斷時的下滑音。設定在 `audio.config.json`。
  - **`src/rendering/SpecialAnchorRenderer.ts`**：
    - 藤芽：會上下浮動的捲鬚，用過後變成垂下的嫩芽。
    - 枯枝：Y 字形枯枝；裂開時會抖動，還會長出發光的裂痕；斷掉後變成淡淡的殘影，加上長回來的進度環。
    - 銅花：銅色花瓣，外圈是充能環；充滿後有閃爍的電弧。
    - 彈射、斷裂、吸雷、放電時，會有擴散的光環。
  - **`src/rendering/ComboHud.ts`**（畫面上方中央）：
    - 倍率：3 倍以上會從金色變成橘色。
    - 「風流連段 N · 分數」和剩餘時間條。
    - 每一步連段：倍率字會彈一下。
    - 結算時顯示「+分數」，中斷時抖動顯示紅色「連段中斷」。
    - 沒有連段時，淡淡顯示這次攀爬的風流總分。
  - 結算畫面新增「風流分數」和「最長連段」。
  - 畫面震動：彈射、枯枝在腳下斷掉、吸雷、放電（加 0.05 秒頓幀）、連段結算、連段中斷。設定在 `abilities.feel`。
- **DevPanel**（`~`）：
  - 新增資料夾「Flow · special anchors & combo」：特殊錨點參數（改了會重新擺放）、連段參數，以及「Charge all copper blossoms」按鈕。
  - Stats 新增 `flow combo` 和 `special anchors` 兩個即時讀數。
  - 外觀和 HUD 在 Render style 的 `specialAnchorView`、`comboHud`。
- **測試**：36 個檔案、604 個測試全部通過（原本 513 個），tsc 乾淨，build 成功。
  - 新增 FlowCombo 22 個、SpecialAnchors 37 個（其中 2 個用真的 PlayerEntity 跑整合測試）、SpecialAnchorRenderer 10 個、ComboHud 7 個測試，音效則新增到 27 個。
  - 既有檔案補測試：PlayerEntity、WindEnergy、WeatherSystem、TreeRenderer、ResultsOverlay。
- **瀏覽器實測**（Playwright，預設種子古榕）：
  - 樹上有 13 個藤芽、6 根枯枝、4 朵銅花，銅花的海拔在 6356–7714。
  - 藤芽：在往上盪時放手，速度從約 1200 提高到 1500 上限。「擺盪 → 藤芽」×1.5，落地結算 60 分。
  - 枯枝：掛著不放，1.56 秒時斷掉，藤蔓被切斷，連段以 snap 中斷，斷掉的枯枝不在可勾清單裡。
  - 銅花：預警柱直接落在銅花的 x，雷擊中銅花後銅花充滿，玩家沒被打到。勾住後觸發放電。
  - 在缺口的氣流裡滑翔：只算一次 thermal。
  - 進行中的 HUD 顯示 ×3.0（橘色），有剩餘時間條和「風流連段 5 · 105 分」。
  - console 沒有錯誤或警告。
  - 修掉一個實測才發現的 bug：Pixi v8 的 `arc()` 沒有先 `moveTo`，會從上一個點（世界原點）拉出一條斜線到銅花的充能環。已補回歸測試。
- **Antigravity 參與了 3 次**：
  - **音效**：在獨立的 git worktree 寫了 9 種音效和 27 個測試。我逐段審過，只把 3 個檔案的 patch 套回主線，沒有越界改其他檔案。
  - **設計審查**（13 點）採用：
    - 同一錨點反覆勾放不算新連段。
    - 熱氣流要離開 1 秒才會重新計算，而且只在滑翔時才算。
    - 枯枝至少掛 0.25 秒才算逃脫，一段裂痕只算一次。
    - 銅花縮減：4 朵，吸雷半徑 220、高度 320；被吸走的雷不打玩家。
    - 登頂時先結算連段，再顯示結算畫面。
    - 銅花放電可以突破落雷後的回充暫停。
    - 重生和傳送前，先清掉連段和鉤住狀態。
    - 枯枝斷裂時，先送事件再切斷藤蔓。
    - 藤芽不往下加速，也不會出現 NaN。
    - 斷掉的枯枝不畫在樹上。
    - 乘熱氣流時，連段計時暫停。
    - 倍率改成「跟前兩步都不同才加大」。
    - 數值調整：枯枝 1.5 秒斷、4.5 秒長回；銅花每秒充能 0.035。
  - **設計審查**沒採用：「特殊錨點只升級原本的擺盪連段，不另算一步」。「跟前兩步都不同」的規則已經能擋掉反覆刷同一顆錨點，特殊錨點保留當作獨立的一步。
  - **程式碼審查**（12 點）全部採用：
    - `springRadius` 拖到 0 時，繪圖會放大到上百萬倍。
    - 登頂那一步之後，不再更新特殊錨點和連段。
    - `thermalRearmLift` 調得比觸發門檻高時，會每一幀都算一次熱氣流連段。
    - 只有改擺放參數才重新擺放。擺盪中重新擺放用 `adoptHook`，不會重複觸發勾住；殘留的改道落雷也會清掉。
    - 少於 `minLinks` 的連段被中斷時，不閃紅字。
    - `discard` 會重新啟動熱氣流判定。
    - 關掉 show anchors 時，特殊錨點一起隱藏。
    - 「最長連段」改成顯示那一段自己的分數（`longestScore`）。
    - 枯枝放手落到地面不算逃脫。
    - 補強 3 個沒有真的驗到名稱行為的測試：重設、淡入淡出、銅花分布。

### [待驗證]（請在你自己的瀏覽器確認手感）
- **2026-12-23 決定**：風流分數的獎勵機制和銅花的保護範圍（`rodAttractRadius` 220 px），等你試玩後再決定。所有數值暫時維持預設。
- 藤芽要在**往上盪時**放手才會彈得遠。往下盪時放手，彈力只會變成橫向速度，而且往上加的速度會抵消一部分下墜速度，總速度可能反而變慢。這個規則是否直覺？
- 枯枝 1.5 秒斷掉：300 px 的藤蔓，擺盪半個週期約 1.07 秒，所以「第一拍放手」還有大約 0.4 秒的餘裕。會不會太寬鬆或太緊？
- 銅花吸雷之後，周圍 220 px 內都很安全，會不會讓雷雨帶變得太容易？
- 連段的 4 秒計時：掛在同一根藤蔓上太久，連段會自己結算。
- 風流分數目前只顯示在 HUD 和結算畫面，還沒有任何獎勵。要不要讓連段倍率換成能量或種子？

### [下一步]
- **無盡模式**：一段一段接續生成樹、回收舊樹段，並記錄最高海拔和最長連段。特殊錨點的擺放要改成一段一段放，`SpecialAnchors.setup` 要能接受附加新的一段。
- 盲測沒拿到 5/5 的意見（延續）：
  - 三棵都還是沿單一樹幹的垂直走廊。
  - 低縮放時樹枝太細，可以在枝面上加亮邊。
  - 風洞木和千尋杉的頂端都收成窄尖頂。

---

## 里程碑 7（第二部分）：地形拉開：開闊缺口 + 橫跨兩側的長枝 + 高低落差（2026-12-21）

你這次要的三個功能依 CLAUDE.md「每次只做一個模組」拆開，順序是：地形拉開（本段）→ 特殊錨點與不落地連段 → 無盡模式。

### [已完成]
- **地形設定** `world.config.json` 的 `archetypes.*.terrain`：三個樹種的欄位相同，值為 0 就代表關閉。DevPanel 的樹種資料夾多了 terrain 子資料夾。
- **開闊缺口** `TreeGenerator.placeGaps`：
  - 在 [`gapFrom`, `gapTo`] 這段高度裡挖出 `gapCount` 段缺口，每段高 `gapHeight`、彼此不重疊。範圍會夾在樹枝的高度範圍內；放不下就不挖。
  - 缺口裡沒有任何樹枝或錨點：根部在缺口裡，或任何一點、錨點伸進缺口的樹枝都會被排除。
  - 缺口限制在樹高 60% 以下，也就是雷雨帶（5860 起）之下，因為乘氣流時沒有地方躲雷。有測試會比對 weather 設定。
- **穩定上升氣流** `TreeTerrain.updrafts` → `WindLayout.updrafts`：
  - 每個缺口一根氣流柱，在 `WindField` 裡是 `steady`：不脈動、不渦旋，所以一定乘得上去。
  - 上下各多延伸 `gapLiftMargin`，兩端的淡出都在缺口外。
  - 動畫氣流紋 `src/rendering/UpdraftRenderer.ts`：往上流動的虛線，只畫視野內的柱子。
- **橫樑**（新的樹枝種類 `crossbar`）：
  - 一根橫穿樹幹前方的長枝，兩端都伸出樹幹 `crossbarReach`，中段微微拱起，可以從一側走到另一側。
  - 兩端加上 0.25、0.75 處共 4 個錨點；畫在樹幹前面，兩端都有圓頭；不長裝飾。
  - 每個缺口配三根：缺口下方 `gapApproachDrop` 的引道橫樑（左右兩條梯子都接得上它）、底部的起跳台、頂部的降落台。
  - 另外 `crossbarCount` 根分散在整棵樹上，碰到缺口就挪到缺口上方或下方。
- **垂枝**（`droop`）：
  - 依 `droopChance` 讓一部分樹枝往下垂，形成比根部更低的斜坡平台，但不會插進地面。
  - 不會連續兩根垂枝，否則某個高度帶左右兩側都會少一階；每一側最頂端的那一層也不垂。
  - 古榕設為 0：長而平的枝和垂枝互相衝突，而且古榕太寬，只能靠橫樑跨到另一側，某一側一旦少一階就沒有退路。
- **種子**：中心落在缺口裡的那一層，種子改放進缺口的氣流柱（`lift`），內縮距離為 `seeds.liftInset`。空中種子只從一般樹枝和垂枝的枝尖產生，而且不會落到地面以下。
- **千尋杉**：缺口處的針葉層留空，像葉叢中開了一扇窗。
- **加寬**（盲測建議）：
  - 古榕枝長 650–1250，橫樑伸出 1000，橫向跨度約 2500 px。
  - 千尋杉 S 形擺幅 320 → 420。
- **測試**：513 個全部通過，tsc 乾淨，build 成功。
  - 路線搜尋新增兩步：乘氣流到柱頂、從柱頂往下滑翔落到樹枝上。三個樹種各 10 顆種子都爬得上去。
  - 另外證明只靠抓鉤跨不過第一個缺口。
  - 物理整合測試：陣風開著時，會修正方向的滑翔玩家能乘氣流飛過缺口。
  - 其他：極端設定下的缺口與橫樑、垂枝比例、種子擺放、氣流紋渲染。
- **瀏覽器實測**（陣風 160，時鐘 1.03 倍）：三個樹種都能從起跳台乘氣流飛過第一個缺口，花 3.1–3.8 秒，最後都站上了缺口上方的樹枝。console 沒有錯誤或警告。
- **Antigravity 參與了 4 次**：
  - **設計審查**採用：
    - 缺口氣流改成穩定（脈動最多會讓強度少 35%）。
    - 缺口避開雷雨帶。
    - 裝飾不長在橫樑上，橫樑畫在樹幹前面、兩端加圓頭、不畫細枝。
    - 動畫氣流紋。
  - **兩次 zoom 0.15 盲測**：第一次仍是 3/5，理由是「三棵都擠在畫面中間五分之一」，所以我做了加寬；第二次提高到 **4/5**，三條攀爬路線都描述得各不相同。
  - **程式碼審查**採用：
    - 橫樑改用區間重疊判斷。
    - 缺口夾在樹枝範圍內。
    - lift 種子的內縮值移進設定並設上限、氣流強度為 0 就不放種子。
    - 空中種子不會落到地面以下，也不從橫樑產生。
    - 氣流紋在強度為 0 時不畫。
    - 草叢的畫面裁切改看整根樹枝。
    - 補上極端值測試。
  - 沒採用：
    - 「跳躍加衝刺可以跳過缺口」：這是需要技巧和能量的另一種解法，測試已保證只靠抓鉤跨不過去。
    - 「擺動頻率移進設定」：這是形狀常數，不是調整用的參數。

### [待驗證]（請在你自己的瀏覽器確認手感）
- **2026-12-21 決定**：以下手感先維持現狀，之後再一起調。
- 乘缺口氣流的手感：要持續左右修正才能上升，3 到 4 秒能飛過一段缺口。
- 三根橫樑（引道、起跳台、降落台）的位置和長度。古榕的橫樑兩端各伸出約 1000 px，要不要短一點？
- 千尋杉和風洞木的垂枝比例：千尋杉 30%、風洞木 15%，扣掉「不連續」規則後實際約少兩成。
- 預設種子 1337 的千尋杉，前兩個缺口的位置：1512–2292、3006–3786。

### [下一步]
- **特殊錨點與不落地連段**：限時枯枝（抓到後幾秒就斷，逼你在第一拍放手）、避雷針銅花（雷雨時吸電充能），加上不落地的連段倍率。
- **無盡模式**：一段一段接續生成樹、回收舊樹段，並記錄最高海拔和連段。目前每個樹種的生成都是依高度切片計算，可以延伸成一段一段生成。
- 盲測沒拿到 5/5 的意見：
  - 三棵都還是沿單一樹幹的垂直走廊。
  - 低縮放時樹枝太細，可以在枝面上加亮邊。
  - 風洞木和千尋杉的頂端都收成窄尖頂。

---

## 里程碑 7（第一部分）：巨木加長 + 三種樹種（2026-12-20）

### [已完成]
- **樹高 9500 px，海拔等比放大 × 1.583**：
  - 生態帶 `biomes.config.json`：0 / 2200 / 4430 / 6970，`blendHeight` 600 → 950。
  - 另外兩組也一起放大，因為它們原本也綁著 6000 的樹高：
    - `weather.config.json`：霧帶 3960–6810（邊緣 790），雷雨帶 5860–8080（邊緣 630）。
    - `audio.config.json`：`wind.altitudeForMax` 9500。
- **樹種設定** `world.config.json`：
  - 原本頂層的 `trunk`、`branches` 改成 `archetype` 加上 `archetypes.{banyan, spiralFir, windHollow}`。
  - 每個樹種都有 `name`、`trunk`、`branches`、`decor`，三個樹種的欄位完全相同，值為 0 就代表不啟用該特徵。
  - 型別：`ArchetypeId`、`ArchetypeConfig`、`DecorConfig`。
  - 函式：`archetypeOf()`（遇到不認得的樹種名稱時，退回第一個樹種）、`nextArchetype()`。
- **生成器** `src/world/TreeGenerator.ts`：
  - **分枝**：左右兩側各自分層，間距 = `spacing` × 各側比例，右側再往上錯開 `sideOffset`。抖動只在自己那一層內移動，不會累加，所以兩側不會越往上越錯位。原本的 `sameSideChance` 已移除。
  - **枝尖外的錨點** `anchorReach`：沿樹枝的方向伸出去；若會落到地面以下，就退回枝尖。
  - **裝飾資料** `decor`：氣根、兩層樹冠、針葉層、樹洞、`barkTint`。使用獨立的亂數流，所以調整裝飾不會改變樹枝位置。
- **三個樹種**：

  | | A 古榕 | B 螺旋千尋杉 | C 風洞巨木 |
  |---|---|---|---|
  | 樹幹 | 粗而直 | 細，一整個 S 形擺盪（波長 = 樹高） | 銀白色 |
  | 分枝 | 長 460–880、幾乎水平 | 短，嚴格左右交錯 | 左側密而短（0.6 / 0.7），右側疏而長（1.5 / 1.4） |
  | 錨點 | 長枝上有枝中加枝尖 | 在枝尖外 200 px（細枝），左右相距約 1000 px，靠大幅擺盪爬 | 一般 |
  | 裝飾 | 垂掛氣根、兩層樹冠剪影 | 三角針葉層，沿樹幹扭轉 | 中段 4 個發光樹洞，加上垂直氣流紋 |

- **渲染** `src/rendering/TreeRenderer.ts`：
  - 圖層由後往前：樹冠 / 針葉 → 樹枝 → 細枝 → 氣根 → 樹幹 → 樹洞 → 地面 → 錨點。樹冠放在樹枝後面，不會擋住可以站的枝面。
  - `tintPalette`：銀白樹皮的混色。
  - 錨點有最小螢幕尺寸（`anchorSize` / `setZoom`，半徑 3、外圈 7 px），所以 zoom 0.15 時攀爬路線依然看得見。
  - 新的顏色和尺寸都在 `render.config.json` 的 `treeDecor` 與 `anchor`。
- **DevPanel** Tree 資料夾：
  - 新增樹種下拉選單；下面只顯示目前樹種的 trunk、branches、decor，切換時重建。
  - 補上新參數的滑桿範圍；天氣海拔、`swayWavelength` 的上限改成 MAX_ALTITUDE。
- **main**：
  - 結算畫面按 N：依序換到下一個樹種，並換一顆新種子。
  - 最佳紀錄的 key 改成「樹種:種子」。
- **Antigravity 參與了 4 次**：
  - **設計審查**採用 6 點：
    - 兩側分層不累加抖動。
    - 可攀爬性改成搜尋整條路線，射程留 60 px 餘量。
    - BiomeManager 的測試改成從設定讀海拔。
    - DevPanel 滑桿上限放大，只顯示目前樹種的資料夾。
    - 最佳紀錄的 key 改成「樹種:種子」。
    - 氣根不超過地面，枝尖外的錨點不會落到地面以下。
  - **zoom 0.15 盲測兩次**（我把截圖改用中性命名並打亂順序）：
    - 兩次都正確認出三個樹種的造型。
    - 第一次指出錨點太小，路線看不出來。我加上錨點的最小螢幕尺寸之後，第二次連三種攀爬路線都描述正確：風洞木是「左側短枝小跳，右側疏枝大幅擺盪」，古榕是「平枝面加成對錨點，規律短擺」，千尋杉是「左右交替盪到枝尖外的單一錨點」。
    - 兩次都判定「一眼分得出來」，區分度都是 3/5。第二次的扣分理由是「三棵都還是單一樹幹的窄梯子」，屬於整體地形的問題，列入下一步。
  - **程式碼審查**採用 4 點：
    - 樹洞的寬或高為 0 時不生成。
    - `setZoom` 忽略非有限的數值。
    - 按 N 時，DevPanel 的資料夾延後到 `refresh()` 走訪完才重建。
    - 補測試：種子擺放改成三個樹種各跑一次、調整裝飾不影響樹枝、畫之前先設好的 zoom 會生效。
  - 程式碼審查不採用：
    - 「DevPanel 切換樹種時玩家留在原地並標記除錯輔助」：這是原本的設計。
    - 「掩體高度要放大」：你決定過落雷參數維持預設。
    - 「山頂以樹枝根部高度計算」和「所有樹枝都被刪光」：舊版就有的極端情況。
    - 「樹冠和氣流紋的形狀比例要移進 config」：這些不是物理參數或顏色。
- **測試**：461 個全部通過，tsc 乾淨，build 成功。
  - 樹木測試改成三個樹種各跑一次，新增：
    - 樹種特徵：粗細、枝長、平直度、擺幅、交錯、疏密，以及各自的裝飾。
    - 可攀爬路線：每個樹種各 10 顆種子。從地面出發，從收繩到最短的掛點或站在已抓到的樹枝上出手，射程只算 600 − 60，要能一路搜到樹頂。
  - TreeRenderer 新增 7 個測試。
  - BiomeManager 的測試改成從設定讀海拔，不再寫死數字。
  - 兩個做了數萬次 `expect` 的慢測試（粒子、生態帶連續性）改成收集後只斷言一次。原本它們在瀏覽器同時開著、CPU 被搶的時候會超過 5 秒逾時。

### [待驗證]（請在你自己的瀏覽器確認手感）
- **2026-12-20 決定**：
  - 霧帶、雷雨帶與風聲海拔隨 9500 px 等比放大，保留。
  - 整體地形的開闊缺口與跨側長枝，留到第二部分一起處理。
- 三個樹種實際爬起來的手感：
  - 古榕：走長枝，兩側成對的錨點。
  - 千尋杉：在樹幹兩側大幅擺盪。
  - 風洞木：沿密的那一側爬，偶爾盪到疏的那一側。
- 古榕的樹冠密度和大小，以及風洞木樹洞在霧帶裡的辨識度。
- 雷雨帶（5860–8080）裡，站在枝面上、頭頂 380 px 內有樹枝可以躲雷的比例（落雷參數維持不變）：
  - 古榕 29%：長枝的外段頭頂是空的。
  - 千尋杉 80%：短枝上下疊得很近。
  - 風洞木 51%。
  
  如果覺得古榕在雷雨帶太危險，之後可以再調。

### [下一步]
- 里程碑 7 第二部分，依你的規劃。可以考慮：
  - 讓風洞木的樹洞真的產生上升氣流，目前只是裝飾。
  - 拉開三個樹種的整體地形：開闊的缺口、跨越兩側的長枝等，回應盲測「三棵都像窄梯子」的意見（已決定放在第二部分）。
- 雷電避雷針鉤爪、落雷音效、存檔與重來。

---

## 里程碑 6：落雷影響玩家（擊退 + 能量扣除 + 樹冠掩體）（2026-12-20）

### [已完成]
- **判定** `src/world/LightningStrike.ts`（純邏輯）：落雷那一刻，對照玩家位置判定結果。
  - 玩家離落點超過 `hitRadius`（60 px，和靜電火花的寬度一致）→ 沒打中。
  - 在範圍內，而且頭頂 `coverHeight`（380 px，大約是畫面上方看得到的範圍）內有樹枝 → 被樹枝擋下（樹冠掩體）。掩體以玩家的 x 判定，規則就是「站到樹枝底下」。
  - 都不是 → 打中，往遠離落點的方向擊退；剛好站在落點正下方時，往面向的方向。
- **套用** `strikePlayer`：
  - 打中時，以 `knockbackSpeed` 480、`knockbackLift` 560 擊退。
  - 硬直 `stunTime` 0.35 秒。
  - 扣能量 `energyCost` 50（一次衝刺的量），之後 `rechargeDelay` 1.5 秒不回充，落地補充也算在內，所以落地不會馬上補回。
- **玩家** `PlayerEntity.knockback(vx, vy, stun)`：
  - 從任何狀態打成空中：放開藤蔓、收起滑翔翼、中斷衝刺。
  - 硬直期間讀不到任何輸入（不能操作、抓鉤、衝刺、開翼），也不顯示瞄準點。
  - 重生會清除硬直。
- **能量** `WindEnergy.drain()`、`pauseRecharge()`：暫停期間，衝刺冷卻照常倒數。
- **碰撞** `CollisionSystem.ceiling(x, y, reach)`：查頭頂最近的樹枝。
- **閃電畫法** `WeatherRenderer.boltPath`：
  - 折點以落點為中心、不再累加偏移，畫出的閃電就是判定範圍。
  - 被擋下時，閃電停在玩家頭頂那根樹枝上；打中時，閃電落到玩家身上。
- **接線** `main.ts`：
  - 打中時頓幀 `hitHitstop` 0.08 秒、震動 `hitTrauma` 0.5，並發出 `lightning:hit`；被擋下時發出 `lightning:shelter`。
  - 完賽後的落雷只剩畫面效果，不影響玩家。
  - 硬直時按抓鉤不播放發射音效。
- **參數**：新參數都在 `weather.config.json` 的 `storm`，DevPanel 的 Weather › storm 可以調；**原有參數全部不變**（抓地力 0.35、間隔 4–9 秒、預警 1.2 秒、`strikeSpread` 350）。
- **Antigravity 審查兩次**：
  - **設計審查**採用 5 點，實作前就修進設計：
    - 落地馬上把扣的能量補回 → 加入 `rechargeDelay`。
    - 往上初速太小，會馬上落回去 → 調到 560。
    - 閃電偏移會越抖越遠，和判定範圍對不上。
    - 完賽後的落雷仍會打人。
    - 掩體高度太短。
  - **程式碼審查**採用 4 點：
    - 落雷改在玩家移動之後才套用，頓幀會停在閃電末端。
    - 調低能量上限後，`drain` 先夾住上限再扣。
    - 擊退時立刻清掉準星和往下穿越狀態。
    - 目標在畫面之外時不畫閃電。
  - 不採用：
    - 靜電火花的範圍改由 `hitRadius` 推算：這等於廢掉現有的 `sparkSpread` 參數。目前 120 = 2 × 60 剛好對齊，**以後調 `hitRadius` 時要一起調 `render.weatherView.sparkSpread`**。
    - 重置時清掉閃電目標點：畫面上沒有影響。
- **測試**：386 個全部通過，tsc 乾淨，build 成功。新增：
  - LightningStrike 9 個、WeatherRenderer 3 個。
  - 玩家擊退 8 個、能量 5 個、ceiling 3 個。
- **瀏覽器驗收**（強制雷雨，`strikeSpread` 暫時設 0，讓落點一定在玩家頭上）：
  - 空曠沼澤：被打中，往右擊退約 180 px，能量 100 → 50；落地後仍是 50，1.5 秒後回到 100；閃電落在玩家身上，頓幀凍結時玩家的位移是 0。
  - 頭頂 314 px 有樹枝：被擋下，玩家不受影響，閃電停在樹枝上。
  - 完賽後的落雷：沒有事件，玩家不受影響。
  - console 沒有錯誤或警告。
  - 雷雨帶樹枝上的站立位置，大約 42% 有樹冠掩體。

### [待驗證]（請在你自己的瀏覽器確認手感）
- **2026-12-20 決定**：落雷新參數和雷雨帶抓地力 0.35 先維持預設值，之後連同新地圖一起試玩調整。
- 被打中的懲罰是否合適：擊退距離、0.35 秒硬直、扣 50 能量、1.5 秒不回充。
- 掩體規則讀不讀得懂：看到靜電火花後，躲到樹枝底下或往旁邊閃開。
- `strikeSpread` 350 維持原值。玩家不動的話，大約 1/6 的落雷會落在 60 px 的範圍內。如果想讓落雷更常追著玩家打，可以之後再調。

### [下一步]
- 雷電避雷針鉤爪能力（SPEC 的解鎖能力之一），例如解鎖後可以把落雷導到鉤爪上，或免疫一次。
- 落雷的命中與被擋音效（目前只有畫面與震動）。
- 存檔與重來體驗。

---

## 里程碑 5：風之種子收集 + 能力解鎖 + 起點/山頂進度 + 結算重玩（2026-12-20）

### [已完成]
- **種子擺放與收集** `src/world/SeedField.ts`：每棵樹 12 顆，沿整段爬升平均分布（依樹種子決定，固定）。兩種：
  - 棲枝種子：浮在樹枝上方 85–115 px，站著碰不到、跳起來拿得到；離樹幹至少 `trunkClearance`。
  - 空中種子：在枝尖外 200–340 px、略低處，要靠滑翔或衝刺。
  - 所有種子都低於山頂 `summitClearance`（120 px），保證拿得到再完賽；拾取用掃掠盒，高速衝刺不會穿過。
- **進度與解鎖** `src/world/RunProgress.ts`：第一次輸入才開始計時，到山頂停止；門檻即時讀取 config（`abilities.config.json` 的 `unlocks`：4 顆二段衝刺、8 顆滑翔氣流視覺化）。空中解鎖當下就生效。
- **能力**：
  - 二段衝刺：`extraAirDashes`。
  - 滑翔氣流視覺化 `src/rendering/AirflowSight.ts`：滑翔時，玩家周圍出現順風流線，熱氣流用暖色標示。
  - 雷電避雷針鉤爪：保留給落雷里程碑。
- **畫面**：
  - `CollectibleRenderer`：發光種子＋旋風環、拾取爆散、山頂光柱信標。
  - `ProgressHud`：左側起點→山頂進度條，依生態帶上色、種子點、最高點刻度；左上種子數與計時；解鎖橫幅會排隊顯示。
  - `src/ui/ResultsOverlay.ts`：結算畫面，顯示用時、種子、能力、本棵樹最佳，以及全收集／新紀錄／除錯輔助標記。按 R、Enter 或按鈕重玩；按 N 換新樹。
- **音效**（Antigravity 實作）：FM 風鈴收集音（五聲音階隨收集數上升）、解鎖琶音、山頂和弦；同時收很多顆只響一次。
- **事件**：`seed:collect`、`ability:unlock`、`run:finish`。
- **DevPanel**：新增「Climb · seeds & summit」資料夾，有收下一顆、全收、重新開始、Go: summit，以及種子、門檻、山頂 offset 的參數；Stats 多一行 climb。DevPanel 疊在結算畫面之上。用 DevPanel 傳送、收集或改世界時標記為「除錯輔助」，不列入最佳紀錄。
- **Antigravity 交叉審查 13 項**：採用 12 項半，全部先寫失敗測試或在瀏覽器驗證：
  - 種子高過山頂、樹幹淨空用錯高度。
  - 重玩時空中衝刺沿用舊值、改門檻不即時。
  - Tab+Enter 誤觸重玩。
  - 除錯傳送污染最佳紀錄。
  - 山頂 offset 沒有套到信標與傳送。
  - 按住移動鍵不開始計時。
  - 新 render 區段沒有安全範圍；fadeOut 0 時流線不消失。
  - 掉落範圍顛倒、種子超出地圖。
  - 鈴聲疊響。
  - 每幀重畫 HUD 色帶。
  - 結算畫面蓋住 DevPanel。

  不採用：結算面板的 padding 等排版尺寸移進 config（不是顏色或物理參數）。
- **自己在瀏覽器抓到的 bug**：
  - 種子旋風弧線連成長直線，改成每段 moveTo。
  - 隱藏的結算畫面仍擋住點擊（inline display 蓋過 [hidden]）。
  - 重玩同一棵樹時種子沒有放回樹上。
- **測試**：352 個全部通過；tsc 乾淨；build 成功。
- **commit 後補充：查「滑翔時看不到氣流線」**（2026-12-20）
  - 掛載、層級與觸發條件都正常：
    - 圖層在 world 裡，順序是收集物之上、玩家之下。
    - 全專案沒有 mask 或 zIndex。
    - 只有 `run.has('airflowSight')` 和 `player.state === 'gliding'` 同時成立時才淡入。
  - 實測結果（真實實例）：
    - 沒解鎖時滑翔：0% · 0 條。
    - 解鎖後滑翔：100% · 約 100 條。
    - 落地後：回到 0。
  - 原因有兩個：
    1. 要 8 顆種子才解鎖。以預設種子樹為例，第 8 顆在高度約 3763，沒收到 8 顆就不會出現（設計如此）。
    2. 解鎖後線條偏淡：線寬 2，最大 alpha 0.5–0.66，只有一半左右的線 alpha ≥ 0.15。圖層用加法混色，又被天氣霧層（stage 上層）蓋住，在迷霧風暴帶幾乎和雨絲分不出來。
  - 新增除錯讀數：
    - `AirflowSight.streakCount`（有測試）。
    - DevPanel Stats 多一行 `airflow`，顯示「已解鎖／未解鎖 n/8 · 狀態 · 淡入 % · 線段數」。
    - `__game.airflow`。
  - 測試 353 個全部通過。
- **氣流線改成「短箭頭光帶」**（2026-12-20）`src/rendering/AirflowSight.ts`
  - 外觀：
    - 薄荷色 `#8affd6` 箭頭，前端有 V 形箭頭，底下有深色描邊 `#0c2b2a`。
    - 混色從加法改成一般，深色描邊才能壓暗亮霧。
    - 熱氣流改用飽和琥珀橘 `#ff9a3c`。
  - 數值：
    - 線寬 2 → 3；alpha 0.75 → 0.95；長度 14–44。
    - 改成只在外緣 35% 淡出（`edgeFade`），內圈保持全亮。
    - 新參數 `edgeFade`、`headLength`、`headAngle`、`haloWidth`、`haloAlpha`、`haloColor` 都在 `render.config.json`，DevPanel 可以調。
  - 霧層維持原來的圖層順序。
  - 高度 4500 雷雨帶實測（同一格畫面，氣流線開、關各截一張）：
    - 明顯像素 843 → 6121。
    - 線條平均色從灰 `#c1bac0` 變成薄荷 `#8bb7a5`。
  - Antigravity 盲測截圖：和雨絲的區分度舊 1/5、新 4/5，風向一眼可讀。
  - 熱氣流換成飽和橘之後，最濃霧裡的飽和度從 0.15 提高到 0.23。
  - 測試 358 個全部通過；新增純函式 `edgeFade`、`arrowHead`，各有測試。

### [待驗證]（請在你自己的瀏覽器確認手感）
- 跳起來拿棲枝種子、滑出枝尖拿空中種子的難度是否合適（`hoverMin/Max`、`airOffsetMin/Max`）。
- 解鎖門檻 4 / 8 顆的節奏；空中拿到第 4 顆時，當段就能再衝一次。
- 從沼澤爬到山頂的完整一輪：計時、結算、R 重玩、N 換樹。
- 新的箭頭氣流線，滑翔時的密度與亮度是否合適：
  - 太擠：調大 `spacing`（目前 56）或調小 `radius`。
  - 外緣太淡：調小 `edgeFade`。
- 最濃霧（mist 1）時，熱氣流箭頭仍會被霧層蓋淡。這是保留圖層順序的取捨；之後如果要改，可以只把氣流線移到霧層之上。

### [下一步]
- 雷雨帶抓地力定案後，決定落雷機制（擊退／耗能 或 安全區掩體）與雷電避雷針鉤爪。
- 存檔與重來體驗（最佳紀錄目前只在本次瀏覽工作階段內）。

---

## 里程碑 4（第二部分）：生態高度帶 + 視差背景 + 天氣 + 程序化音效（2026-12-20）

### [已完成]
- **生態高度帶** `src/world/BiomeManager.ts`、`src/core/Color.ts`、`src/config/biomes.config.json`
  - 四大帶：根部沼澤（0）→ 琥珀瀑布林（1400）→ 迷霧風暴雲杉（2800）→ 雲海日出之巔（4400）。
  - 交界處 ±`blendHeight`/2（預設 600 px）內，16 個色票與 6 個氛圍值（霧、光束、螢火蟲、花瓣、孢子、雲）做線性插值；`blendHeight` = 0 時硬切換。
  - `TreeRenderer.draw(tree, paletteAt, ground)`：樹幹每 `trunk.colorBand`（100 px）一段、各自依海拔取色，樹枝和錨點依自身海拔取色，所以爬升時整棵樹由下而上漸變。背景色每幀依攝影機海拔更新。
- **視差背景** `src/rendering/ParallaxBackground.ts`（`render.config.json` 的 `parallax`、`rays`）
  - 5 層巨木剪影（含樹冠團塊），每層的圖塊只畫一次（白色 GraphicsContext 共用），每幀只改 tint 與位移；顏色在 `farSilhouette` 與 `nearSilhouette` 之間，越遠越融入天空色（`fogMix`）。
  - 體積光束：加色混合的斜向光柱，緩慢擺動與呼吸，強度 = `rays.alpha` × 生態帶的 `rayIntensity`。
- **環境粒子** `src/rendering/AmbientParticles.ts`（`render.config.json` 的 `particles`）
  - 螢火蟲（閃爍遊走）、花瓣（飄落搖擺）、孢子（上升）、雲海（只在畫面下方 `cloudBand` 帶狀區、上限 `cloudMax`）。
  - 數量 = 上限 × 生態帶密度，跨帶時漸增漸減；粒子在攝影機視野內環繞，鏡頭再快都不會空掉；全部跟著陣風預警傾斜漂移。
- **天氣** `src/world/WeatherSystem.ts`、`src/rendering/WeatherRenderer.ts`、`src/config/weather.config.json`
  - 山嵐濃霧：海拔 2500–4300 的霧帶（兩端 smoothstep），疊加生態帶本身的霧，上限 `fogMaxAlpha`。
  - 陣風預警：`gustTilt` 讀取 `lead`（0.8 秒）之後的風，樹枝上的草葉與孢子會提前往陣風方向傾斜。
  - 高空雷雨帶（3700–5100）：雨絲、樹幹濕亮反光、**抓地力 `grip` 降到 0.35**（地面與擺盪時的加速與煞車都乘上 grip，所以會打滑）；落雷流程 = 待機（隨機 4–9 秒）→ 玩家附近出現靜電火花 1.2 秒（預警）→ 閃白 + 閃電 + 螢幕震動（`strikeTrauma`）。
  - 天氣只在非凍結的物理步更新（頓幀時不前進）。
- **程序化音效** `src/audio/SoundSynthesizer.ts`、`src/config/audio.config.json`（由 Antigravity 在獨立 worktree 實作，Claude 審查後合併）
  - 風聲：粉紅噪音循環 → 帶通濾波，音量與頻率隨速度與海拔上升，滑翔時加強。
  - 抓鉤發射（上揚 chirp + 噪音咻聲）、命中（下降音 + FM 打擊）、衝刺風切（依方向左右聲道定位）、落地（依下墜速度）。
  - 第一次按鍵或點擊時才解鎖 AudioContext（瀏覽器自動播放規則）。左下角靜音按鈕（🔊/🔇，樣式在 `render.config.json` 的 `muteButton`），也可按 **M** 切換。
- **DevPanel**：最上方新增「Environment · preview」：海拔滑桿與四個「Go: 生態帶」按鈕（把玩家傳送到最接近該海拔的樹枝上）、天氣模式（auto / clear / mist / storm）、`blendHeight`；Stats 多了生態帶名稱（含混合比例）與天氣（霧、雷、抓地力）；Palette 的每個生態帶多了 atmosphere 資料夾；新增 Weather 與 Audio 資料夾。沒有指定範圍的新數值自動給 0–4 倍的滑桿範圍。
- **測試**：新增 Color 3、BiomeManager 7、WeatherSystem 10、AmbientParticles 6、ParallaxBackground 3、SoundSynthesizer 15、抓地力 1，共 302 個測試全部通過；`tsc` 乾淨、`npm run build` 成功。
- **瀏覽器驗收（Playwright 1280×800）**：三個高處的 Go 按鈕分別落在 2076 / 3405 / 5126 海拔、生態帶名稱正確；山巔自動進入雷雨帶（grip 0.74→0.35）；強制 storm 時落雷依序經過 idle → warning → flash；靜音鈕點擊後 AudioContext = running、狀態切換正確；主控台 0 錯誤 0 警告。

- **Antigravity 交叉審查（14 項，逐項對照程式碼後處理）**
  - 採用並先寫失敗測試再修：
    - `tileWidth` 拉到 0 會無限建立圖塊：程式下限 100，DevPanel 範圍 400–4000。
    - 視窗放大後，新增的遠層圖塊畫到近層前面：改成每層一個容器。
    - `blendHeight` 大於帶寬時混合窗重疊、顏色硬跳：每個交界的半寬不超過兩側帶寬的一半。
    - 暴風在預警途中淡出又回來，會跳過冷卻立刻再預警：中斷時重設等待時間。新增 `weather.reset()`，重生、傳送、換世界時呼叫。
    - 「Random seed」不會換剪影：改成 `parallax.rebuild(seed)`。
    - AudioContext 還在 suspended 時音效會排隊，恢復時一起爆出：只在 running 時播放。
    - 衝刺撞地沒有聲音：`dash:impact` 接上落地音。
  - 採用並直接修正（在瀏覽器驗證）：
    - 第一下就按靜音會漏出約 20 ms 的聲音：改成先靜音再解鎖。
    - 粒子與光束跟牆鐘時間走：改用模擬時間，頓幀和暫停時一起凍結。
    - DevPanel 調整靜音鈕樣式沒有反應：改成即時套用。
    - 跳過只在解鎖時才會用到的 `bufferDuration`。
    - 開放各生態帶的 `fromAltitude`；Go 按鈕改在點擊當下才計算目標海拔。
    - 密度類數值（值為 1）被當成整數滑桿：改給明確的 0–1 範圍，天氣與 atmosphere 也有完整的範圍表。
    - 草葉只看枝尖判斷可見：改成同時看枝基與枝尖。
    - `gustTilt` 每次呼叫都配置新物件：改用暫存物件。
    - 寫死的常數（落雷門檻、靜電、閃電、濕亮、草葉擺動、樹冠團塊數、靜音圖示比例）全部移進 config；`sheenWidth` 改名為 `sheenInset`，並新增 `sheenStroke`。
  - 不採用：「沒有目標時不要播抓鉤發射音」。空揮時的咻聲是刻意保留的操作回饋，讓玩家知道點擊有被接收但範圍內沒有錨點。

### [待驗證]（請在你自己的瀏覽器確認手感）
- **生態帶轉換**：用 DevPanel 的海拔滑桿從 0 慢慢拉到 5000，背景、剪影、樹幹顏色應該連續漸變，不能突然跳色；交界處的樹幹不應出現接縫。
- **雷雨手感**：在山巔站在樹枝上左右跑，起步與煞車明顯變滑；看到靜電火花後約 1.2 秒落雷，畫面閃白加震動。抓地力 0.35 是否太滑：**待你在山巔試跑後決定**（2026-12-20），決定後只需改 `weather.config.json` 的 `storm.grip`。
- **音效**：第一次點擊後應該聽到風聲；跑快或滑翔時風聲變大變尖、越高越明顯；抓鉤、命中、衝刺、落地各有音效；M 鍵或左下角按鈕可以靜音。

### [下一步]
- 風之種子收集與能力解鎖（`abilities.config.json` 的解鎖條件）、二段衝刺，或依你的規劃
- 之後：手把支援
- **落雷機制（2026-12-20 決定：維持現狀）**：目前只有預警、閃光與震動，不會打到玩家；下一步再決定要不要做成影響玩家的機制（例如擊落、掉能量）

---

## 里程碑 4（第一部分）：風之衝刺 + 風之能量 + 擠壓拉伸（2026-12-20）

### [已完成]
- **操作**：Shift 或滑鼠右鍵 = 空中衝刺（`dash` 動作，有輸入緩衝）。有按方向鍵就朝 8 方向衝；沒按就朝游標衝（滑鼠用過、且游標不在角色身上時）；否則朝面向衝。
- `src/entities/player/states/DashingState.ts`
  - 只能從空中或滑翔狀態發動。
  - 以 `dash.speed`（1150 px/s）等速飛行 `dash.duration`（0.16 s），重力乘 `dash.gravityScale`（0），結束時保留 `exitSpeedScale`（0.5）的速度。
  - 起手那一步只做設定、不移動，是刻意的一幀蓄力停頓，搭配起手震動與拉伸。
  - **每段滯空只能衝 `airDashes`（1）次**，落地或勾住藤蔓才恢復。這是為了不讓「跳＋連續上衝」繞過抓鉤，也預留 SPEC 的「二段衝刺」解鎖。
  - 衝刺途中可以勾錨點取消，同樣套用 `exitSpeedScale`；只有往下的衝刺會落在樹枝上（水平衝刺穿過枝葉）；衝刺中落地算「命中」；衝到沼澤邊界就提早結束。
- `src/entities/player/WindEnergy.ts`（純邏輯）
  - 最大 `max`（100），每次衝刺扣 `dashCost`（50）並開始 `dash.cooldown`（0.35 s）。冷卻中按下的衝刺留在緩衝裡，冷卻結束就發動；冷卻結束後能量不足或沒有空中次數，則發出 `dash:denied`。
  - 落地補 `landRefill`（50），站地每秒回 `groundRegenRate`（200）。
  - 切入熱氣柱（上升氣流 ≥ `thermalThreshold` 150）補一次 `thermalEntryRefill`（40），柱內每秒回 `thermalRegenRate`（45）。上升氣流要低於 `thermalRearmLift`（40）滿 `thermalRearmTime`（1 s）才重新啟用（滯後區間），在柱邊靠脈動刷不到能量。
- `WindField.thermalLift()`：只取熱氣柱的上升氣流（不含陣風），供能量判斷用。
- **事件**：新增 `dash:start`、`dash:impact`、`dash:denied`、`energy:refill`（land／thermal）、`player:land`（附落地前的下墜速度）。只有真正的落地才會回報，重生、在地面放開藤蔓都不算；衝刺落地只回報 `dash:impact`。
- `src/rendering/JuicyEffects.ts`
  - 衝刺起手：震動 `dashTrauma`（0.32），沿衝刺方向拉伸 `dashStretch`（0.45，以身體中心為支點）；衝刺期間每 `dashTrailInterval` 留一個殘影（幾乎每步一個）。
  - 衝刺命中：頓幀 `dashImpactHitstop`（0.04 s，遵守頓幀冷卻），震動 `dashImpactTrauma`（0.4），以腳底為支點壓扁。
  - 一般落地：下墜速度超過 `minLandSquashSpeed` 才壓扁，幅度隨速度增加，上限 `maxLandSquash`。
  - 擠壓拉伸是完全隱式的阻尼彈簧（`squashStiffness`、`squashDamping`），任何值都穩定；形變夾在 [−0.5, 0.8]，保持面積；以模擬步推進，所以頓幀時一起停格。
- `src/rendering/PlayerRenderer.ts`：擠壓拉伸套在面向鏡像之外（以世界方向變形），斜向拉伸在轉身時不會翻轉。
- `src/rendering/EnergyBar.ts`：螢幕左上角的程序化發光能量條，掛在 `app.stage` 上，所以不受震動影響。
  - 數值平滑過渡；發光是多層加色圓角矩形（不用 BlurFilter，避開 WebGPU／WebGL 的濾鏡問題）；每個 `dashCost` 一條刻度；冷卻中變暗。
  - 補充時閃白，被拒絕時閃紅並左右晃，滿格時輕微呼吸。
- `src/debug/DevPanel.ts`：新增 **Dash & energy · abilities.config** 資料夾，含 dash、energy、feel、energy bar 四個子資料夾，以及「Refill energy」按鈕；Stats 增加 wind energy、dash cooldown。
- 設定檔：`abilities.config.json` 新增 `dash`、`energy`、`feel`、`energyBar`（依你的指示，所有新數值與能量條樣式都放這裡）；`render.config.json` 的 `juice.trailCount` 改為 10。
- **Antigravity code review 後修正**（都先寫會失敗的測試或在瀏覽器重現）：
  - 滑鼠按鍵改用 mousedown／mouseup。原本按住右鍵時再按左鍵只會觸發 pointermove，衝刺中勾不到錨點。
  - 反方向的擠壓衝擊一定生效。原本近距離往下衝刺撞地時，頓幀會停在「拉長」而不是「壓扁」。
  - 衝刺落地也只保留 `exitSpeedScale`，不能帶著 1100 px/s 起跳。
  - 起手停頓那一步不再重複留下殘影。
  - 重生與重新生成樹時呼叫 `juice.reset()`，清除頓幀、震動、形變與殘影。
  - 掛在藤蔓上時擠壓以身體中心為支點，藤蔓端點不會偏離。
  - DevPanel 極值：`thermalRearmLift` 設 0 也能重新啟用；`thermalThreshold` 設 0 時無風不算熱氣柱；執行中降低 `max` 時能量會夾回上限；能量條的 `smoothing`／`flashDecay` 設 0 時不會卡住。
- **測試**：257 個（新增 53 個）。全部先紅後綠。有 4 個在實作前就「空測通過」的測試，實作後另做突變驗證，確認都會被抓到：拿掉勾錨點時的減速、拿掉邊界提早結束、拿掉面向更新、保留地面按下的衝刺。
- **瀏覽器實測**（Playwright，WebGPU，60 fps，主控台 0 錯誤 0 警告 0 例外）
  - Shift+D 衝刺：速度 1150 px/s、能量扣 50、殘影密集、拉伸 1.45 後回彈；結束時保留 575 px/s。
  - 同一段滯空再按衝刺：`dash:denied`。
  - 落地：`player:land` 下墜速度 745、補充 +46。
  - 右鍵往下衝刺著地：`dash:impact`、頓幀 3 幀、壓扁到 0.68。
  - 出生點的熱氣柱：補充 +40。
  - 和弦按鍵：按住右鍵衝刺時按左鍵，勾住錨點進入擺盪，速度 575（套用了 exitSpeedScale）；放開按鍵後沒有任何按鍵卡住。
  - **測試環境注意**：同一個瀏覽器工作階段反覆重載 WebGPU 頁面後，rAF 會被節流、模擬停住（里程碑 1 就記錄過）。自動驗收卡住時，先重開瀏覽器再判斷。

### [待驗證]（請在你自己的瀏覽器確認手感）
- **衝刺手感（已決定，2026-12-20 試玩確認）**：維持「停一拍 → 疾衝 → 殘影 → 回彈」，起手的一幀蓄力停頓保留
- **能量條**：衝刺後能量條減少並短暫變暗（冷卻），落地或飛進熱氣柱時閃白；能量不夠或空中已經衝過時，按下會閃紅並晃一下。
- **落地壓扁**：從高處掉下來時角色應該被壓扁一下再彈回；衝刺撞地時有一下停格加震動。
- **平衡（已決定，2026-12-20 試玩確認）**：維持每段滯空 1 次衝刺（`dash.airDashes` = 1）、一次扣半條能量。之後做「二段衝刺」解鎖時把 `airDashes` 調成 2

### [下一步]（生態帶、天氣與音效已於里程碑 4 第二部分完成）
- **Milestone 4 第二部分**：風之種子收集與能力解鎖（`abilities.config.json` 的解鎖條件）、二段衝刺與「滑翔氣流視覺化」能力，或依你的規劃
- 之後：`BiomeManager`（海拔色票插值）、手把支援、Web Audio 程序化音效（衝刺、落地、能量補充都已經有事件可接）

---

## 里程碑 3：滑翔翼 + 風場 + 打擊手感（2026-12-20）

### [已完成]
- `src/entities/player/states/GlidingState.ts`：**在空中按住 Space 達 `glide.deployDelay`（0.12 s）就展開滑翔翼**，放開就收起。按住跳躍上升的途中不會展開（`canCutJump`）；用 Space 放開藤蔓並持續按住，會在還在上升時展開。延遲讓落地前才按的跳躍仍然算緩衝跳。
  - 升力垂直於相對氣流（速度減去風），只「轉彎」不做功；大小 ∝ 空速 × 水平空速，所以**水平動能會被轉成高度**。用精確旋轉套用，不可能憑空加速。
  - 阻力隱式求解。下降氣流陡於 `stallAngle`（25°）才逐漸加入 `stallDrag`：直直往下掉時像降落傘（約 270 px/s）。無輸入時收斂到約 6.6° 的穩定下滑（下滑比約 9.5）。
  - `steerAccel`（150）小於巡航阻力，不能靠方向鍵在靜止空氣中爬升；反方向用 `turnAccel`（900）煞車迴轉。氣流為 0 時不計算，避免 NaN。
  - 每個子步用對稱分割（半步位移 → 半步重力與轉向 → 升力與阻力 → 半步重力與轉向 → 半步位移）。若先加完整重力再旋轉，每步會憑空多出 ½(g·h)² 的動能，極端參數下可以在靜止空氣中一直爬升。轉向與煞車都以相對空氣的速度判斷，強側風下不能當引擎用；升力不會把爬升轉過垂直；展開與收起那一步照常移動，不會頓一幀。
- `src/physics/WindField.ts`：Perlin 陣風（`baseX` 加上兩條隨時間漂移的雜訊）加上以種子生成的**上升熱氣柱**。氣柱每 `thermalSpacing` 一個，沿樹幹中心 ±`thermalSpread` 分布；柱心最強、邊緣 (1−u²)² 衰減、兩端 smoothstep 淡入淡出；強度隨雜訊脈動但不會變成下沉氣流；帶沿高度起伏的水平渦流；重疊時取最強而不是相加；渦流取各氣柱包絡的最大值並乘上脈動，所以整個風場連續。以模擬時間取樣（頓幀時一起凍結），重新生成樹時一併重建。目前只影響滑翔中的玩家。
- `src/core/PerlinNoise.ts`（種子化 2D Perlin，值域 [−1, 1]、格點為 0、負座標正確）、`src/core/EventBus.ts`（型別安全的發布／訂閱）、`src/core/GameEvents.ts`（`player:state`、`grapple:hit`）
- `src/rendering/JuicyEffects.ts`（純邏輯，可在 Node 測試）
  - **頓幀**：`grapple:hit` 時凍結 `hitstopDuration`（0.06 s ≈ 4 個固定步），`hitstopCooldown` 內不重複凍結。凍結步完全不跑模擬，輸入留在佇列，並對玩家、繩子、鏡頭呼叫 `hold()` 讓畫面靜止、解凍時不會跳動。
  - **螢幕微震動**：trauma 模型（命中加 `hitTrauma`，每秒衰減 `traumaDecay`），位移 = trauma² × `shakeMaxOffset` × Perlin 雜訊。只移動畫出來的世界，不影響模擬鏡頭和瞄準。
  - **殘影拖尾**：速度超過 `trailMinSpeed` 時，每 `trailInterval` 記錄一次「上一步」位置（不會畫到角色前面），最多 `trailCount` 個，在 `trailLifetime` 內淡出；重生時清除。
- `VerletRope`、`Camera`、`PlayerEntity` 新增 `hold()`；繩子另外存一份渲染用的上一步位置，凍結不會吃掉 Verlet 動量。
- `src/rendering/PlayerRenderer.ts`：滑翔翼（帆布加支架，俯仰跟著飛行方向，上限 `glider.maxPitch`）、殘影剪影。`src/rendering/WindRenderer.ts`：風場除錯圖（熱氣柱色帶加箭頭格，只畫畫面內）。
- `src/debug/DevPanel.ts`：新增 **Glide · abilities.config**、**Wind · physics.config**（含 `show wind` 開關）、**Juice · render.config**（含「Test hitstop + shake」按鈕）資料夾；Stats 增加 wind x／wind y。面板改成固定在視窗內、自己捲動，展開很多資料夾時也不會把整頁捲走。
- 設定檔：新增 `src/config/abilities.config.json`（`glide`）；`physics.config.json` 加 `wind`；`render.config.json` 加 `glider`、`juice`、`wind`
- Milestone 2 的修正：擺盪中只要出現「放開」邊緣就脫鉤（凍結期間放開又按下也不會漏）；共用的落地與下穿計時 `landFrom()`；空中狀態不再直接用 `world`
- `main.ts`：dev 模式的 `window.__game` 另外提供 `wind`、`juice`、`events`
- **測試**：204 個（新增 65 個）。全部先紅後綠；另外用突變驗證四個關鍵測試確實有效：`steerAccel` 改回 500 會被「不能無限爬升」抓到，`stallAngle` 設 0 會被「穩定前滑」抓到，拿掉擺盪進入時消耗跳躍緩衝會被「勾住前按的跳不會殘留」抓到；能量測試改成從巡航速度起飛後，才真正測得到能量注入的 bug（從高速起飛時，失速損失會把它蓋掉）。`tsc` strict 與 `vite build` 通過；`__game` 不在 production bundle。
- **瀏覽器實測**（Playwright，WebGPU，60 fps，主控台 0 錯誤 0 警告）
  - 勾中錨點時凍結 4 幀、trauma 0.42。
  - 以 1394 px/s 擺盪時留下 4 個殘影。
  - 同一個上升段放手點：輕點 Space 只爬升 +63 px，按住 Space 展開滑翔翼爬升 +184 px（審查修正後重測）。
  - 在第一個熱氣柱中滑翔，2.4 秒內從高度 352 升到 654。
  - DevPanel 展開所有資料夾、勾選 show wind 後，頁面捲動仍是 0（面板在自己內部捲動）。

### [待驗證]（請在你自己的瀏覽器確認手感）
- **擺盪接滑翔**：擺到上升段時按住 Space 放手，應該往上抬升、比直接放手高很多；之後放開 Space 就收翼下落
- **熱氣流**：`?debug=true` → Wind → 勾 `show wind`，飛進淡色的熱氣柱並按住 Space，應該被往上帶；柱外會被陣風左右推
- **頓幀與震動**：勾中錨點的瞬間應有一下短暫停格加微震；Juice → 「Test hitstop + shake」可以不用勾直接試；`hitstopDuration` 調成 0 就沒有停格
- **滑翔手感（已決定，2026-12-20 試玩確認）**：維持目前的下滑比約 9.5、降落傘下沉約 270 px/s（`drag` 0.0012、`maxLift` 4200）
- **頓幀期間的圍巾（刻意保留）**：凍結的 0.06 秒內圍巾仍會飄動。改用模擬時間驅動會讓高更新率螢幕上的圍巾一格一格地跳，所以沒改；若你覺得停格不夠「停」，告訴我
- **按住跳躍自動開翼（已決定，2026-12-20 試玩確認）**：從地面跳起並一直按住 Space，過了頂點 0.12 s 就自動展開滑翔翼，維持這個行為

### [下一步]（已於里程碑 4 第一部分完成）
- **單一職責任務：`DashingState` + 風之能量**（空中衝刺、能量條、冷卻），參數放 `abilities.config.json`，衝刺命中與起手接上 EventBus／JuicyEffects
- 之後：讓風也輕微影響一般空中狀態與藤蔓、`BiomeManager`（海拔色票插值）、擠壓拉伸（JuicyEffects）、手把支援

---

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

### [下一步]（已於里程碑 3 完成）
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
