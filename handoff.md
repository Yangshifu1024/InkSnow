# 《墨雪江湖（InkSnow）》研发交接与下一步计划

> **更新时间**：2026-12-16  
> **当前阶段**：
> 1. **核心玩法与门派设定定版**：六大门派完成江湖化更名与五言绝句入库、`blade2 → twinblade` 全栈重构、披风视觉升级为 `5 转 × 青云/赤霄双盟（10 件）`；
> 2. **美术风格全仓升级为 Low-Poly（Flat Shading）+ 握拳 T-Pose**：已入库重刀男女全 `22` 套 + 其余 5 门派男女 `0转` `10` 套（共 `32` 套）**新版 Low-Poly 握拳 2D 设定图 + `*_showcase.jpg` 展示图**（提交 `1e505bb` / `0bd446a`）；
> 3. **武器正邪分流与全仓文档对齐**：断雪门重刀率先从旧版 5 档升级为 **`t0 通用（青墨练武刀） + t1–t5 青云/赤霄双盟（10 把）= 11 把` 独立命名 Low-Poly 方案**，全仓角色/兵器/披风/NPC/怪物及青墨镇建筑提示词同步对齐 Low-Poly 标准；
> 4. **青墨镇场景总规与阶段 A1/A2 落地**：已完成 [docs/starter-village-level-design.md](docs/starter-village-level-design.md)、阶段 A1 白盒纠偏与 21 项场景概念图（提交 `d421265` / `10549c1`）。

---

## 一、本轮重要变更与已完成交付摘要

### 1. 六大门派江湖化更名、五言绝句与 ID 统一（`5cd6e29` / `baa8762` / `f043f42`）
- **六大门派正式名称与 `sectId`**：
  | `sectId` | 门派名称 | 兵器 | 门派五言绝句 |
  | :--- | :--- | :--- | :--- |
  | `blade` | **断雪门** | 重刀 | 横刀断雪峰，一啸卷长虹。 / 侠骨迎霜立，豪情照碧空。 |
  | `sword` | **流云阁** | 长剑 | 青锋裁晓雾，素袂逐流云。 / 踏月惊鸿影，松风剑底闻。 |
  | `spear` | **破阵营** | 长枪 | 红缨照晓阳，一骑破千行。 / 胆气凌云起，银枪定八荒。 |
  | `medic` | **杏林谷** | 玉扇 | 玉扇摇花雨，青囊济世人。 / 竹风随袖起，一笑满林春。 |
  | `bow` | **追星楼** | 长弓 | 登楼揽九天，落月满弓弦。 / 笑指穿杨处，流星破晓烟。 |
  | `twinblade` | **听风堂** | 双刃 | 侧耳听风语，双锋映落霞。 / 来时惊宿鸟，去处踏飞花。 |
- **ID 重构与洁净起步**：旧 ID `blade2` 已全栈统一更名为 `twinblade`（`TwinbladeSkillId` / `TwinbladeQigongId` 等，覆盖共享包、服务端、客户端、压测脚本与文档）；因项目尚未上线，已按决策移除历史数据库迁移逻辑（`migrateLegacySectIds`），保持零历史包袱。
- **保留细节**：`Lv.60` 追星楼武器名称「翠竹神机弓」按设计保留原名未误改。

### 2. 披风视觉体系升级（`57003e1` / `4475640`）
- 披风模型由原 3 档素雪基底正式升级为 **`5 转 × 青云/赤霄双盟 = 10 件`**（`cloak_t{1..5}_{righteous,evil}`）。
- [`packages/shared/src/constants/assets.ts`](packages/shared/src/constants/assets.ts)：`CloakVisualTier` 升级为 `1 | 2 | 3 | 4 | 5`，`resolveCloakVisual(cloakId, faction, manifestOverride?)` 已同步接入 [`CharacterPreviewHost.ts`](apps/client/src/game/CharacterPreviewHost.ts)、[`EntityVisualAdapter.ts`](apps/client/src/game/EntityVisualAdapter.ts) 及 [`packages/shared/src/assets.test.ts`](packages/shared/src/assets.test.ts)。

### 3. 青墨镇地形地貌与城镇建筑设计（本次提交）
- **[`docs/starter-village-level-design.md`](docs/starter-village-level-design.md)**：完成 `01 青墨镇 · 映雪原`（`640×640m`，安全区半径 `110m`）施工级总规：
  - 城内六大功能街区精确坐标对齐 8 位 NPC 站位；
  - 城外六大差异化微地貌严格贴合 14 大刷怪片区（159 只被动怪）；
  - 列出 [`apps/client/src/game/ZoneSceneBuilder.ts`](apps/client/src/game/ZoneSceneBuilder.ts) 待修复的 **3 处现存白盒错位**（春风楼/霓裳染坊位置互换、东北角缺江湖驿站传送殿、东清溪 `x=140` 笔直水条偏离文档 `x∈[122,134]`）；
  - 拆解青墨镇 `21` 项 3D 场景资产清单（`6` 栋主建筑 + `6` 类基础设施地标 + `9` 类 `ThinInstance` 高频植被/Props）。
- **视觉定调图**：
  - [`assets/scenes/starter_village/starter_village_overview_concept.jpg`](assets/scenes/starter_village/starter_village_overview_concept.jpg)（16:9 青墨镇全景鸟瞰概念图）
  - [`assets/scenes/starter_village/starter_village_plaza_mood_concept.jpg`](assets/scenes/starter_village/starter_village_plaza_mood_concept.jpg)（16:9 墨雪广场街景氛围图）

### 4. 全仓库 2D 设定图 & 3D 资产实时总账

| 类别 / 门派 | 2D 概念设定图（`assets/`） | 运行时 3D GLB（`apps/client/public/assets/`） | 专属动作 JSON | 当前状态说明 |
| :--- | :--- | :---: | :---: | :--- |
| **断雪门 `blade` 角色** | **`22 / 22` Low-Poly ✅**（含 `22` 张展示图） | `22 / 22`（旧版手绘风，待按 Low-Poly 重铸） | **`3 / 3`** ✅ | `12-16` 已全套刷新为 Low-Poly 握拳设定图与展示图 |
| **断雪门 `blade` 兵器** | 旧版 `5 / 5`（**新版 `11` 把 Low-Poly 提示词已定稿**） | 旧版 `5 / 5`（待按 `t0`+正邪`t1–t5` 重绘重铸） | — | 已拆分为 `blade_wp_t0` + `t1..5_{righteous,evil}` 独立名号 |
| **流云阁 `sword`** | 角色 `22 / 22`（其中 **`0转 2/2` Low-Poly ✅**）· 兵器 `5/5`（旧） | 角色 `0 / 22` · 兵器 `0 / 5` | `0 / 3` | `0转` 男女已升级 Low-Poly + 展示图，`1–5转` 待翻新 |
| **破阵营 `spear`** | 角色 `22 / 22`（其中 **`0转 2/2` Low-Poly ✅**）· 兵器 `5/5`（旧） | 角色 `0 / 22` · 兵器 `0 / 5` | `0 / 3` | `0转` 男女已升级 Low-Poly + 展示图，`1–5转` 待翻新 |
| **杏林谷 `medic`** | 角色 `22 / 22`（其中 **`0转 2/2` Low-Poly ✅**）· 兵器 `5/5`（旧） | 角色 `0 / 22` · 兵器 `0 / 5` | `0 / 3` | `0转` 男女已升级 Low-Poly + 展示图，`1–5转` 待翻新 |
| **追星楼 `bow`** | 角色 `22 / 22`（其中 **`0转 2/2` Low-Poly ✅**）· 兵器 `5/5`（旧） | 角色 `0 / 22` · 兵器 `0 / 5` | `0 / 3` | `0转` 男女已升级 Low-Poly + 展示图，`1–5转` 待翻新 |
| **听风堂 `twinblade`** | 角色 `22 / 22`（其中 **`0转 2/2` Low-Poly ✅**）· 兵器 `5/5`（旧） | 角色 `0 / 22` · 兵器 `0 / 5` | `0 / 3` | `0转` 男女已升级 Low-Poly + 展示图，`1–5转` 待翻新 |
| **双盟披风 `cloaks`** | `10 / 10`（旧版手绘风，Low-Poly 提示词已更新） | `0 / 10` | — | 待按新版 Low-Poly 提示词重绘并入炉 Tripo |
| **MVP NPC（方案 A）** | `13 / 13`（旧版五指微张，Low-Poly 握拳提示词已更新） | `0 / 13` | 共享 7 基础动作 | 待按 Low-Poly 握拳版刷新后入炉 Tripo |
| **MVP 怪物（方案 A）** | `10 / 10`（旧版，Low-Poly 提示词已更新） | `0 / 10` | 待定 | 按 `mapId` 分目录存放于 `assets/monsters/<mapId>/` |
| **青墨镇场景 & 建筑** | 定调 `2/2` + V2 单体 `21/21`（已补充 Low-Poly 提示词） | `starter_village` A1 白盒纠偏已落地 | — | 总规在 `docs/starter-village-level-design.md` |
| **全门派共享动作库** | — | — | **`7 / 7`** ✅ | `idle/walk/run/sit/fall/dance_male/dance_female.json` 全门派直接复用 |

> **当前重点推进项**：文档侧已全仓完成 **Low-Poly Flat Shading + 双手自然握拳** 口径统一；接下来优先按新版提示词生成 **断雪门 `11` 把 Low-Poly 正邪重刀** 概念图、扩展 [packages/shared/src/constants/assets.ts](packages/shared/src/constants/assets.ts) `resolveWeaponVisual` 的 `t0 + faction` 解析，并推进已出图 `32` 套 Low-Poly 角色的 Tripo 3D 换装入库。

### 5. 最近通过的自动化校验基线
- 代码最后一次改动（`57003e1`）已全绿通过：`pnpm build:shared && pnpm typecheck && pnpm test && pnpm build`（`@inksnow/shared` `5` 文件 `23` 项测试全绿、`@inksnow/server` `11` 文件 `29` 项测试全绿，三包生产构建零错误）。
- 后续提交（`4475640`、`41c31d5`、`2bdb525` 及本次提交）均为纯 2D 资产与文档更新，未改动业务代码。

---

## 二、换电脑后下一步推荐路线

新电脑 `git pull origin main` 后，可按优先级自由选择切入点：

### 路线 A：青墨镇城镇与地貌落地（紧接当前设计节奏）
1. **修正白盒错位与升级地貌**：按 [`docs/starter-village-level-design.md`](docs/starter-village-level-design.md) 第 2.1 / 3 节，修正 [`apps/client/src/game/ZoneSceneBuilder.ts`](apps/client/src/game/ZoneSceneBuilder.ts) 中的春风楼/染坊位置、补建东北角江湖驿站传送殿、将东溪移回 `x ∈ [122, 134]` 并柔化河道，补充 6 大微地貌生态层次。
2. **生成青墨镇建筑/地标单体 2D 设定稿**：按总规第四节 B/C 清单，为 `6` 栋主建筑（`sv_moxue_hall` / `sv_bailian_forge` / `sv_jubao_shop` / `sv_chunfeng_inn` / `sv_jinxiu_dye` / `sv_yizhan_pavilion`）与 `6` 类地标（牌坊城门、木拱桥、锻造炉、摆摊木亭、晾布架、赏花凉亭）生成纯白底 3/4 视角单体设定稿，再送入 Tripo 3D 替换白盒。

### 路线 B：批量 Tripo HD `v3.5` 3D 建模与入库（已有 `194` 张可直接进炉）
1. **优先闭环 MVP**：
   - 先把 **10 件双盟披风**、`13` 位 MVP NPC、`10` 种 MVP 怪物、`25` 把其余门派兵器与青墨镇主建筑送进 Tripo 生成 3D GLB 并登记到 [`packages/shared/src/constants/assets.ts`](packages/shared/src/constants/assets.ts)；
   - 再分门派推进其余 `5` 个门派 `110` 套主角 3D 建模（`stream` 优先可先做各门派 `t0` + `t1/t4` 代表档，再补齐其余转职）。
2. **15 段门派专属招式 JSON**：
   - 7 段共享基础动作零重导直接复用；仅从 Mixamo 下载 `Without Skin · 30 FPS` 招式 `.fbx`，用通用 `assets/animations/mixamo/mixamo_ref_tpose.fbx` 作为 `--ref`、运行 [`scripts/import-mixamo-anim.mjs`](scripts/import-mixamo-anim.mjs) 输出 `anims/humanoid/<sect>/slash_01..03.json` 并登记 `SECT_SLASH_ANIM_MANIFEST`。

### 路线 C：继续补齐 `03–11` 扩展大域设定图 & P3 江湖衣橱
- 扩展大域尚有 `43` 位 NPC（可考虑野外 5 职能模板复用以省预算）与 `35` 种怪物（`03 翠松林海` 至 `∞ 无极雪境`）；
- 基于已预留的 `cosmeticOverrides` 推进 P3 江湖衣橱外观幻化界面。

---

## 三、关键文件导航与不可违背红线

| 用途 | 路径 |
| :--- | :--- |
| 最高工程协作规范（每次对话自动注入） | [`AGENTS.md`](AGENTS.md) |
| 青墨镇地形地貌与城镇建筑总规 | [`docs/starter-village-level-design.md`](docs/starter-village-level-design.md) |
| Tripo HD v3.5 全清单提示词（主角/兵器/披风/MVP NPC&怪） | [`docs/tripo-model-prompts-and-pipeline.md`](docs/tripo-model-prompts-and-pipeline.md) |
| 全 11 域 NPC 名录与刷怪片区真值 | [`docs/world-roster-and-spawns.md`](docs/world-roster-and-spawns.md) |
| 外观全栈架构真值 | [`docs/character-and-equipment-visuals.md`](docs/character-and-equipment-visuals.md) |
| 实战 10 大踩坑与根因手册 | [`docs/pitfalls-and-fixes.md`](docs/pitfalls-and-fixes.md) |
| 资产清单、降级解析与挂点校准 | [`packages/shared/src/constants/assets.ts`](packages/shared/src/constants/assets.ts) |
| 场景程序化构建（青墨镇/野外大域） | [`apps/client/src/game/ZoneSceneBuilder.ts`](apps/client/src/game/ZoneSceneBuilder.ts) |
| Mixamo 动作离线重定向脚本 | [`scripts/import-mixamo-anim.mjs`](scripts/import-mixamo-anim.mjs) |
| 美术资产命名/体积/骨骼自动质检 | [`scripts/check-assets.mjs`](scripts/check-assets.mjs) |

**不可违背的工程与美术红线（摘自 [`AGENTS.md`](AGENTS.md)）**：
1. 严禁使用暗黑、血腥、废土或修真术语；保持阳光明快 Q 版武侠风格。
2. 统一 **Low-Poly 平直着色（Flat Shading）+ 全人形双手自然握拳 T-Pose**；严禁脱离双垫图标尺裸跑文生 3D 生成主角；所有角色压包必须带 `--prune false` 且**严禁内嵌动画进 `.glb`**。
3. 严禁按文件名硬编码模型朝向，统一由 `resolveHumanoidFacingYaw` / `detectWrapperYawToPlusZ` 自动对齐 `+Z` 并忽略 `mixamorig:` 冒号。
4. 向 Tripo S3 预签名 URL 上传图片必须用 Node `fetch` `PUT`（Windows `curl.exe --upload-file` 会 403），下载禁 `--http2`，严禁打印带签名 URL。
5. 严禁向 Babylon `new Texture()` 传入 `data:image/svg+xml`，必须使用同步 `DynamicTexture`；销毁实例化角色节点一律使用 `dispose(false, false)`。
6. 每次代码/资产改动提交前必须跑通：`pnpm check:assets` + `pnpm build:shared` + `pnpm typecheck` + `pnpm test` + `pnpm build`。
