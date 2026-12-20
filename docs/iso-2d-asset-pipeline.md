# 《墨雪江湖（InkSnow）》2D 等距美术资产生产流水线总纲

> **适用范围**：当前 `main` 主线（PixiJS 8 **2.5D 等距客户端** + 统一 Low-Poly Flat-Shading 美术风格）全部美术资产的生成、加工、入库与质检唯一真值文档。  
> **核心原则**：**客户端运行时彻底零 `.glb`**（前端仅加载 `apps/client/public/assets/iso/` 下的 PNG 精灵与 JSON；`pixelArt: true` 资产启用 `scaleMode = 'nearest'`，Low-Poly 高清场景/NPC/怪物/角色按 `pixelArt: false` 平滑渲染）；按资产类型执行**三轨分流**——静物与站桩 NPC 直走纯 2D 管线，动态人形角色仅把 `.glb` 当离线烘焙模具，运行 `pnpm bake:iso`（含 `--split-weapon`）产出身体层 + 深度遮挡武器层拆层图集。  
> **延伸配套文档**：
> - 动态人形角色/兵器/披风完整中文提示词与 Tripo/Mixamo 模具参数 → [tripo-model-prompts-and-pipeline.md](./tripo-model-prompts-and-pipeline.md)
> - 青墨镇 21 项建筑/地标/环境道具提示词 → [starter-village-level-design.md](./starter-village-level-design.md)
> - 2.5D 等距新地图设定图设计规范与 1 图 4 套产出标准 → [iso-map-design-spec.md](./iso-map-design-spec.md)
> - 全仓唯一项目交接文档（架构、键位、风格圣经与下一步待办）→ [HANDOFF.md](./HANDOFF.md)

---

## 一、三轨分流生产流水线（唯一生产标准）

为兼顾**画质细节、8 方向动作一致性与生产效率**，禁止对所有资产一刀切，按以下三条轨道生产：

```text
【轨道一：建筑 / 植被 / 道具 / 站桩 NPC】—— 彻底零 .glb、零 Tripo3D
  AI 生图工具直出 3/4 等距设定图（纯白底）
    ──▶ 抠图去白底 + 裁剪留白 + 按需水平镜像
    ──▶ 输出透明底 PNG + 更新 manifest 锚点 ──▶ 直接入 apps/client/public/assets/iso/

【轨道二：六大门派主角 / 兵器 / 人形 Boss】—— 客户端零 .glb（仅离线作一次性模具）
  AI 生图工具出正面水平 T-Pose 设定图（严格 4.5 头身标尺垫图）
    ──▶ Tripo3D HD v3.5 建模 + Mixamo 53 骨绑定（离线模具 .glb）
    ──▶ 复用共享 Mixamo 动作库（+ 门派专属招式 JSON）
    ──▶ 运行 pnpm bake:iso 拍出 8 方向 × 22 帧精灵表 PNG + JSON ──▶ 仅 PNG/JSON 入运行时包

【轨道三：野兽 / 异形怪物】—— 避开非人形绑骨深坑
  AI 生图工具生成统一风格设定图
    ──▶ 制作 4 方向（仅需「朝左下 + 朝左上」2 个真实朝向，左右镜像复用为 4 方向）帧序列精灵图
    ──▶ 导出 PNG + JSON ──▶ 直接入 apps/client/public/assets/iso/monsters/
```

### 1.1 轨道一细则：建筑、地标、植被与站桩 NPC（纯 2D 直出）
- **适用对象**：各城镇建筑、摊位/凉亭/木桥等地标、树/花/岩/灯笼等场景 Props、无需 8 方向战斗的站桩 NPC。
- **核心优势**：跳过 3D 建模环节，直接保留 2D 原画的圆润光影、暖光灯笼与国风细节，出图速度快一倍且视觉质感远超 Low-Poly 烘焙。
- **加工与接入规范**：
  1. **生图规范**：使用 `3/4` 等距俯视角（接近 2:1 投影）、柔和均匀漫反射光照、纯白 `#FFFFFF` 无缝背景、无地面草皮延伸、门牌匾额留白（游戏内叠加高清中文字）。
  2. **去背与裁剪**：将 `.jpg` 设定图抠图为透明底 `.png`，裁去多余透明边距（保留 `4–8px` 安全边）。
  3. **朝向适配（水平镜像复用）**：
     - 设定图默认大门朝向**屏幕左下方**（适配地图北侧、东侧建筑，如墨雪堂、聚宝斋、江湖驿站）。
     - 地图西侧建筑（如百炼坊、霓裳染坊）直接对透明底 PNG 做**水平镜像翻转**，大门即自然朝向右下方广场。
     - 经典 2D 布局原则：主交互建筑尽量统一朝向左下或右下（面向镜头），避免让玩家面对光秃秃的后墙。
     - **特例（多朝向复用大型建筑，如东西南北 4 朝向城门）**：可继续用既有 `.glb` 经 `pnpm bake:iso` 一次拍出 4 朝向，或制作左下/右下两套图分别镜像。
  4. **锚点校准**：在 `buildings_manifest.json`（或对应物件 manifest）中登记 `width`、`height`、`anchorX`、`anchorY`（对准建筑台基/地基底部中心，保障 Y-Sort 遮挡关系严丝合缝）与 `worldUnitsWidth`（对齐地图碰撞格宽度）。

### 1.2 轨道二细则：六大门派主角、兵器与人形 Boss（离线模具 → 8 方向烘焙）
- **适用对象**：六大门派男女 `t0–t5` 正邪换装（`132` 套）、独立兵器、需要 8 方向多动作的人形 Boss。
- **为何保留 `.glb` 作离线模具**：单套角色需 `8 方向 × 5 状态（站姿 4 帧 / 疾跑 6 帧 / 挥刀 6 帧 / 打坐 2 帧 / 倒地 4 帧）= 176 帧`。用 Tripo3D 绑骨 `.glb` + 全门派共享 Mixamo 动作库离线烘焙，可确保 176 帧的透视、脚底锚点与挥刀轨迹 100% 精准不抽搐，且未来调整分辨率（如 `128px → 192px`）或光照参数可一键重烘全员升级。
- **核心步骤**（详细提示词与参数见 [tripo-model-prompts-and-pipeline.md](./tripo-model-prompts-and-pipeline.md)）：
  1. **垫图出 2D T-Pose**：严禁脱离标尺裸跑文生 3D；必须参照 `4.5` 头身比例标尺（`hipsY ≈ 0.385–0.412`、`neckY ≈ 0.600–0.604`、`headTopY ≈ 0.732–0.736`），生成纯白底、Low-Poly 风格、双手自然握拳的正面水平 T-Pose 设定图。
  2. **Tripo3D 模具与绑骨**：HD `v3.5`（`face_limit: 14000` 角色 / `2500` 兵器）+ `tripo_rig_model(topology: "biped", spec: "mixamo")` 产出 53 骨静态模具 `.glb`（严禁内嵌动画）；独立兵器原点放握柄中心、刃尖朝 `+Y`。
  3. **动作库复用**：全门派共用 `assets/processed/animations/humanoid/shared/` 的 7 段基础动作（`idle/walk/run/sit/fall/dance_male/dance_female`）；新门派只需以 `assets/raw/animations/mixamo/mixamo_ref_tpose.fbx` 为 `--ref` 导出 3 段专属招式 `slash_01..03.json`。
  4. **一键烘焙 2D 精灵表**：在 [scripts/iso-baker.html](../scripts/iso-baker.html) 的 `charSpecs` 中登记角色与对应兵器，运行 `pnpm bake:iso` 生成 `22×8` 帧 PNG + `.json` 元数据并写入 `characters_manifest.json`。
  5. **发布包零 `.glb` 规范（已落地）**：客户端运行时彻底零 `.glb`；所有离线烘焙模具与共享动作 JSON 已统一置于 [assets/processed/](../assets/processed/)（`characters/`、`weapons/`、`animations/`），由 [scripts/bake-iso-sprites.mjs](../scripts/bake-iso-sprites.mjs) 在本地烘焙服务中映射加载，且 [scripts/check-assets.mjs](../scripts/check-assets.mjs) 会强制校验 `apps/client/public/assets/` 与构建产物 `dist/` 不含任何 `.glb` 与离线动作文件。

### 1.3 轨道三细则：野兽与异形怪物（纯 2D 4 方向镜像）
- **适用对象**：四足野兽（如野猪、疯牛、山狼）与非人形精怪，避开非人形 3D 绑骨与动作重定向的高成本。
- **推荐规格**：仅制作 **2 个真实斜侧朝向**（面向左下 + 面向左上），运行时按水平翻转镜像复用到全部 **4 方向**；单状态 `4–6` 帧（待机/移动/攻击/倒地），脚底锚点统一对齐碰撞圆心。

---

## 二、目录结构与命名铁律

### 2.1 源/产彻底隔离

```text
InkSnow/
├── assets/                                  # 【离线资产库：绝不进前端构建包】
│   ├── raw/                                 # 【上游原始素材】2D 概念图、Tripo *_raw.glb、Mixamo .fbx
│   │   ├── animations/mixamo/               # 通用参考骨架 mixamo_ref_tpose.fbx 与原始动作 FBX
│   │   ├── audio/                           # CC0 音效版权说明
│   │   ├── characters/<sect>/               # 2D 设定图、展示图、Tripo 原始绑骨模具 (*_rigged.glb)
│   │   ├── cloaks/                          # 12 件双盟披风设定图与原始模具 (*_raw.glb)
│   │   ├── icons/skills/                    # 技能图标概念图
│   │   ├── monsters/<mapId>/                # 各大域怪物设定图与带动画原始 .glb
│   │   ├── npcs/<mapId>/                    # 各大域 NPC 设定图
│   │   ├── scenes/<mapId>/                  # 场景定调图、buildings/、landmarks/、props/、tiles/ 2D 设定图
│   │   ├── ui/                              # UI 概念图与背景源图
│   │   └── weapons/<sect>/                  # 兵器 2D 设定图与原始模具 (*_raw.glb)
│   └── processed/                           # 【已标准化离线烘焙模具】同名对称结构，直供烘焙脚本
│       ├── animations/                      # 10 个重定向后的 53 骨共享动作 JSON
│       ├── characters/                      # 132 个对齐身高并注入手部挂点的角色 .glb
│       └── weapons/<sect>/                  # 76 个校准握柄朝向并压缩的兵器 .glb
│
└── apps/client/public/assets/               # 【下游运行时目录：随 Vite 构建发布，严格零 .glb】
    ├── iso/                                 # 【2D 等距客户端唯一图形运行时目录】
    │   ├── buildings/                       # 透明底等距建筑 PNG + buildings_manifest.json
    │   ├── characters/                      # 8 方向 22×8 帧精灵表 PNG + .json + characters_manifest.json
    │   ├── cloaks/                          # 12 件双盟披风 8 方向 22×8 帧精灵表 + cloaks_manifest.json
    │   ├── effects/                         # 战斗刀光与阵纹特效
    │   ├── icons/                           # 武器/披风/技能图标
    │   ├── landmarks/                       # 地标精灵
    │   ├── maps/                            # 静态等距地图 JSON (starter_village.json, taoxi_road.json ...)
    │   ├── monsters/                        # 2D 怪物 8 方向动态精灵表
    │   ├── npcs/                            # 2D NPC 精灵
    │   ├── props/                           # 植被/装饰小物件 PNG
    │   ├── terrain/                         # 分块纯地表手绘底图 (<map_id>/chunk_<r>_<c>.webp + terrain_manifest.json)
    │   ├── tiles/                           # 无缝等距地砖（存量地图过渡复用）
    │   ├── ui/                              # UI 宣纸背景与各域 2:1 设定母图/舆图 (<map_id>_map.webp)
    │   └── weapons/                         # 76 把独立拆层兵器精灵表
    └── audio/                               # BGM 与音效
```

### 2.2 命名与质检铁律
1. **严格文件名正则**：`apps/client/public/assets/` 下所有目录与文件名必须符合 `/^[a-z0-9_]+(\.[a-z0-9]+)?$/`（全小写 `snake_case`，**严禁连字符 `-`、空格、中文或多余 `.`**）。
2. **1:1 业务 ID 对齐**：所有资产文件键必须与 `@inksnow/shared` 中的业务 ID 精确对应（如 `blade_male_t1_righteous`、`sv_moxue_hall`、`taoxi_chieftain`）。
3. **风格红线**：全项目统一阳光明快 Q 版武侠风格，严禁暗黑血腥、末世废土或修真术语。
4. **入库必过质检**：每次新增或替换资产后，必须执行 `pnpm check:assets` 并保持 `0` 错误、`0` 警告。

---

## 三、全仓库资产实时总账与优先推进项

| 类别 / 门派 | 上游 2D 设定图（`assets/`） | 离线 3D 模具（`glb`） | 2.5D 像素运行时精灵（`public/assets/iso/`） | 状态与下一步 |
| :--- | :--- | :--- | :--- | :--- |
| **断雪门 `blade` 角色** | `22 / 22` Low-Poly ✅ | `22 / 22` ✅ | **`22 / 22` (`256×256` 平滑 `splitWeapon`) ✅** | 男女 `0–5` 转正邪身体层已全量 Low-Poly 烘焙，发版前将 `.glb` 迁出 `public/` |
| **断雪门 `blade` 兵器** | `21 / 21` Low-Poly ✅ | `21 / 21` ✅ | **`21 / 21` 独立拆层图集 + `21 / 21` `128×128` Low-Poly 图标 ✅** | `wood_blade` (`lv1`) 通用 + `Lv.10–100` 每 10 级 10 阶 × 正邪双外观（`21` 套），支持三端正邪联动与 `colorWrite: false` 背面遮挡 |
| **流云阁 `sword` 角色** | **`22 / 22` Low-Poly ✅** | **`22 / 22` ✅** | **`22 / 22` (`256×256` 平滑 `splitWeapon`) ✅** | 男女 `0–5` 转正邪身体层已全量 Tripo 绑骨 + 烘焙入库 |
| **流云阁 `sword` 兵器** | **`11 / 11` Low-Poly ✅** | **`11 / 11` ✅** | **`11 / 11` 独立拆层图集 + `11 / 11` `128×128` Low-Poly 图标 ✅** | 全阶正邪长剑/重剑已接入三端联动与 `colorWrite: false` 深度遮挡 |
| **破阵营 `spear` 角色** | **`22 / 22` Low-Poly ✅** | **`22 / 22` ✅** | **`22 / 22` (`256×256` 平滑 `splitWeapon`) ✅** | 男女 `0–5` 转正邪身体层已全量 Tripo 绑骨 + 烘焙入库 |
| **破阵营 `spear` 兵器** | **`11 / 11` Low-Poly ✅** | **`11 / 11` ✅** | **`11 / 11` 独立拆层图集 + `11 / 11` `128×128` Low-Poly 图标 ✅** | 全阶正邪长枪已接入三端联动与 `colorWrite: false` 深度遮挡 |
| **杏林谷 `medic` 角色** | **`22 / 22` Low-Poly ✅** | **`22 / 22` ✅** | **`22 / 22` (`256×256` 平滑 `splitWeapon`) ✅** | 男女 `0–5` 转正邪身体层已全量 Tripo 绑骨 + 烘焙入库 |
| **杏林谷 `medic` 兵器** | **`11 / 11` Low-Poly ✅** | **`11 / 11` ✅** | **`11 / 11` 独立拆层图集 + `11 / 11` `128×128` Low-Poly 图标 ✅** | 全阶正邪医杖已接入三端联动与 `colorWrite: false` 深度遮挡 |
| **追星楼 `bow` 角色** | **`22 / 22` Low-Poly ✅** | **`22 / 22` ✅** | **`22 / 22` (`256×256` 平滑 `splitWeapon`) ✅** | 男女 `0–5` 转正邪身体层已全量 Tripo 绑骨 + 烘焙入库 |
| **追星楼 `bow` 兵器** | **`11 / 11` Low-Poly ✅** | **`11 / 11` ✅** | **`11 / 11` 独立拆层图集 + `11 / 11` `128×128` Low-Poly 图标 ✅** | 全阶正邪长弓已接入居中握点 (`gripFrac=0.50`) 与 `colorWrite: false` 深度遮挡 |
| **听风堂 `twinblade` 角色** | **`22 / 22` Low-Poly ✅** | **`22 / 22` ✅** | **`22 / 22` (`256×256` 平滑 `splitWeapon`) ✅** | 男女 `0–5` 转正邪身体层已全量 Tripo 绑骨 + 烘焙入库 |
| **听风堂 `twinblade` 兵器** | **`11 / 11` Low-Poly ✅** | **`11 / 11` ✅** | **`11 / 11` 双持拆层图集 + `11 / 11` `128×128` Low-Poly 图标 ✅** | 全阶正邪双刀已接入双手对称持握 (`weaponHand='dual'`) 与 `colorWrite: false` 深度遮挡 |
| **双盟披风 `cloak_lv10..100` (`12`)** | `12 / 12` `cloak_t1–t6` 正邪概念图 ✅ | **`12 / 12` `assets/cloaks/*_raw.glb` ✅** | **`12 / 12` `128×128` 图标 + 真 `256×256`、`22×8` 8 方向深度遮挡拆层披风精灵表 ✅** | 全 6 档披风 `Lv.10/20/40/60/80/100` 1:1 对应独立 `t1–t6` 外观（新增 `t6` 绝世圣披正邪双模），已挂载 `mixamorigSpine2` 烘焙并接入 `IsoSpriteRegistry` / `IsoEntityLayer` / `characterSheetLoader`，保留 11 色染料与 `cloak_lv100` 星芒光效 |
| **青墨镇 & 桃溪建筑 / 城门 / 地标** | 青墨镇 `8+8` + 桃溪 `3` 建筑 + `1` 战旗（Low-Poly 定稿） ✅ | 零 `.glb` ✅ | **`14` 栋 Low-Poly 建筑城门 + `11` 项 Low-Poly 地标 ✅** | 青墨镇及桃溪古道营帐/山寨门/哨塔/战旗已全部统一 Low-Poly 2.5D |
| **青墨镇地砖与植被 Props** | `3` 无缝地砖 + `22` Props 源图（Low-Poly 定稿） ✅ | 无需 `.glb` | **`3` 种 `256×256` Low-Poly 地砖 + `25` 类 Low-Poly Props ✅** | 青墨镇地面纹理与植被/装饰 Props 已全部统一为 Low-Poly 2.5D 风格 |
| **青墨镇 & 桃溪 NPC (`13`) & 怪物 (`10`)** | `13` NPC（全自然站姿 Low-Poly）+ `10` 怪设定图 ✅ | 青墨镇 `6` 怪 `.glb` ✅；桃溪 `4` 怪 `.glb` ✅ | **`13 / 13` Low-Poly NPC + `10 / 10` 全图怪物 `192×192` `20×8` 8 方向四态动态精灵表 ✅** | 青墨镇 `6` 怪与桃溪古道 `4` 怪（山贼/巡哨/寨主/云豹）已全部完成 Tripo 3D 动作烘焙 |
| **战斗刀光、传送阵、任务标 & 技能图标** | `9 / 9` 张 Low-Poly 重刀技能概念图 (`assets/icons/skills/`) ✅ | — | **`6` 套 Low-Poly 切面刀光 (`160×128`, `pixelArt: false`) + `gowaypoint` 星阵 (`256×130`) + `3` 组 3D 切面任务标 + `9 / 9` `128×128` Low-Poly 重刀技能图标 ✅** | 已接入 `IsoVfxLayer` / `IsoEntityLayer` 与技能栏，并移除旧版 `return_obelisk` |
| **登录与选角 UI 场景 (`2` 幅)** | `2 / 2` 纯 3D Low-Poly `assets/ui/{login_bg,character_bg}.png` ✅ | 无需 `.glb` | **`2 / 2` `1920×1080` Low-Poly `.webp`（`public/assets/ui/`）✅** | 青墨山谷登录页与演武石台选角底图已全部统一 Low-Poly 风格（全六大门派 `132` 角色 + `76` 兵器 3D 模具与 8 向拆层精灵表全部完工） |
| **全门派共享动作库** | — | — | `7 / 7` 共享动作 + `3 / 3` 重刀招式 JSON ✅ | 直接供 `pnpm bake:iso` 复用，无需重导 |

> **跨平台后处理与增量烘焙提示**：本地导出 Tripo `_rigged.glb` / `_raw.glb` 后可直接运行 `pnpm process:tripo sync-all --sect <sect>` 一键完成骨架标尺校验、手部挂点注入、兵器原点校准与 WebP+Meshopt 压包；随后运行 `pnpm bake:iso -- --filter <sect>_`（脚本已内置 macOS / Windows / Linux Chrome/Edge 自动探路及 `CHROME_PATH` 覆盖，并自动增量合并 `characters_manifest.json`）。
