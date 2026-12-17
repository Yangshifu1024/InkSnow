# 《墨雪江湖（InkSnow）》2D 等距客户端（PixiJS 8）交接文档

> **分支**：`feat/iso-2d-demo`（保留 `main` 原 3D Three.js 版本可随时回滚）  
> **设计定位**：完整保留《墨雪江湖》阳光武侠世界观、门派配表、Colyseus 权威服务端与既有 3D 模型/动画资产，客户端切换为 **PixiJS 8 纯 2D 等距引擎** 与 **2D 8 方向精灵展示台**，承接经典俯视角 MMORPG（Dreadmyst）的视角稳定性、表驱动稀疏地图组织与操作手感。

---

## 1. 本地启动与快速试玩

```bash
# 1. 确认位于 feat/iso-2d-demo 分支并安装新增依赖 (pixi.js ^8.23.0)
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
| `1`–`5` / `R` | 释放动作条 5 格主动武功（原 `ASDFG` 改为 `12345`） / `R` 门派爆发技 |
| `Q` / `Z` / `X` / `C` / `V` | 轻功 / 打坐调息 / 青墨回城符 / 蓝药 / 红药 |
| `E` 或 `Space` / `F` | 拾取最近掉落 / 与选中 NPC 交互或攻击 |
| **鼠标滚轮** | 缩放固定等距镜头（`0.65× ~ 1.8×`） |

---

## 2. 架构与核心改动清单

### 2.1 共享层（`@inksnow/shared`）
- [packages/shared/src/isoMap.ts](file:///d:/Codes/InkSnow/packages/shared/src/isoMap.ts) & [index.ts](file:///d:/Codes/InkSnow/packages/shared/src/index.ts)：
  - **2:1 等距投影与 8 方向量化**：`ISO_HALF_W = 28`、`ISO_HALF_H = 14`，提供 `worldToIsoScreen`、`isoScreenToWorld`、`isoScreenDirToWorld`、`isoDirToWorldYaw`、`worldYawToIsoDir`。
  - **稀疏地图结构 `IsoMapData`**：定义 `IsoCellFlag`（`WALKABLE = 0x00`、`BLOCKED = 0x20`、`WATER = 0x40`、`LOS_BLOCKED = 0x60`）、`decals`、`props`、`gameObjects`、`zones` 与 `blockedCells`。
  - **`buildIsoMapData(mapId)`**：按青墨镇真实建筑、清溪、木拱桥、城门坐标与桃溪古道/扩展大域生成确定性地图数据，并强制保障全部 NPC 与出生点所在格可走。
  - **`IsoNavGrid`**：8 方向 Octile 启发式 A* 寻路（禁止穿墙角切角 + 视线拉直平滑 + 阻挡终点吸附）与 Bresenham `hasLineOfSight` 视线检测。
- [packages/shared/src/hotbar.ts](file:///d:/Codes/InkSnow/packages/shared/src/hotbar.ts)：`HOTBAR_SKILL_KEYS` 调整为 `['1', '2', '3', '4', '5']`。
- [packages/shared/src/isoMap.test.ts](file:///d:/Codes/InkSnow/packages/shared/src/isoMap.test.ts)：投影往返、WASD 向量、8 方向量化、NPC 可走性、清溪阻挡/木桥通行及 A* 寻路单测。

### 2.2 离线 3D → 2D 烘焙管线与静态资产
- 管线脚本：[scripts/bake-iso-sprites.mjs](file:///d:/Codes/InkSnow/scripts/bake-iso-sprites.mjs) + [scripts/iso-baker.html](file:///d:/Codes/InkSnow/scripts/iso-baker.html)，根 `package.json` 新增 `pnpm bake:iso`。
- 运行时产出（[apps/client/public/assets/iso/](file:///d:/Codes/InkSnow/apps/client/public/assets/iso)）：
  - **建筑（`buildings/`，`11` 张透明底等距 PNG + `buildings_manifest.json`）**：`sv_moxue_hall`、`sv_bailian_forge`、`sv_jubao_shop`、`sv_chunfeng_inn`、`sv_jinxiu_dye`、`sv_yizhan_pavilion`、`sv_gaze_pavilion` 及 `sv_town_gate_n/s/e/w`。
  - **角色（`characters/`，`8` 套 `22×8` 帧 8 方向精灵表 + `.json` + `characters_manifest.json`）**：`blade_male_t0`、`blade_female_t0`、`blade_male_t1_righteous/evil`、`blade_female_t1_righteous/evil`、`blade_male_t4_righteous/evil`（均挂载对应阶位重刀，含站姿 4 帧 / 疾跑 6 帧 / 挥刀 6 帧 / 打坐 2 帧 / 倒地 4 帧）。
  - **静态地图 JSON（`maps/`）**：`starter_village.json`（44.8 KB）与 `taoxi_road.json`（14.3 KB）。

### 2.3 PixiJS 8 纯 2D 客户端（`@inksnow/client`）
- [IsoSpriteRegistry.ts](file:///d:/Codes/InkSnow/apps/client/src/game/iso/IsoSpriteRegistry.ts)：加载建筑与 8 方向切片纹理缓存，内置 `resolveBakedIsoCharacterKey` 5 级优雅降级（未烘焙阶位/门派自动降级至已烘焙图集，零 404），并生成桃花/松/枫/橡/竹树、石灯笼、驿碑等程序化纹理。
- [IsoMapRenderer.ts](file:///d:/Codes/InkSnow/apps/client/src/game/iso/IsoMapRenderer.ts)：优先读取 `./assets/iso/maps/${mapId}.json`，回退 `buildIsoMapData`；分层渲染地表草簇/石板/清溪波纹/安全区阵纹、地面点击波纹与选中环、实时 `screenY` Y-Sort 建筑/植被/实体与视口裁剪。
- [IsoEntityLayer.ts](file:///d:/Codes/InkSnow/apps/client/src/game/iso/IsoEntityLayer.ts)：8 方向玩家动画、披风染色、+1~+15 淬锋光环、打坐/狂怒/摆摊标牌；差异化 NPC 造型与交互挂点；青墨镇/桃溪/扩展怪物精灵与 Boss/主动怪标示；品质光柱掉落物。
- [IsoVfxLayer.ts](file:///d:/Codes/InkSnow/apps/client/src/game/iso/IsoVfxLayer.ts)：青云晴雪蓝 vs 赤霄墨焰红刀气弧/环形斩、受击火花、普攻/暴击/治疗/突破飘字与微震。
- [IsoWorldEngine.ts](file:///d:/Codes/InkSnow/apps/client/src/game/iso/IsoWorldEngine.ts)：整合固定等距相机、WASD 与左键 A* 寻路、Sticky Targeting、Tab 切怪、右键追击普攻、施法条状态上报与 20Hz 移动同步/≤10Hz HUD 节流。
- [WorldCanvas.tsx](file:///d:/Codes/InkSnow/apps/client/src/game/WorldCanvas.tsx) & [CharacterPreviewCanvas.tsx](file:///d:/Codes/InkSnow/apps/client/src/ui/components/CharacterPreviewCanvas.tsx)：保持原有组件接口兼容，分别承载 PixiJS 8 世界画布与 2D 8 方向创角/试穿展示台。
- [GameHud.tsx](file:///d:/Codes/InkSnow/apps/client/src/ui/GameHud.tsx)、[AuthScreen.tsx](file:///d:/Codes/InkSnow/apps/client/src/ui/AuthScreen.tsx)、[hudStore.ts](file:///d:/Codes/InkSnow/apps/client/src/state/hudStore.ts)、[App.tsx](file:///d:/Codes/InkSnow/apps/client/src/App.tsx)、[types.ts](file:///d:/Codes/InkSnow/apps/client/src/game/types.ts)：接入 `pixi-iso-2d` 后端标示、施法进度条、NPC 目标印章及键位提示条。
- [isoEngine.test.ts](file:///d:/Codes/InkSnow/apps/client/src/game/iso/isoEngine.test.ts)：WASD 向量、Tab 切怪、Sticky Targeting 与精灵降级解析单测。

---

## 3. 踩坑记录与设计约束

1. **`sv_moxue_hall.glb` 烘焙黑影根因**：该模型含非标准量化 `tangent` 属性且 `normalTexture` / `metallicRoughnessTexture` 索引错位，在无头 Chrome 离屏烘焙下导致法线计算全黑。`scripts/iso-baker.html` 的 `tuneSunnyMaterials` 已做 `deleteAttribute('tangent')` 并针对该建筑清理错位贴图，复烘后恢复正常明快色彩。
2. **资产命名规范**：`scripts/check-assets.mjs` 强制 `apps/client/public/assets/` 下所有目录与文件名符合 `/^[a-z0-9_]+(\.[a-z0-9]+)?$/`（仅小写字母、数字与下划线）。新增任何 `iso/` 文件严禁出现连字符 `-` 或多余 `.`。
3. **2D 创角展示台控件布局**：`AuthScreen.tsx` 顶部已放置阶位/阵营与操作提示条，因此 `CharacterPreviewCanvas.tsx` 将 8 方向旋转与动作切换栏固定在底部（`bottom-3`），避免遮挡点击。

---

## 4. 验收记录

- `pnpm check:assets`：`0` 错误、`0` 警告。
- `pnpm build:shared && pnpm typecheck && pnpm test && pnpm build`：全量通过（`shared` 30 项 + `server` 29 项 + `client` 13 项，共 **72/72** 测试通过）。
- **真机浏览器端到端试玩**：在 `http://localhost:3001`（`SQLite :memory:`）实测注册建角、2D 8 方向预览转向与挥刀、进入青墨镇（`data-renderer-backend="pixi-iso-2d"`）、墨雪堂/三 NPC 渲染、WASD 与点击寻路、Tab 切怪与技能战斗飘字，全程零控制台/页面报错；验收后已关闭临时测试服务端。

---

## 5. 后续演进建议

1. **按三轨流水线量产 2D 资产**（唯一真值规范见 [iso-2d-asset-pipeline.md](./iso-2d-asset-pipeline.md)）：
   - **轨道一（静物纯 2D 直出，零 `.glb`）**：直接将 `assets/scenes/starter_village/buildings/*.jpg` 与 `landmarks/*.jpg` 抠图去白底（西侧建筑水平镜像）替换升级青墨镇建筑，后续大域建筑/植被/Props 与站桩 NPC 均不再走 Tripo3D；
   - **轨道二（主角离线模具烘焙）**：扩展 `scripts/iso-baker.html` 补烘剩余 `t2/t3/t5` 及 `t4` 女号重刀与其余五大门派角色精灵表（发版前将 `.glb` 模具迁出 `public/`）；
   - **轨道三（野兽/异形怪纯 2D）**：采用 4 方向（2 朝向左右镜像）帧序列精灵替换程序化矢量绘制。
2. **接入 Tiled 地图工作流**：建立 `Tiled (.tmj)` → `IsoMapData` JSON 导出脚本，高效生产 `03–10` 号大域与更多副本关卡。
3. **秘境副本与竞技场房间**：在服务端基于 `ZoneRoom` 扩展 `DungeonRoom`（1 人/4 人钥匙准入与 Boss 条件技能轮询）与 `ArenaRoom`（2v2 演武场），复用 `IsoNavGrid.hasLineOfSight` 实现卡墙角掩体博弈。
