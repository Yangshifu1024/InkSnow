# 《墨雪江湖（InkSnow）》2.5D 等距客户端与手绘国风资产交接文档

> **唯一交接文档规定**：本文件 **`docs/HANDOFF.md` 是全仓库唯一的项目交接文档**；后续任何 Agent 或开发者进行工作交接时，**只允许原地更新本文件，严禁新建额外交接文档（如 `*-handoff.md` 等）**。  
> **当前分支**：`main`（已合入并迭代 PixiJS 8 2.5D 等距渲染引擎；原 3D 架构归档对照见 [tech-architecture.md](./tech-architecture.md)）  
> **设计定位**：完整保留《墨雪江湖》阳光明快、Q 版少年豪气的武侠世界观、门派数值配表与 Colyseus 权威服务端；客户端运行 **PixiJS 8 2.5D 等距引擎**（2:1 等距投影、拆层角色/兵器换装、A* 寻路与 8 向精灵展示台），**青墨镇（`starter_village`）全场景及登录/选角界面背景图现已全量升级为统一 2D 手绘国风武侠（水彩厚涂 + 暖棕细墨线，与方案 B 宣纸 UI、手绘舆图及 Q 版角色 100% 统一；全程零 Tripo3D、零 `.glb` 场景产物）**。  
> **美术资产总账与三轨生产规范**：详见 [iso-2d-asset-pipeline.md](./iso-2d-asset-pipeline.md)

---

## 1. 本地启动与快速试玩

```bash
# 1. 安装工作区依赖 (pixi.js, colyseus, better-sqlite3 等)
pnpm install

# 2. 一键起服 (shared watch + server 3001 + client 5173)
pnpm dev
```

打开 `http://localhost:5173` 注册账号、在 2D 8 方向展示台创建角色后进入 **青墨镇 · 映雪原**。  
如需快速测试高阶外观与跨图，可在聊天框输入内置 GM 指令（开发模式默认开启）：

```text
/gm level 10
/gm enhance 15
/gm tp taoxi_road 0 4
```

### 键位操作对照（已解除 `ASDFG` 与 `WASD` 冲突）

| 操作 | 功能说明 |
| :--- | :--- |
| `W / A / S / D` / 方向键 | 等距屏幕八方向即时移动（按下自动打断 A* 寻路，松开停步发包防回退） |
| **左键点击 / 按住地面** | 触发 `IsoNavGrid` 8 方向 A* 绕障寻路（保持当前锁定目标 Sticky Targeting） |
| **左键点击怪物 / 侠客** | 锁定目标并展示顶部目标血条 |
| **右键点击怪物** | 锁定并自动追击至攻击距离后持续普攻 |
| **左键 / 右键点击 NPC** | 自动 A* 走近后弹出对话 / 商店 / 百炼 / 染坊 / 驿站面板 |
| `Tab` / `Esc` | 循环切换视野内最近活体怪物 / 清除当前锁定目标 |
| `1`–`5` / `R` | 释放动作条 5 格主动武功 / `R` 门派爆发技 |
| `Q` / `Z` / `X` / `C` / `V` | 轻功 / 打坐调息 / 青墨回城符 / 蓝药 / 红药 |
| `E` 或 `Space` / `F` | 拾取最近掉落 / 与选中 NPC 交互或攻击 |
| **鼠标滚轮** | 缩放固定等距镜头（`0.65× ~ 1.8×`） |

---

## 2. 当前进度与 Low-Poly 风格圣经（Agent 接手必读）

后续扩图、补图或重绘任意角色/怪物/建筑/道具，必须严格对齐以下统一视觉标准：

### 2.1 风格标尺与生成红线（Style Bible）
- **核心参照标尺**：
  - 主角标尺：[assets/characters/blade/blade_male_t0_concept.jpg](../assets/characters/blade/blade_male_t0_concept.jpg)
  - 怪物标尺：[assets/monsters/starter_village/mad_bull_concept.jpg](../assets/monsters/starter_village/mad_bull_concept.jpg)
  - 建筑/场景标尺：[assets/scenes/starter_village/buildings/sv_moxue_hall.jpg](../assets/scenes/starter_village/buildings/sv_moxue_hall.jpg)
- **几何与光影**：纯正 Low-Poly 平直着色（Flat-Shading）低面数三角/多边形切面、哑光洁净色块、柔和均匀的阳光漫反射。
- **视角与朝向**：统一 3/4 等距俯视角；建筑与交互物件主立面/大门默认朝向**屏幕左下方**，地图西侧对称建筑由脚本 `flipX: true` 水平镜像朝向右下。
- **严禁项（Negatives）**：
  - 源图必须为无缝纯白 `#FFFFFF` 背景；
  - **严禁**任何黑色或深棕色描边/轮廓线；
  - **严禁**地面投影（cast shadow）与地面草皮延伸；
  - **严禁**匾额、牌坊、路牌上的文字或涂鸦笔画（牌匾留白）；
  - **白色防腐蚀**：白墙、白袍、瓷器等亮面禁止使用纯 `#FFFFFF`，必须改用暖米白/月白（如 `#ECE6DA`），防止离线去背脚本误伤模型内部像素。

### 2.2 青墨镇（`starter_village`）已统一 Low-Poly 的资产清册

| 资产类别 | 上游源资产（`assets/`） | 运行时产物（`apps/client/public/assets/iso/`） | 完成状态 |
| :--- | :--- | :--- | :--- |
| **全六大门派 (`blade`/`sword`/`spear`/`medic`/`bow`/`twinblade`) 主角/兵器** | **`132` 角色 + `76` 兵器设定图 & Mixamo 53 骨 `.glb`（`blade 22+21`、`sword/spear/medic/bow/twinblade` 各 `22+11`）** | **`132` 套角色精灵表 (`256×256`、`22` 列、`splitWeapon: true`) + `76` 把拆层兵器精灵表 (`blade 21` + `5×11`)** + 图标 | ✅ 已完成 |
| **青墨镇怪物 (`6` 只)** | `toad`、`wild_cat`、`fox`、`boar`、`grey_wolf`、`mad_bull` Low-Poly 设定图与 Tripo3D 绑骨 `.glb` | `6 / 6` 静态立绘 + **`192×192`、`20×8` 8 方向四态**（`idle` 4 / `run` 6 / `attack` 6 / `death` 4）动态精灵表（提交于 `d44a450`） | ✅ 已完成 |
| **青墨镇 & 桃溪古道 NPC (`8 + 5`)** | 青墨镇 `8` 位 + 桃溪古道 `5` 位（`hua_xiaoman`、`lu_feiyu`、`lu_sanchui`、`wen_qingxue`、`zhou_butou`）自然站姿 Low-Poly 设定图 | `npcs/` `13 / 13` 透明底 Low-Poly PNG + `npcs_manifest.json` | ✅ 已完成 |
| **桃溪古道怪物 (`4` 只)** | `taoxi_bandit`、`taoxi_patrol`、`taoxi_chieftain`、`taoxi_leopard` 设定图与 Tripo3D HD `v3.5` 绑骨动作 `.glb`（山贼/巡哨/寨主三态人形动作 + 巡山云豹四足行走） | `monsters/` `4 / 4` 静态立绘 + **`192×192`、`20×8` 8 方向四态**动态精灵表 + `monsters_manifest.json`（全仓 `10 / 10` 怪物均已动态化） | ✅ 已完成 |
| **建筑与城门 (`11` 源 -> `14` 运行时)** | 青墨镇 `8` 栋 + 桃溪古道 `tx_camp_tent`、`tx_bandit_gate`、`tx_watchtower` Low-Poly 设定图 | `buildings/` `14` 栋透明底 PNG + `buildings_manifest.json` | ✅ 已完成 |
| **地标设施 (`9` 源 -> `11` 运行时)** | 青墨镇 `8` 项 + 桃溪古道 `tx_bandit_banner` | `landmarks/` `11` 项透明底 PNG + `landmarks_manifest.json` | ✅ 已完成 |
| **无缝等距地砖 (`3` 种)** | `grass_pattern.png`、`earth_pattern.png`、`stone_pattern.png`（`256×256`） | `tiles/` `3` 张 `256×256` 无缝 Low-Poly 地砖 + `tiles_manifest.json` | ✅ 已完成 |
| **装饰与植被 Props (`22` 源 -> `25` 运行时)** | `5` 类树木、竹林、花卉灌木、草丛、`prop_boulder`、`prop_moss_rock`、石灯笼、石狮、月亮门、茶桌、兵器架、路牌、篝火、木箱、青花盆栽 | `props/` `25` 个透明底 PNG（含 `stone_lion_r`、`fern`、`plum_bonsai` 镜像复用）+ `props_manifest.json` | ✅ 已完成 |
| **六大门派兵器与双盟披风 (`76 + 10`)** | `21` 断雪门 GLB + `sword_wp_t0.glb` + `54` 扩展门派概念图 + **`10` 套 `cloak_t1–t5` 正邪概念图 & Tripo HD `v3.5` 3D `.glb`** | `icons/weapons/` `76` 枚 + `icons/cloaks/` `10` 枚 `128×128` 图标 + **`cloaks/` `10 / 10` 真 `256×256`、`22×8` 深度遮挡拆层披风精灵表 + `cloaks_manifest.json`**（支持 11 色染料与 `cloak_lv100` 星芒光效） | ✅ 已完成 |
| **战斗刀光、传送阵与任务标** | 基于 `sv_teleport_circle.png` 与 Three.js 切面几何离线渲染生成 | `effects/` `6` 套 `160×128` Low-Poly 切面刀光（`pixelArt: false`）、`gowaypoint`（`256×130` `4` 帧 + `96×96` 图标）、`3` 组 3D 切面 `!`/`?` 任务标 + `misc_manifest.json`（已移除旧 `return_obelisk`） | ✅ 已完成 |
| **登录与选角 UI 场景 (`2` 幅)** | `assets/ui/login_bg.png`、`character_bg.png`（纯 3D Low-Poly 定稿） | `public/assets/ui/{login_bg,character_bg}.webp`（`1920×1080` 阳光 Low-Poly 青墨山谷与演武台石砖舞台，保留 `x:25%..75%, y:58%..90%` 六人立位空地） | ✅ 已完成 |
| **重刀 (`blade`) 技能图标 (`9` 枚)** | `assets/icons/skills/*_concept.png`（纯 3D Low-Poly 概念图） | `icons/skills/` `9 / 9` `128×128` Full-Bleed Low-Poly RGBA 图标（覆盖 `BLADE_SKILL_ORDER` 全部 9 招，无边框与黑线） | ✅ 已完成 |

---

## 3. 离线资产处理脚本速查（重要 CLI 约束）

| 脚本 | 用途与关键参数 | 注意事项 |
| :--- | :--- | :--- |
| [scripts/process-iso-entities.mjs](../scripts/process-iso-entities.mjs) | 将 NPC / 地标 / 怪物源图批量去白底、裁剪、缩放并更新 manifest | **重导 NPC 时务必加 `--only npcs`**（支持 `--only npcs\|landmarks\|monsters` 与 `--filter <prefix>`），脚本已自动保留现有 `.sheet` 与未过滤条目 |
| [scripts/process-iso-buildings.mjs](../scripts/process-iso-buildings.mjs) | 使用无头 Chrome Canvas 批量去白底、消除封闭镂空、镜像、染色与裁剪，导出建筑/地标/Props 与 manifest | 支持 `--only buildings\|landmarks\|props` 分波次隔离导出；已纳管 `tx_camp_tent` / `tx_bandit_gate` / `tx_watchtower` / `tx_bandit_banner` |
| [scripts/bake-iso-monsters.mjs](../scripts/bake-iso-monsters.mjs) | 将 `assets/monsters/` 下已绑骨/带动作 `.glb` 驱动 [iso-monster-baker.html](../scripts/iso-monster-baker.html) 烘焙为 `192×192` `20×8` 8 方向四态精灵表 | 支持人形多动画 `clipMap`（待机/奔跑/挥击+无 T-Pose 倒地）与四足行走，现已覆盖青墨镇 `6` 怪 + 桃溪古道 `4` 怪；支持 `--filter taoxi_ --preview <path>` |
| `pnpm bake:iso` ([scripts/bake-iso-sprites.mjs](../scripts/bake-iso-sprites.mjs)) | 驱动 [iso-baker.html](../scripts/iso-baker.html) 批量烘焙主角身体、武器与披风拆层图集 | 支持 `-- --filter <sect>_ --split-weapon` 与 `-- --split-cloak --cloaks-only --cloak-preview <path>` |
| [scripts/bake-iso-weapon-icons.mjs](../scripts/bake-iso-weapon-icons.mjs) | 驱动 [iso-weapon-icon-baker.html](../scripts/iso-weapon-icon-baker.html) 从兵器 `.glb` 模具烘焙 `128×128` Low-Poly 高清图标 | 含 `wood_blade`、`sword_wp_t0` 及 `blade_wp_lv10..100` 共 `22` 枚 GLB 图标 |
| [scripts/bake-iso-concept-icons.mjs](../scripts/bake-iso-concept-icons.mjs) | 使用无头 Chrome Canvas 批量将 `54` 枚扩展门派兵器概念图与 `10` 枚双盟披风概念图抠背除镂空为 `128×128` Low-Poly 图标 | 清除弓弦间隙、扇骨镂空与双刃环孔白底，保留冰蓝/暖白高光 |
| [scripts/generate-iso-lowpoly-effects.mjs](../scripts/generate-iso-lowpoly-effects.mjs) | 使用无头 Chrome 生成 Low-Poly `gowaypoint`、`6` 套切面刀光、`3` 组 3D 切面任务标及 `misc_manifest.json` | 依赖 `sv_teleport_circle.png`；更新传送阵地标或战斗切面配色后直接重跑 |
| `pnpm check:assets` ([scripts/check-assets.mjs](../scripts/check-assets.mjs)) | 校验命名正则、GLB/JSON/精灵完整性 | 每次资产入库后必跑，必须 `0` 错误 `0` 警告 |

---

## 4. 架构与核心改动模块索引

### 4.1 共享层（`@inksnow/shared`）
- [packages/shared/src/isoMap.ts](../packages/shared/src/isoMap.ts) & [index.ts](../packages/shared/src/index.ts)：
  - **2:1 等距投影与 8 方向量化**：`ISO_HALF_W = 28`、`ISO_HALF_H = 14`，提供 `worldToIsoScreen`、`isoScreenToWorld`、`isoScreenDirToWorld`、`isoDirToWorldYaw`、`worldYawToIsoDir`。
  - **稀疏地图结构 `IsoMapData`**：定义 `IsoCellFlag`、`decals`、`props`、`gameObjects`、`zones` 与 `blockedCells`；`buildIsoMapData(mapId)` 按青墨镇与扩展大域坐标生成确定性地图数据，并保障全部 NPC 与出生点可走。
  - **`IsoNavGrid`**：8 方向 Octile 启发式 A* 寻路（防穿墙角切角 + 视线拉直平滑 + 阻挡终点吸附）与 Bresenham `hasLineOfSight` 视线检测。
- [packages/shared/src/hotbar.ts](../packages/shared/src/hotbar.ts)：`HOTBAR_SKILL_KEYS` 调整为 `['1', '2', '3', '4', '5']`。
- [packages/shared/src/isoMap.test.ts](../packages/shared/src/isoMap.test.ts)：投影往返、WASD 向量、8 方向量化、NPC 可走性、清溪阻挡/木桥通行及 A* 寻路单测。

### 4.2 PixiJS 8 纯 2D 客户端（`@inksnow/client`）
- [IsoSpriteRegistry.ts](../apps/client/src/game/iso/IsoSpriteRegistry.ts)：加载建筑、地标、Props、地砖、NPC、怪物与 8 方向角色/兵器精灵缓存，内置 `resolveBakedIsoCharacterKey` 5 级优雅降级（未烘焙阶位/门派自动降级至已烘焙图集，零 404）。
- [IsoMapRenderer.ts](../apps/client/src/game/iso/IsoMapRenderer.ts)：优先读取 `./assets/iso/maps/${mapId}.json`，回退 `buildIsoMapData`；分层渲染地砖/溪流（置于草地与土路之上、拱桥之下）/阵纹、点击波纹、选中环与实时 `screenY` Y-Sort 视口裁剪。
- [IsoEntityLayer.ts](../apps/client/src/game/iso/IsoEntityLayer.ts)：8 方向玩家拆层动画、Low-Poly 多三角切面披风与肩扣染色（无深色描边）、+1~+15 淬锋光环、NPC 与 8 方向动态怪物渲染、品质光柱掉落物。
- [IsoVfxLayer.ts](../apps/client/src/game/iso/IsoVfxLayer.ts)：青云晴雪蓝 vs 赤霄墨焰红刀气弧/环形斩、受击火花、普攻/暴击/治疗/突破飘字与微震。
- [IsoWorldEngine.ts](../apps/client/src/game/iso/IsoWorldEngine.ts)：整合固定等距相机、WASD 与左键 A* 寻路、Sticky Targeting、Tab 切怪、右键追击普攻、施法条状态上报与 20Hz 移动同步/≤10Hz HUD 节流。
- [WorldCanvas.tsx](../apps/client/src/game/WorldCanvas.tsx) & [CharacterPreviewCanvas.tsx](../apps/client/src/ui/components/CharacterPreviewCanvas.tsx)：分别承载 PixiJS 8 世界画布与 2D 8 方向创角/试穿展示台。
- [isoEngine.test.ts](../apps/client/src/game/iso/isoEngine.test.ts)：WASD 向量、Tab 切怪、Sticky Targeting、精灵降级解析与六派兵器/双盟披风图标单测。

---

## 5. 踩坑记录、已知问题与工程红线

1. **离线切图白底防侵蚀**：建筑白墙、NPC 白袍与瓷器若出现大块内部镂空或边缘破损，先检查源图是否误用了纯 `#FFFFFF`（需用 `#ECE6DA` 暖米白），再微调 `scripts/process-iso-buildings.mjs` 中对应项的 `removeInteriorWhite` 阈值与 `minArea`。
2. **`sv_moxue_hall.glb` 烘焙黑影根因**：该模型含非标准量化 `tangent` 属性且法线索引错位，`scripts/iso-baker.html` 已做清理保护。
3. **资产命名正则红线**：`scripts/check-assets.mjs` 强制 `apps/client/public/assets/` 下所有目录与文件名符合 `/^[a-z0-9_]+(\.[a-z0-9]+)?$/`（全小写 `snake_case`，禁用 `-`、空格、中文与多余 `.`）。
4. **`m2.test.ts` 刷怪簇随机测试稳固化**：已改用确定性 Mulberry32 PRNG（`seeds = [101, 202, 303, 404, 505]`）并在 `apps/server/src/m2.test.ts` 对齐网格对角线加最大抖动上界（`MONSTER_PACK_SPACING + 8`），消除随机波动。
5. **本地工具配置勿误提交**：工作区内若存在 `.gemini/` 目录以及 `pnpm-workspace.yaml` 中本地 Agent skill 权限配置片段，属于本机环境产物，提交前请保持未暂存状态。
6. **正式发版零 `.glb` 瘦身已完成**：已将离线资产库统一整理为 `assets/raw/`（上游概念图、原始 `.glb`、`.fbx`）与 [assets/processed/](../assets/processed/)（`characters/`、`weapons/`、`animations/` 对称结构），并由 [scripts/check-assets.mjs](../scripts/check-assets.mjs) 强制校验客户端构建产物零 `.glb` 冗余。

---

## 6. 最近一次完整验收基线

- **`pnpm check:assets`**：`0` 错误、`0` 警告、`0` 提示。
- **`pnpm build:shared && pnpm typecheck && pnpm test && pnpm build`**：全量通过：
  - `@inksnow/shared`：`7` 个测试文件，`46` 项测试通过；
  - `@inksnow/server`：`23` 个测试文件，`77` 项测试通过；
  - `@inksnow/client`：`14` 个测试文件，`93` 项测试通过（累计 **216/216** 通过）；
  - 全量 `tsc` 与 `vite v6.4.6` 生产构建通过。

---

## 7. 下一阶段接手建议（按优先级）

1. **已完成 P0（青墨镇与桃溪古道实机浏览器视觉走查，2026-12-18）**：完成登录/选角演武台、青墨镇全区（含 8 向怪物、披风与切面刀光/Icons）与桃溪古道全区（5 NPC、4 怪立绘、山寨营地）浏览器走查与复测（`0` 控制台/HTTP 错误），并修复 4 项问题：
   - 修复 [IsoMapRenderer.ts](../apps/client/src/game/iso/IsoMapRenderer.ts) 中 `groundG` 置于草地 `TilingSprite` 下层导致青墨镇/桃溪古道清溪水体被完全遮盖的问题（含无 `points` 溪流四带水纹与拱桥底色去重）；
   - 调整 [isoMap.ts](../packages/shared/src/isoMap.ts) 中青墨镇月洞门坐标 `(36, 36) → (31, 41)` 消除与晴雪亭屋檐重叠、调整桃溪东帐 `(22, 4) → (24, -12)` 解除对 `hua_xiaoman` 的遮挡并同步重导 `starter_village.json` / `taoxi_road.json`；
   - 统一 [SkillsModal.tsx](../apps/client/src/ui/modals/SkillsModal.tsx) 中技能装配说明文案为 `1 / 2 / 3 / 4 / 5`；
   - 修复 [IsoEntityLayer.ts](../apps/client/src/game/iso/IsoEntityLayer.ts)、[IsoSpriteRegistry.ts](../apps/client/src/game/iso/IsoSpriteRegistry.ts) 与 [characterSheetLoader.ts](../apps/client/src/ui/components/characterSheetLoader.ts) 2.5D 披风渲染：预加载并接入全部 10 套 `t1–t5` 正邪真实 Low-Poly 披风立绘（区分 `Lv.10/20/40/60/80/100` 造型与 `cloak_lv100` 绝世星芒光效，`default` 保留原画多色、自定义染料柔和混色），按 8 方向动态切换角色精灵前后层级并校准肩领与侧面飘尾方向；补齐 [NpcModal.tsx](../apps/client/src/ui/modals/NpcModal.tsx) 未穿戴披风提示与 [GmModal.tsx](../apps/client/src/ui/modals/GmModal.tsx)「披风」试穿页签（含「恢复本色」），经青云/赤霄逐阶实机穿戴全向复测通过。
2. **推进 Tripo3D 3D 动态烘焙（五大门派 `.glb` 补模）**：
   - ✅ **桃溪古道 `4` 怪 8 方向四态动态精灵表（已完成，提交于 `13b6854`）**：已完成 `taoxi_bandit` / `taoxi_patrol` / `taoxi_chieftain` / `taoxi_leopard` Tripo HD `v3.5` 绑骨动作 `.glb` 与 `192×192` `20×8` 动态精灵表烘焙。
   - ✅ **双盟 `t1–t5` `10` 套披风真 `8 向 × 22 帧` 拆层烘焙（已完成，提交于 `d8f80be`）**：已完成全部 `10` 套双盟披风 Tripo HD `v3.5` 静态 `.glb`（`-90°` 偏转校准、挂载 `mixamorigSpine2`/`Spine02` 骨骼、`colorWrite: false` 身体深度遮挡 + 奔跑飘动/打坐收拢），烘焙 `256×256`、`22×8` 真 8 向拆层精灵表并接入实机 `IsoEntityLayer` 与选角演武台（保留 11 色染料混色与 `cloak_lv100` 星芒光效）。
   - ✅ **五大扩展门派 `165` 套角色/兵器 `.glb` 模具与拆层精灵表（`6/6` 全门派全部完工）**：✅ **流云阁 `sword` (`22+11`)、破阵营 `spear` (`22+11`)、杏林谷 `medic` (`22+11`)、追星楼 `bow` (`22+11`)、听风堂 `twinblade` (`22+11`) 已全部完成并烘焙**（累计 `132` 角色 + `76` 兵器 + `10` 披风 `8向×22帧` 拆层精灵表）。
3. **工程化收尾与后续规划**：
   - ✅ **工程化清理与打包瘦身已完成**：已收敛 `apps/server/src/m2.test.ts` 随机刷怪边界波动，将离线 `.glb` 模具与动作 JSON 统一归入 [assets/processed/](../assets/processed/)（`characters/`、`weapons/`、`animations/`），上游源文件统一归入 `assets/raw/`，打包产物 `apps/client/dist/assets/` 已达成零 `.glb`。
   - ⏳ **后续 Post-MVP 扩展**：接入 Tiled `.tmj` 地图导出管线以批量生产 `03–10` 大域，并在服务端基于 `ZoneRoom` 扩展 `DungeonRoom` 与 `ArenaRoom`。

---

## 8. 02 桃溪古道 · 青峰寨（`taoxi_road`）1:1 设定图复刻落地记录（2026-12-20）

### 8.1 全量 2D 手绘国风专属资产（100% 绿底 `#00c853` 质检零白边/零白洞）
- 归档源文件：`assets/raw/scenes/taoxi_road/handpainted/`（共 `13` 张原画）。
- 建筑（`apps/client/public/assets/iso/buildings/`）：`tx_tea_pavilion.png`（烘焙「**桃溪驿**」金字牌匾）、`tx_camp_tent.png` / `tx_camp_tent_r.png`（暖米黄帆布帐篷与水平镜像）、`tx_bandit_gate.png`（烘焙「**青峰寨**」金字牌匾，三段切片深度排序）、`tx_watchtower.png`（双层青瓦原木哨塔）、`tx_bandit_hut.png`（山寨原木营房）、`tx_bandit_hall.png`（烘焙「**聚义堂**」金字牌匾）。
- 地标/围墙/桥梁/青峰（`apps/client/public/assets/iso/landmarks/`）：`tx_palisade_nw.png` / `tx_palisade_ne.png`（等距 `+0.5`/`-0.5` 无缝尖木桩寨墙段）、`tx_flower_cart.png`（桃花双轮木花车）、`tx_bandit_banner.png`（橙红三角战旗）、`tx_wood_bridge_ew.png` / `tx_wood_bridge_ns.png`（山野原木拱桥）、`tx_green_peak_1.png` / `tx_green_peak_2.png`（双款青绿山水峰，彻底取代借用的青墨镇雪山与红枫）。
- 手绘舆图：`apps/client/public/assets/iso/ui/taoxi_road_map.png`（`1024×1024`），已接入大地图 [WorldMapModal.tsx](../apps/client/src/ui/modals/WorldMapModal.tsx) 与小地图 [MinimapCompassCard.tsx](../apps/client/src/ui/components/MinimapCompassCard.tsx)。

### 8.2 1:1 场景重构、碰撞、渲染与数值
- [collision.ts](../packages/shared/src/collision.ts)：基于多段线 S 形桃溪曲流（`TAOXI_CREEK_POLYLINE` / `getTaoxiCreekNearest`）与 3 座双轴向原木拱桥（`TAOXI_BRIDGES`: 北 `(-154,-4)` EW / 中 `(-152,118)` EW / 南 `(-16,158)` NS），以及双青峰山寨四面闭合木栅围墙（`TAOXI_STRONGHOLDS`）、营地三建筑、哨塔/木屋/聚义堂与 5 座嵌入式青绿岩峰碰撞。
- [isoMap.ts](../packages/shared/src/isoMap.ts)：修正 45° 等距方位，中心改回规整方形石板营地 `[-26..26]`（「桃溪驿」坐镇顶角 `(-18,-18)`、正中 `(0,0)` 大篝火、左右双帐、正南桃花花车与外圈 12 棵桃花树）；废除十字直道，复刻 9 条弯曲放射乡间土路；双山寨内置完整木栅围城、营房与「聚义堂」；南/东南重构为纯粹「十里桃林 + 野花草甸」（零竹子），北谷为苍翠阔叶松林与岩丘，外缘全量换为青绿山水峰（**零雪山、零红枫**）；已重导 `apps/client/public/assets/iso/maps/taoxi_road.json`（`57.3KB`，`blocked: 2339`，`props: 202`，`decals: 19`）。
- [IsoMapRenderer.ts](../apps/client/src/game/iso/IsoMapRenderer.ts)：新增桃溪春野宏观底色、多段线 S 曲流渲染、方形暖青石板 `camp_pad`、贴合围墙的方形暖黄夯土场坪 `biome_barren` 与 `buildTaoxiStrongholdWalls()` 木栅围城无缝拼接。
- [monsters.ts](../packages/shared/src/constants/monsters.ts)：已补齐六大门派与三护甲系 Lv.10/Lv.20 掉落池，并拉升桃溪怪数值至 `2150/2750/3450/8200 HP`、`112/128/146/195 ATK`、`520/660/820/2200 EXP`（`SPAWN_ZONES` 编制保持 `354` 怪 / `12` 首领不变）。
- **测试覆盖**：已同步更新 [isoMap.test.ts](../packages/shared/src/isoMap.test.ts)、[world.test.ts](../packages/shared/src/world.test.ts) 与 [taoxiRoad.test.ts](../apps/server/src/taoxiRoad.test.ts)。

### 8.3 后续可选项
- 既有桃溪 `5` NPC 与 `4` 怪物 PNG 绿底白洞专项复查与必要精修。

---

## 9. 宣纸风一键挂机设置与 `03–11` 全九大域纯 2D 手绘国风重制收官总账（2026-12-20）

### 9.1 已全部提交并推送至 `origin/main`（全 `11/11` 域 100% 完工）
- **`357376f` 一键挂机设置**：宣纸风三栏设置弹窗（`AutoHuntSettingsModal.tsx`）、原价随身自动买药（`1.5s` 冷却/部分补买/`30s` 缺银提示）、拾取即时分解/卖出（支持可堆叠白品杂物按 `prevQtyByUid` 增量 `maxQty` 安全卖出，绝不误动旧物）、巡逻半径 `20/35/50m`、省蓝阈值与缺药停止/读条回城保护，持久化至 `characters.auto_settings_json`（重登强制 `autoHunt=false`）。
- **`0598924` 03 翠松林海（`cuisong_forest`，`Lv.21–30`，A 类）**：`20` 项专属 2D 手绘资产（总览舆图、`pine_forest_pattern` 地砖、烘焙牌匾「松林驿亭」「松风茶亭」、山草堂药摊、巨熊林洞、断松岗石台、双松木拱桥、古松、双翠松岭、5 专属 NPC、4 专属怪物）；复用 `RiverChannelSpec` 曲流双桥碰撞与 `IsoMapRenderer` 分图底砖/粒子系统；补齐 6 门派 `Lv.20–30` 掉落。
- **`e4a85c7` 04 红枫剑谷（`redmaple_valley`，`Lv.31–40`，B 类）**：`17` 项专属 2D 手绘资产（总览舆图、烘焙牌匾「红枫谷口」「枫亭」「试剑」、八角试剑台、双石拱桥、红枫双岭、5 专属 NPC、4 专属怪物）；横贯枫溪三桥 + 北端东西双剑台 + 6 门派 `Lv.30–40` 掉落。
- **`25e00a4` 05 飞瀑栈道（`waterfall_plank`，`Lv.41–50`，B 类）**：`18` 项专属 2D 手绘资产（总览舆图、`waterfall_stone_pattern` 地砖、烘焙牌匾「飞瀑栈道」「听瀑亭」、水力锻坊、银练瀑布、双木索吊桥、烟峡双崖、5 专属 NPC、4 专属怪物含 `★银练水蛟`）；中峡急流三吊桥 + 北端双瀑 + 6 门派 `Lv.40–50` 掉落。
- **`1b037ce` 06 烟雨竹海（`bamboo_mist`，`Lv.51–60`，A 类）**：`18` 项专属 2D 手绘资产（总览舆图、烘焙牌匾「烟雨竹舍」「竹海驿亭」、机关锻坊、八卦阵坛、木甲阵柱、双翠竹拱桥、双竹岭、5 专属 NPC、4 专属怪物含 `★竹阵宗师傀儡`）；翡翠曲流三竹桥 + 西北/东南双阵坛 + 6 门派 `Lv.50–60` 掉落。
- **`006f2d8` 07 百草灵泽（`herb_marsh`，`Lv.61–70`，A 类）**：`19` 项专属 2D 手绘资产（总览舆图、`marsh_flower_pattern` 地砖、烘焙牌匾「百草药庐」「百草茶亭」、晒药架、灵王莲池、双木栈桥、碧玉灵莲簇、双花丘、5 专属 NPC、4 专属怪物含 `★百草灵王`）；碧玉莲溪三栈桥 + 西南/东北双灵王池 + 6 门派 `Lv.60–70` 掉落。
- **`9119b4e` 08 赤金熔炉谷（`crimson_forge`，`Lv.71–80`，B 类）**：`20` 项阳光豪迈名匠天工风 2D 手绘资产（总览舆图、`forge_ochre_pattern` / `lava_stream_pattern` 双无缝地砖、烘焙牌匾「赤金熔炉谷」「冰心茶亭」、天工高炉、天炉台、双玄铁拱桥、赤金矿车、双赤金岭、5 专属 NPC、4 专属怪物含 `★熔炉玄铁将`）；赤金流火渠三铁桥 + 北端双天炉台 + 6 门派 `Lv.70–80` 掉落与 `acc_lv80`/`cloak_lv80`。
- **`436bcc2` 09 听雪雄关（`snowlisten_pass`，`Lv.81–90`，B 类）**：`19` 项专属 2D 手绘资产（总览舆图、`snow_stone_pattern` 地砖、烘焙牌匾「听雪雄关」「听雪茶楼」、镇岳点将台、雄关箭楼、双覆雪女墙、演武战旗、双雪岭、5 专属 NPC、4 专属怪物含 `★镇岳演武统领`）；纯陆路校场女墙动线 + 双箭楼 + 双点将台 + 6 门派 `Lv.80–90` 掉落。
- **`dab7f2a` 10 映雪绝巅 · 墨雪论剑台（`snow_summit`，`Lv.91–100`，C 类）**：`18` 项专属 2D 手绘资产（总览舆图、`snow_field_pattern` 地砖、烘焙牌匾「映雪山门」「云海茶亭」、墨雪太极论剑台、双白玉云桥、古剑碑柱、双云海雪峰、5 专属 NPC、4 专属怪物含 `★墨雪论剑大宗师`）；冰蓝云涧三白玉云桥 + 双论剑台 + 6 门派 `Lv.90–100` 掉落与 `acc_lv100`/`cloak_lv100`。
- **`c831de6` 11 无极雪境 · 墨雪巅峰秘境（`paragon_realm`，`Lv.100 · 巅峰 1+`，`halfExtent=130`）**：`11` 项专属 2D 手绘资产（总览舆图、烘焙牌匾「无极阵枢」、正北单核「无极雪坛」、冰晶剑碑、双白玉冰桥、3 专属 NPC、3 专属怪物含 `★无极雪尊幻象`，复用 `snow_field` 与 `ss_cloud_snow_peak_*`）；冰蓝星河渠三白玉桥 + 6 门派 `Lv.100` 全槽位巅峰秘境掉落（同提交保留了工作区中既有 `AGENTS.md`/`docs/README.md`/`docs/iso-2d-asset-pipeline.md`/`docs/iso-map-design-spec.md` 规范更新）。

### 9.2 全 11 域总资产与自动化验收结论
- **纯 2D 零 `.glb` 实景交付**：全 11 域累计 **`56/56` 位专属 NPC**、**`45/45` 种专属怪物**、**`11/11` 张 `1024×1024` 手绘舆图**（同步接入 `WorldMapModal.tsx` 与 `MinimapCompassCard.tsx`）、**`11/11` 份导出静态地图 JSON**；全部切图均经 `#00FF00` 绿幕目视质检零残白、零误挖空（雪景/白玉采用 `edgeWhiteMinC: 244–245, edgeWhiteMaxDiff: 6–7, removeInteriorWhite: false, defringePasses: 0`）。
- **自动化回归全量覆盖**：
  - [isoMap.test.ts](../packages/shared/src/isoMap.test.ts)：全 `11` 张地图静态碰撞非空、出生点与全体 `56` 位 NPC 零碰撞且可行走、河渠阻挡与桥面畅通、营地至所有首领坪 A* 寻路可达、全部掉落 `itemId` / `itemPool` 合法且 **`11/11` 全图覆盖 6 大门派掉落**；
  - [isoEngine.test.ts](../apps/client/src/game/iso/isoEngine.test.ts)：校验 `apps/client/public/assets/iso/` 下 `11` 份 `maps/*.json`、`11` 张 `ui/*_map.png`、`56` 位 NPC 与 `45` 种怪物 manifest 登记及 PNG 实体文件 `100%` 齐备。


