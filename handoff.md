# 《墨雪江湖（InkSnow）》研发交接与下一步计划

> **更新时间**：2026-12-14  
> **当前阶段**：Wave 0 主角换装与 Tripo/Mixamo 底座、开发 `/ws` 代理、两行纯动作条（`ASDFG` + `ZXCV` + `Q/E`）与武功配置面板、右下角功能栏及 **P0 本地浏览器端到端冒烟与调优** 均已落地通过；下一步进入 **Wave 1 3D 资产量产入库** 或 **P3 江湖衣橱（外观幻化）**。

---

## 一、已完成交付摘要

### 1. 设计与美术制作文档
- **[`docs/character-and-equipment-visuals.md`](docs/character-and-equipment-visuals.md)**：确立「转职换装（132 套）× 正邪双盟分流 × 散件神兵/披风外挂 × 7 阶网格流光 × 右停靠拉近试衣」全栈规范（已在 [`docs/README.md`](docs/README.md) 与 [`docs/equipment.md`](docs/equipment.md) 建立交叉索引）。
- **[`docs/tripo-model-prompts-and-pipeline.md`](docs/tripo-model-prompts-and-pipeline.md)**：整理全部 **`165`** 个 Tripo 模型的统一画风母版（Style Bible）与逐件可直接复制的中文提示词（`132` 套主角、`30` 把门派兵器、`3` 件素雪基底披风），并完整拆解「Tripo 78 骨 vs Mixamo 52 骨」重定向底层逻辑及 Step 1–7 手把手量产 SOP。

### 2. 全栈代码落地（Wave 0 代码底座）
- **共享层（`@inksnow/shared`）**：
  - [`packages/shared/src/types.ts`](packages/shared/src/types.ts)、[`packages/shared/src/protocol.ts`](packages/shared/src/protocol.ts)：新增 `Gender`（`male` 少侠 / `female` 女侠）、`CloakDye`（11 色双盟色板）、`CosmeticOverrides`、`hideCloak` 与 `armorEnhance` 同步字段。
  - [`packages/shared/src/constants.ts`](packages/shared/src/constants.ts)、[`packages/shared/src/constants/assets.ts`](packages/shared/src/constants/assets.ts)：新增 `CLOAK_DYE_PALETTE`、6 门派 `HUMANOID_MOUNT_CALIBRATION`（`bow` 左手 `L_Hand` 持弓、`blade2` 左右手双持、背部 `Spine02` 披风）、5 级平滑降级 `resolveCharacterModelUrl`、`resolveWeaponVisual`、`resolveCloakVisual` 与 7 阶流光配置 `ENHANCE_VFX_TIERS` / `getEnhanceVfxSpec`。
  - [`packages/shared/src/assets.test.ts`](packages/shared/src/assets.test.ts)：补充外观降级、兵器/披风档位与 7 阶流光单元测试。
- **服务端（`@inksnow/server`）**：
  - [`apps/server/src/db/schema.ts`](apps/server/src/db/schema.ts)、[`apps/server/src/db/client.ts`](apps/server/src/db/client.ts)、[`apps/server/src/db/repository.ts`](apps/server/src/db/repository.ts)、[`apps/server/src/auth/routes.ts`](apps/server/src/auth/routes.ts)：新增 `gender`、`hide_cloak`、`cosmetic_overrides_json` 字段及老库自动迁移 `ensureCharacterColumns`，支持双性别创角校验。
  - [`apps/server/src/systems/ShopAndDyeSystem.ts`](apps/server/src/systems/ShopAndDyeSystem.ts)、[`apps/server/src/schema/ZoneState.ts`](apps/server/src/schema/ZoneState.ts)、[`apps/server/src/rooms/ZoneRoom.ts`](apps/server/src/rooms/ZoneRoom.ts)：实现 11 色双盟染坊权威校验、`dyeCloak` / `setHideCloak`、`set_hide_cloak` WS 消息、转职 `jobTier` 晋升金色突破光柱广播，以及防具最高强化值 `armorEnhance` 视野同步；[`apps/server/src/appearance.test.ts`](apps/server/src/appearance.test.ts) 覆盖端到端集成测试。
- **客户端与质检脚本（`@inksnow/client` & `scripts/`）**：
  - [`apps/client/src/game/EntityVisualAdapter.ts`](apps/client/src/game/EntityVisualAdapter.ts)：多角色容器缓存、5 级降级热切换、共享待机/跑动绑定与 `stripHorizontalRootMotion`、6 门派骨骼挂点、克隆材质金属微调与披风 11 色乘法染色+速度风摆、7 阶网格贴合流光及绑定 `vis.root.position` 的周身粒子 LOD（35m / 最多 8 人）。
  - [`apps/client/src/game/VfxPipeline.ts`](apps/client/src/game/VfxPipeline.ts)、[`apps/client/src/game/EngineHost.ts`](apps/client/src/game/EngineHost.ts)：新增 `spawnWeaponSlashArc` 动态挥砍刀芒与 `setTryOnCameraMode` 右侧停靠拉近试衣平滑运镜。
  - [`apps/client/src/game/CharacterPreviewHost.ts`](apps/client/src/game/CharacterPreviewHost.ts)、[`apps/client/src/ui/components/CharacterPreviewCanvas.tsx`](apps/client/src/ui/components/CharacterPreviewCanvas.tsx)、[`apps/client/src/ui/AuthScreen.tsx`](apps/client/src/ui/AuthScreen.tsx)、[`apps/client/src/ui/components/WuxiaChrome.tsx`](apps/client/src/ui/components/WuxiaChrome.tsx)、[`apps/client/src/ui/modals/InventoryModal.tsx`](apps/client/src/ui/modals/InventoryModal.tsx)、[`apps/client/src/ui/modals/NpcModal.tsx`](apps/client/src/ui/modals/NpcModal.tsx)、[`apps/client/src/App.tsx`](apps/client/src/App.tsx)：落地创角 3D 展示台（性别与 0 转/一转青云/一转赤霄试看、招式演示）及游戏内 `right-dock` 背包试衣与 11 色染坊界面。
  - [`scripts/check-assets.mjs`](scripts/check-assets.mjs)：角色 GLB 必需骨骼校检扩展至包含 `L_Hand`。

### 3. P0 联调修复、动作条重构与实机冒烟闭环
- **开发模式 `/ws` WebSocket 代理修复（`fe8030b`）**：[colyseusClient.ts](apps/client/src/net/colyseusClient.ts) 端点统一附带 `/ws` 前缀，[vite.config.ts](apps/client/vite.config.ts) `/ws` 代理支持 HTTP `matchmake` 与 WebSocket 升级转发。
- **两行纯动作条与专用武功配置面板（`e0dc48d`）**：
  - [hotbar.ts](packages/shared/src/hotbar.ts)、[SkillsModal.tsx](apps/client/src/ui/modals/SkillsModal.tsx)、[GameHud.tsx](apps/client/src/ui/GameHud.tsx)、[EngineHost.ts](apps/client/src/game/EngineHost.ts)：拆分第一行 `A S D F G` 纯主动武功自由动作条与第二行 `Z` 打坐 / `X` 回城 / `C` 蓝药（可切换品级） / `V` 红药（可切换品级） + `Q` 轻功 / `E` 拾取；普攻由左键点怪自动触发，怒气满 100% 由服务端自动引燃；右下角独立「江湖百阁」面板展示快捷键标注；配置落盘至 SQLite `characters.hotbar_json`。
- **P0 浏览器实机冒烟与调优**：
  - [VfxPipeline.ts](apps/client/src/game/VfxPipeline.ts) 静态引入 `@babylonjs/core/Shaders/particles.vertex` 与 `particles.fragment`，消除开发模式粒子着色器动态导入报错；
  - [EntityVisualAdapter.ts](apps/client/src/game/EntityVisualAdapter.ts) 新增 `updateNameplateText`，升级/改名时实时重绘 3D 头顶名牌；
  - 优化 `C`/`V` 药水槽简称（`小蓝药` / `山参精` / `小红药` / `中红药` / `九转丹`）、弹层定位及 `1440×900` 视口下创角表单与右停靠背包边距。

### 4. 已通过的基线校验
- `pnpm build:shared && pnpm typecheck && pnpm test && pnpm build && pnpm check:assets` 全部通过：
  - `@inksnow/shared`：`5` 个测试文件 `23` 条用例全部通过。
  - `@inksnow/server`：`11` 个测试文件 `29` 条用例全部通过。
  - `node scripts/check-assets.mjs` 输出 `"errors": []`；`apps/server/data/` 无测试污染。
- [`docs/tripo-model-prompts-and-pipeline.md`](docs/tripo-model-prompts-and-pipeline.md) 全部 `165` 条模型提示词前缀/后缀校验 `0` 偏差，且全篇提示词严格符合阳光武侠风格。

---

## 二、下一步工作计划（按优先级排序）

### P0：已完成 ✅
- 已通过 `http://localhost:5173` 本地浏览器端到端实机冒烟（注册创角 3D 预览、`/ws` 进图、两行动作条与 `SkillsModal` 装配、`C`/`V` 切药、右键/右停靠背包试衣、GM 转职与轻功/战斗），并完成粒子着色器、3D 名牌升级刷新与 `1440×900` 排版修复。
- 后续若新入库门派兵器/披风需微调握持偏角或贴背位置，可继续调整 [`packages/shared/src/constants/assets.ts`](packages/shared/src/constants/assets.ts) 中的 `HUMANOID_MOUNT_CALIBRATION`。

### P1：Wave 1 美术资产量产与全 6 门派动作入库
严格按照 [`docs/tripo-model-prompts-and-pipeline.md`](docs/tripo-model-prompts-and-pipeline.md) Step 1–7 执行：
1. **角色 `0` 转全门派补齐（`11` 套）**：保留现有 `blade.glb` 作为 `blade_male_t0` 基准，补齐 `blade_female_t0` 及 `sword` / `spear` / `medic` / `bow` / `blade2` 男女各 10 套，每套压至 `400–600 KB`。
2. **兵器与基础披风首批（`13` 件）**：生成并校准 6 门派 `t1` 入门兵器（`6` 把）、`t5` 百级绝世兵器（`6` 把）与 `cloak_t1.glb`（浅灰白素雪基底、下摆外扬 `18°` 防穿腿）。
3. **5 门派 Mixamo 动作库**：为 `sword` / `spear` / `medic` / `bow` / `blade2` 各上传 1 次静模取得参考骨架 `assets/characters/<sect>/<sect>_<gender>_mixamo_rig.fbx`，批量下载 `Without Skin · 30 FPS` 动作并通过 [`scripts/import-mixamo-anim.mjs`](scripts/import-mixamo-anim.mjs) 导出纯动作 `.json` 至 `apps/client/public/assets/anims/humanoid/<sect>/`。
4. **登记与验收**：将产出登记进 [`packages/shared/src/constants/assets.ts`](packages/shared/src/constants/assets.ts) 的 `CHARACTER_ASSET_MANIFEST` 与 `OPTIONAL_ASSET_MANIFEST`，运行 `pnpm check:assets && pnpm build:shared` 验收 `errors: []`。

### P2：Wave 2 一转正邪分流高潮（玩家出村即换装）
1. 生产 `1` 转青云正盟 / 赤霄豪盟男女共 `24` 套战袍（`<sect>_<gender>_t1_<righteous|evil>.glb`）。
2. **体积与骨骼铁律**：高转战袍只需在 Tripo 执行 `Auto-Rigging → Humanoid` 并导出 Static Rigged GLB（**不重复内嵌动画轨道**），通过 `gltf-transform optimize --compress meshopt --texture-compress webp --texture-size 1024` 控制单模体积。
3. 同步补齐 `12` 把 `t2`/`t3` 进阶兵器与 `cloak_t2.glb` 大氅。

### P3：Wave 3+ 高转百级圆满、衣橱与世界观持续推进
1. 补齐 `2–5` 转其余 `96` 套正邪战袍、`6` 把 `t4` 宗师兵器与 `cloak_t3.glb` 圣披，凑齐全部 `165` 件 Tripo 资产。
2. 基于服务端与共享层已预留的 `cosmeticOverrides`（`cosmetic_overrides_json`），扩展江湖衣橱界面（支持已解锁低转外观回溯幻化与披风款式切换）。
3. 衔接 [`docs/post-mvp-roadmap.md`](docs/post-mvp-roadmap.md) 推进怪物/NPC 3D 模型替换、音效表现与线上压测部署。

---

## 三、关键文件导航与交接红线

| 用途 | 路径 |
| :--- | :--- |
| 外观全栈架构真值 | [`docs/character-and-equipment-visuals.md`](docs/character-and-equipment-visuals.md) |
| Tripo 165 模型提示词与 Mixamo SOP | [`docs/tripo-model-prompts-and-pipeline.md`](docs/tripo-model-prompts-and-pipeline.md) |
| 资产清单与降级解析 / 挂点校准 | [`packages/shared/src/constants/assets.ts`](packages/shared/src/constants/assets.ts) |
| Mixamo 动作离线重定向脚本 | [`scripts/import-mixamo-anim.mjs`](scripts/import-mixamo-anim.mjs) |
| 美术资产命名/体积/骨骼自动质检 | [`scripts/check-assets.mjs`](scripts/check-assets.mjs) |
| 运行时换装、挂点与 7 阶流光渲染 | [`apps/client/src/game/EntityVisualAdapter.ts`](apps/client/src/game/EntityVisualAdapter.ts) |

**不可违背的工程红线（摘自 [`AGENTS.md`](AGENTS.md)）**：
1. 严禁在代码、配表、提示词或 UI 中使用暗黑、血腥、废土或修真术语；保持阳光明快武侠风格。
2. 严禁向 Babylon `new Texture()` 传入 `data:image/svg+xml`，必须使用同步 Canvas `DynamicTexture`，避免冻结全场景动画时钟。
3. 销毁 `AssetContainer.instantiateModelsToScene()` 创建的角色根节点时一律使用 `dispose(false, false)`，防止连带销毁共享材质造成白模。
4. 修改 `@inksnow/shared` 后须运行 `pnpm build:shared`；所有服务端测试须保持 `:memory:` 隔离，不向 `apps/server/data/` 写入测试数据库。
5. 每次提交前必须跑通：`pnpm build:shared && pnpm typecheck && pnpm test && pnpm build && pnpm check:assets`。
