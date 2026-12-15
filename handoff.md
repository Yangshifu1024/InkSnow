# 《墨雪江湖（InkSnow）》研发交接与下一步计划

> **更新时间**：2026-12-15  
> **当前阶段**：Wave 0 外观底座、P0 实机冒烟、全局宋体与选角/创角 3D 展示台重构、以及 **重刀侠客（`blade`）男/女全 `22` 套 3D 角色 + `5` 把神兵 + `10` 段全外置动作库** 已 100% 定版收官，跨门派「双垫图标尺 + Tripo HD `v3.5` + Mixamo 53 骨 + 纯外部动作 JSON」自动化管线已全面跑通；下一步进入 **其余五大门派（`medic` / `bow` / `sword` / `spear` / `blade2`）设定图审阅与 3D 建模、门派兵器/通用披风与专属招式入库** 及 **P3 江湖衣橱（外观幻化）**。

---

## 一、已完成交付摘要

### 1. 设计与美术制作文档
- **[`docs/character-and-equipment-visuals.md`](docs/character-and-equipment-visuals.md)**：确立「转职换装（132 套）× 正邪双盟分流 × 散件神兵/披风外挂 × 7 阶网格流光 × 右停靠拉近试衣」全栈规范（已在 [`docs/README.md`](docs/README.md) 与 [`docs/equipment.md`](docs/equipment.md) 建立交叉索引）。
- **[`docs/tripo-model-prompts-and-pipeline.md`](docs/tripo-model-prompts-and-pipeline.md)**：整理全部 **`165`** 个 Tripo 模型的统一画风母版（Style Bible）与逐件可直接复制的中文提示词（`132` 套主角、`30` 把门派兵器、`3` 件素雪基底披风），并已全面升级为实战定版的 **Tripo HD `v3.5` + Mixamo 标准 53 骨（`animations: 0` 纯静态绑骨 GLB）+ 通用参考尺 `mixamo_ref_tpose.fbx` + 100% 外部动作 JSON** 完整 SOP（含 `1.4` 节跨门派 4.5 头身标尺与 MCP 五步自动化黄金参数）。
- **[`docs/pitfalls-and-fixes.md`](docs/pitfalls-and-fixes.md)** & **[`AGENTS.md`](AGENTS.md)**：沉淀 10 大全栈与 3D 管线实战根因及 7 条多门派 3D 强制铁律（双垫图锁比例、`--prune false` 防剥骨、朝向自动对齐、待机/跑走/持武校正等）。

### 2. 全栈代码底座（Wave 0）
- **共享层（`@inksnow/shared`）**：
  - [`packages/shared/src/types.ts`](packages/shared/src/types.ts)、[`packages/shared/src/protocol.ts`](packages/shared/src/protocol.ts)：支持 `Gender`（`male` 少侠 / `female` 女侠）、`CloakDye`（11 色双盟色板）、`CosmeticOverrides`、`hideCloak`、`armorEnhance` 同步字段，以及 `CharacterSummary` 已穿戴兵器/强化/披风外观摘要字段。
  - [`packages/shared/src/constants.ts`](packages/shared/src/constants.ts)、[`packages/shared/src/constants/assets.ts`](packages/shared/src/constants/assets.ts)：落地 `CLOAK_DYE_PALETTE`、6 门派 `HUMANOID_MOUNT_CALIBRATION`（`bow` 左手 `L_Hand` 持弓、`blade2` 左右手双持、背部 `Spine02` 披风）、5 级平滑降级 `resolveCharacterModelUrl`、`resolveWeaponVisual`、`resolveCloakVisual`、7 阶流光配置 `ENHANCE_VFX_TIERS` / `getEnhanceVfxSpec` 及已定版的重刀全 `22` 套 + `5` 把兵器 + `10` 段全外置动作清单。
  - [`packages/shared/src/assets.test.ts`](packages/shared/src/assets.test.ts)：覆盖外观降级、兵器/披风档位与 7 阶流光单元测试。
- **服务端（`@inksnow/server`）**：
  - [`apps/server/src/db/schema.ts`](apps/server/src/db/schema.ts)、[`apps/server/src/db/client.ts`](apps/server/src/db/client.ts)、[`apps/server/src/db/repository.ts`](apps/server/src/db/repository.ts)、[`apps/server/src/auth/routes.ts`](apps/server/src/auth/routes.ts)：支持 `gender`、`hide_cloak`、`cosmetic_overrides_json` 落盘与自动迁移，并在 `listCharactersByAccount` / `createCharacter` 返回当前装备兵器/披风外观供选角 3D 展示台直接渲染。
  - [`apps/server/src/systems/ShopAndDyeSystem.ts`](apps/server/src/systems/ShopAndDyeSystem.ts)、[`apps/server/src/schema/ZoneState.ts`](apps/server/src/schema/ZoneState.ts)、[`apps/server/src/rooms/ZoneRoom.ts`](apps/server/src/rooms/ZoneRoom.ts)：实现 11 色双盟染坊、`dyeCloak` / `setHideCloak`、转职 `jobTier` 晋升光柱与 `armorEnhance` 视野同步；[`apps/server/src/appearance.test.ts`](apps/server/src/appearance.test.ts) 覆盖端到端集成测试。
- **客户端与质检脚本（`@inksnow/client` & `scripts/`）**：
  - [`apps/client/src/game/EntityVisualAdapter.ts`](apps/client/src/game/EntityVisualAdapter.ts)、[`apps/client/src/game/BladeAnimLoader.ts`](apps/client/src/game/BladeAnimLoader.ts)：多角色容器缓存、5 级降级热切换、全外置动作绑定（忽略 `mixamorig:` 冒号）、`resolveHumanoidFacingYaw` 自动对齐 `+Z` 朝向、Mixin/Mixamo 右手重刀挂载校准 `(0, 35°, -90°)` 缩放 `0.72`、披风 11 色乘法染色+速度风摆、7 阶网格流光及 35m 粒子 LOD。
  - [`apps/client/src/game/VfxPipeline.ts`](apps/client/src/game/VfxPipeline.ts)、[`apps/client/src/game/EngineHost.ts`](apps/client/src/game/EngineHost.ts)：动态挥砍刀芒 `spawnWeaponSlashArc` 与右停靠拉近试衣平滑运镜 `setTryOnCameraMode`。
  - [`scripts/import-mixamo-anim.mjs`](scripts/import-mixamo-anim.mjs) & [`scripts/check-assets.mjs`](scripts/check-assets.mjs)：支持 `detectWrapperYawToPlusZ` 自动朝向、`--upright-deg`、`--align-legs`、Mixamo `53` 骨/体积（主角 `≤ 1.5 MB`、兵器 `≤ 500 KB`、动作 JSON `< 512 KB`）/三角面硬校检。

### 3. P0 联调修复、两行纯动作条与实机冒烟闭环
- **开发模式 `/ws` 代理修复（`fe8030b`）**：[colyseusClient.ts](apps/client/src/net/colyseusClient.ts) 与 [vite.config.ts](apps/client/vite.config.ts) 统一支持 `/ws` 代理与 WebSocket 升级转发。
- **两行纯动作条与专用武功配置面板（`e0dc48d`）**：[hotbar.ts](packages/shared/src/hotbar.ts)、[SkillsModal.tsx](apps/client/src/ui/modals/SkillsModal.tsx)、[GameHud.tsx](apps/client/src/ui/GameHud.tsx)、[EngineHost.ts](apps/client/src/game/EngineHost.ts) 拆分第一行 `A S D F G` 纯武功自由动作条与第二行 `Z` 打坐 / `X` 回城 / `C` 蓝药 / `V` 红药 + `Q` 轻功 / `E` 拾取；右下角功能面板标注快捷键，配置落盘至 SQLite `characters.hotbar_json`。
- **P0 浏览器冒烟与调优（`5b8499d`）**：静态引入粒子着色器、升级实时重绘 3D 头顶名牌、水平脚下选定光环与平滑停步修正。

### 4. 选角/创角 3D 试看台重构、全局宋体与重刀门派全套 3D 资产收官（`c65d402` → 本次提交）
- **全局宋体与三态选角/创角体验（`f867afe`）**：
  - [index.html](apps/client/index.html)、[styles.css](apps/client/src/styles.css) 及 Babylon 3D 画布名牌/摊位牌全局切换为 `Noto Serif SC` / 宋体字栈；
  - [AuthScreen.tsx](apps/client/src/ui/AuthScreen.tsx)、[App.tsx](apps/client/src/App.tsx) 与 [CharacterPreviewHost.ts](apps/client/src/game/CharacterPreviewHost.ts) 区分「无角色引导页」「已有角色带当前兵器/披风试看与返回名录自动刷新」「六大门派竖排择宗 + 主舞台 0–5 转青云/赤霄全档试看」，移除自动旋转并将拖拽旋转灵敏度提升至 `angularSensibilityX = 240` / `angularSensibilityY = 300`。
- **全外置 10 段动作库定版（`c65d402` / `f867afe`）**：
  - 全局共用 `apps/client/public/assets/anims/humanoid/shared/` 7 段基础动作：`idle.json`（`--upright-deg 16`，头部俯仰 `-1.14°` 防低头驼背）、`walk.json` & `run.json`（`--align-legs` 消除背后鸭子腿，支持轻功开闭切换走/跑）、`sit.json`（`--fps 20`，`381.2 KB`）、`fall.json`、`dance_male.json`、`dance_female.json`；
  - 重刀门派专属 3 段招式：`apps/client/public/assets/anims/humanoid/blade/slash_01..03.json`；全 10 份动作均为 `52` 骨对齐 / `53` 轨道 / 体积均 `< 512 KB`。
- **重刀 `5` 把神兵与 GM 正邪切换（`f7940ee` / `d166901`）**：
  - `apps/client/public/assets/models/weapons/blade/blade_wp_t1..t5.glb`（`141–294 KB`）全部握柄归零、刃尖朝 `+Y`，右手挂载对齐行走正前方；支持 `/gm zheng|xie` 即时切换双盟。
- **重刀男/女全 `22` 套 3D 角色同尺收官（`f867afe` + 本次提交）**：
  - 以 `blade_male_t0_concept.jpg`、`blade_female_t0_concept.jpg` 与 `blade_male_t4_righteous` 为双垫图标尺，重铸少侠比例偏移的 `9` 套并新建女侠全 `11` 套；
  - 全部 `22` 套均按 Tripo HD `v3.5-20261108` + `tripo_rig_model(biped, mixamo)` + `2048` WebP + Meshopt + `--prune false` 产出，体积 `359.1–686.7 KB`、面数 `13,464–13,938`、`neckY ∈ [0.596, 0.627]`、`headTopY ∈ [0.728, 0.765]`、`ratio ∈ [5.18, 5.74]`，并在浏览器创角展示台验证男女 0–5 转正面朝向、分片战裙清晰分腿与招式挥砍无误。

### 5. 全服 `165` 件 3D 资产实时进度盘点

| 门派 / 类别 | 上游 2D 设定图（`assets/characters/<sect>/`） | 运行时角色 GLB（`public/.../characters/`） | 门派兵器 / 披风 GLB | 专属招式 JSON（`anims/humanoid/<sect>/`） | 当前状态与缺口说明 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **重刀侠客 `blade`** | `21 / 21`（+ `t4_righteous` 标尺原模） | **`22 / 22`** ✅ | **`5 / 5`** ✅ | **`3 / 3`** ✅ | **全套 100% 定版收官** |
| **妙手医 `medic`** | **`22 / 22`** ✅ | `0 / 22` | `0 / 5` | `0 / 3` | 设定图已齐，待用户审阅确认后批量 Tripo 建模 |
| **神机弓 `bow`** | **`22 / 22`** ✅ | `0 / 22` | `0 / 5` | `0 / 3` | 设定图已齐，待用户审阅确认后批量 Tripo 建模 |
| **轻剑客 `sword`** | `8 / 22` | `0 / 22` | `0 / 5` | `0 / 3` | 已有男女 `t0`、`t1_righteous`、`t1_evil`、`t2_evil`；缺男女 `t2_righteous` 及 `t3–t5` 青云/赤霄共 `14` 张设定图 |
| **长枪将 `spear`** | `2 / 22` | `0 / 22` | `0 / 5` | `0 / 3` | 已有男女 `t0`；缺男女 `t1–t5` 青云/赤霄共 `20` 张设定图 |
| **影刃客 `blade2`** | `0 / 22` | `0 / 22` | `0 / 5` | `0 / 3` | 待按标尺生成全 `22` 张设定图 |
| **通用披风 `cloak`** | — | — | `0 / 3` | — | 待制作 `cloak_t1..t3.glb` 素雪基底披风 |

### 6. 已通过的基线校验
- `pnpm check:assets`：扫描全部 `27` 个运行时 GLB（`22` 套角色 + `5` 把重刀）与 `10` 个外部动作 JSON，`errors: []`、`warnings: []`、`notes: []`。
- `pnpm build:shared && pnpm typecheck && pnpm test && pnpm build`：全部零错误通过（`@inksnow/server` `11` 个测试文件 `29` 项测试全绿、`apps/server/data/` 无测试污染）。

---

## 二、下一步工作计划（严格按定版 v2 管线执行）

### 第一步：五大门派角色设定图补齐审阅与批量 Tripo 3D 建模（剩余 `110` 套角色）
1. **先送审已有全套设定图**：先为已完成 2D 原画的 **`medic`（`22` 张）** 与 **`bow`（`22` 张）** 组织审阅画册确认（注意核查紧凑发冠不超高、女侠分片及膝战裙双腿分离清晰、腋下无大袖/连体披风遮挡），**严格遵守“用户确认设定图后再启动 Tripo 建模”**。
2. **补齐剩余 `3` 门派设定图**：以 `assets/characters/blade/blade_male_t0_concept.jpg` / `blade_female_t0_concept.jpg` 与 `blade_male_t4_righteous` 为双垫图标尺，按同套规范补齐 `sword`（`14` 张）、`spear`（`20` 张）、`blade2`（`22` 张）设定图并送审确认。
3. **批量 Tripo MCP 制模与 `--prune false` 压包**：
   - 统一参数：`tripo_image_to_model`（`family: "hd"`, `model_version: "v3.5-20261108"`, `texture: true`, `texture_quality: "standard"`, `pbr: true`, `delight: true`, `face_limit: 14000`）→ `tripo_rig_model(topology: "biped", spec: "mixamo")`（`animations: 0`）→ `tripo_export_model(format: "glb", texture_size: 2048)` → `npx @gltf-transform/cli optimize <raw.glb> <out.glb> --compress meshopt --texture-compress webp --texture-size 2048 --prune false`（仅当 `> 1.5 MB` 时降级 `1024`）；
   - 入库登记进 [`packages/shared/src/constants/assets.ts`](packages/shared/src/constants/assets.ts) `CHARACTER_ASSET_MANIFEST`，并跑通骨架比例复查（`neckY` / `headTopY` / `approxHeadRatio` 收敛在 `t0`/`t4_righteous` 标尺区间）。

### 第二步：五大门派 `25` 把兵器、`3` 件通用披风与 `15` 段门派专属招式入库
1. **通用 7 动作零重导直接共享**：`anims/humanoid/shared/{idle,walk,run,sit,fall,dance_male,dance_female}.json` 已面向标准 Mixamo 53 骨全部定版，**五大新门派直接复用，不要重导**。
2. **仅补 `15` 段门派专属招式**：无需向 Mixamo 上传新角色模型，直接从 Mixamo 下载 `Without Skin · 30 FPS` 招式 `.fbx`，以通用 `assets/animations/mixamo/mixamo_ref_tpose.fbx` 为 `--ref`、各门派 `*_male_t0.glb` 为 `--target` 运行 [`scripts/import-mixamo-anim.mjs`](scripts/import-mixamo-anim.mjs)，输出 `anims/humanoid/<sect>/slash_01..03.json`（`< 512 KB`）并登记 `SECT_SLASH_ANIM_MANIFEST`。
3. **兵器、披风与双态握持校准**：制作 `sword`/`spear`/`medic`/`bow`/`blade2` 各 `t1–t5` 兵器（`face_limit: 2500`，握柄居中 `(0,0,0)`、刃尖/弓梢朝 `+Y`，`--texture-size 1024`，`≤ 500 KB`）与 `cloak_t1..t3.glb`（素雪浅灰白基底、下摆向后外倾 `18°` 防穿腿），在 `idle` 与 `walk` 双态实机核验右手单持、`bow` 左手 `L_Hand` 与 `blade2` 双手双持朝向并微调 `HUMANOID_MOUNT_CALIBRATION`。

### 第三步：P3 江湖衣橱外观幻化与后续里程碑
1. 基于服务端/共享层已预留的 `cosmeticOverrides`（`cosmetic_overrides_json`），扩展江湖衣橱界面（已解锁低转外观回溯幻化与披风款式切换）。
2. 衔接 [`docs/post-mvp-roadmap.md`](docs/post-mvp-roadmap.md) 推进怪物/NPC 3D 模型替换、音效系统与线上压测部署。

---

## 三、关键文件导航与交接红线

| 用途 | 路径 |
| :--- | :--- |
| 最高工程协作规范（每次对话自动注入） | [`AGENTS.md`](AGENTS.md) |
| 外观全栈架构真值 | [`docs/character-and-equipment-visuals.md`](docs/character-and-equipment-visuals.md) |
| Tripo HD v3.5 模型提示词与 Mixamo SOP | [`docs/tripo-model-prompts-and-pipeline.md`](docs/tripo-model-prompts-and-pipeline.md) |
| 实战 10 大踩坑与根因手册 | [`docs/pitfalls-and-fixes.md`](docs/pitfalls-and-fixes.md) |
| 资产清单与降级解析 / 挂点校准 | [`packages/shared/src/constants/assets.ts`](packages/shared/src/constants/assets.ts) |
| 动作外部 JSON 加载与自动朝向对齐 | [`apps/client/src/game/BladeAnimLoader.ts`](apps/client/src/game/BladeAnimLoader.ts) |
| 运行时换装、挂点与 7 阶流光渲染 | [`apps/client/src/game/EntityVisualAdapter.ts`](apps/client/src/game/EntityVisualAdapter.ts) |
| Mixamo 动作离线重定向脚本 | [`scripts/import-mixamo-anim.mjs`](scripts/import-mixamo-anim.mjs) |
| 美术资产命名/体积/骨骼自动质检 | [`scripts/check-assets.mjs`](scripts/check-assets.mjs) |

**不可违背的工程与美术管线红线（摘自 [`AGENTS.md`](AGENTS.md)）**：
1. 严禁在代码、配表、提示词或 UI 中使用暗黑、血腥、废土或修真术语；保持阳光明快武侠风格。
2. 严禁脱离双垫图标尺裸跑文生 3D 生成主角；所有角色压包必须带 `--prune false` 且**严禁内嵌动画进 `.glb`**。
3. 严禁按文件名硬编码模型朝向，统一由 `resolveHumanoidFacingYaw` / `detectWrapperYawToPlusZ` 自动对齐 `+Z` 并忽略 `mixamorig:` 冒号。
4. 向 Tripo S3 预签名 URL 上传图片必须用 Node `fetch` `PUT`（Windows `curl.exe --upload-file` 会 403），下载禁 `--http2`，严禁打印任何带签名 URL。
5. 严禁向 Babylon `new Texture()` 传入 `data:image/svg+xml`，必须使用同步 `DynamicTexture`；销毁实例化角色节点一律使用 `dispose(false, false)`。
6. 每次代码/资产改动提交前必须跑通：`pnpm check:assets` + `pnpm build:shared` + `pnpm typecheck` + `pnpm test` + `pnpm build`（PowerShell 5.1 使用 `;` 与 `$LASTEXITCODE`）。
