# 《墨雪江湖（InkSnow）》2D 等距美术资产生产流水线总纲

> **适用范围**：当前主线（`feat/iso-2d-demo` PixiJS 8 纯 2D 等距客户端）全部后续美术资产的生成、加工、入库与质检唯一真值文档。  
> **核心原则**：**客户端运行时彻底零 `.glb`**（前端仅加载 `apps/client/public/assets/iso/` 下的 PNG 精灵与 JSON）；按资产类型执行**三轨分流**——静物彻底告别 Tripo3D，动态人形角色仅把 `.glb` 当离线烘焙模具。  
> **延伸配套文档**：
> - 动态人形角色/兵器/披风完整中文提示词与 Tripo/Mixamo 模具参数 → [tripo-model-prompts-and-pipeline.md](./tripo-model-prompts-and-pipeline.md)
> - 青墨镇 21 项建筑/地标/环境道具提示词 → [starter-village-level-design.md](./starter-village-level-design.md)
> - 2D 等距客户端架构、操作键位与当前分支交接 → [iso-2d-demo-handoff.md](./iso-2d-demo-handoff.md)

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
  3. **动作库复用**：全门派共用 `anims/humanoid/shared/` 的 7 段基础动作（`idle/walk/run/sit/fall/dance_male/dance_female`）；新门派只需以 `assets/animations/mixamo/mixamo_ref_tpose.fbx` 为 `--ref` 导出 3 段专属招式 `slash_01..03.json`。
  4. **一键烘焙 2D 精灵表**：在 [scripts/iso-baker.html](../scripts/iso-baker.html) 的 `charSpecs` 中登记角色与对应兵器，运行 `pnpm bake:iso` 生成 `22×8` 帧 PNG + `.json` 元数据并写入 `characters_manifest.json`。
  5. **发布包瘦身红线**：客户端运行时不加载 `.glb`；当前分支因烘焙脚本暂从 `apps/client/public/assets/models/` 读取模具而保留该目录，**正式发版打包前须将 `.glb` 模具统一迁出 `public/` 至仓库根 `assets/`**（同步调整 `scripts/bake-iso-sprites.mjs` 读取路径），确保构建产物 `dist/` 零 `.glb` 冗余。

### 1.3 轨道三细则：野兽与异形怪物（纯 2D 4 方向镜像）
- **适用对象**：四足野兽（如野猪、疯牛、山狼）与非人形精怪，避开非人形 3D 绑骨与动作重定向的高成本。
- **推荐规格**：仅制作 **2 个真实斜侧朝向**（面向左下 + 面向左上），运行时按水平翻转镜像复用到全部 **4 方向**；单状态 `4–6` 帧（待机/移动/攻击/倒地），脚底锚点统一对齐碰撞圆心。

---

## 二、目录结构与命名铁律

### 2.1 源/产彻底隔离

```text
InkSnow/
├── assets/                                  # 【上游源文件库：绝不进前端构建包】
│   ├── characters/<sect>/                   # 2D 设定图、展示图、Tripo 原始绑骨模具 (*_rigged.glb)
│   ├── weapons/<sect>/                      # 兵器 2D 设定图与原始模具 (*_raw.glb)
│   ├── cloaks/                              # 双盟披风设定图
│   ├── npcs/<mapId>/                        # 各大域 NPC 设定图
│   ├── monsters/<mapId>/                    # 各大域怪物设定图
│   ├── scenes/<mapId>/                      # 场景定调图、buildings/、landmarks/、props/ 2D 设定图
│   └── animations/mixamo/                   # 通用参考骨架 mixamo_ref_tpose.fbx 与原始动作 FBX
│
└── apps/client/public/assets/               # 【下游运行时目录：随 Vite 构建发布】
    ├── iso/                                 # 【2D 等距客户端唯一图形运行时目录】
    │   ├── buildings/                       # 透明底等距建筑 PNG + buildings_manifest.json
    │   ├── characters/                      # 8 方向 22×8 帧精灵表 PNG + .json + characters_manifest.json
    │   ├── props/                           # 抠图后的地标/植被/小物件 PNG（按需扩展）
    │   ├── npcs/                            # 2D NPC 精灵（按需扩展）
    │   ├── monsters/                        # 2D 怪物 4/8 方向精灵（按需扩展）
    │   └── maps/                            # 静态等距地图 JSON (starter_village.json, taoxi_road.json ...)
    ├── audio/                               # BGM 与音效
    ├── anims/                               # 离线烘焙依赖的 Mixamo 轻量动作 JSON（发版前可迁出 public/）
    └── models/                              # 离线烘焙临时读取的 .glb 模具（发版前须迁出 public/）
```

### 2.2 命名与质检铁律
1. **严格文件名正则**：`apps/client/public/assets/` 下所有目录与文件名必须符合 `/^[a-z0-9_]+(\.[a-z0-9]+)?$/`（全小写 `snake_case`，**严禁连字符 `-`、空格、中文或多余 `.`**）。
2. **1:1 业务 ID 对齐**：所有资产文件键必须与 `@inksnow/shared` 中的业务 ID 精确对应（如 `blade_male_t1_righteous`、`sv_moxue_hall`、`taoxi_chieftain`）。
3. **风格红线**：全项目统一阳光明快 Q 版武侠风格，严禁暗黑血腥、末世废土或修真术语。
4. **入库必过质检**：每次新增或替换资产后，必须执行 `pnpm check:assets` 并保持 `0` 错误、`0` 警告。

---

## 三、全仓库资产实时总账与优先推进项

| 类别 / 门派 | 上游 2D 设定图（`assets/`） | 离线 3D 模具（`glb`） | 2D 运行时精灵（`public/assets/iso/`） | 下一步操作 |
| :--- | :--- | :--- | :--- | :--- |
| **断雪门 `blade` 角色** | `22 / 22` Low-Poly ✅ | `22 / 22` ✅ | **`8 / 22`** ✅（`t0` 男女、`t1` 男女正邪、`t4` 男正邪） | 将剩余 `t2/t3/t5` 及 `t4` 女加入 `charSpecs` 运行 `pnpm bake:iso` |
| **断雪门 `blade` 兵器** | `11 / 11` Low-Poly ✅ | `11 / 11` ✅ | 随角色挂刀一体烘焙 ✅ | 随剩余角色一并烘焙 |
| **其余五大门派** (`sword`/`spear`/`medic`/`bow`/`twinblade`) | 各门派 `0转 2/2` Low-Poly ✅，`1–5转` 待翻新 | `0 / 110` | 降级复用断雪门精灵（零 404） | 优先为各门派 `t0` + `t1/t4` 走轨道二出图并导各自 3 段专属招式 |
| **青墨镇主建筑 & 地标** | `6` 主建筑 + `6` 地标 ✅ | `8` 个历史 `.glb` | `11` 张烘焙 PNG ✅ | 可直接用 `assets/scenes/starter_village/buildings/*.jpg` 抠图替换升级 2D 手绘质感 |
| **青墨镇植被与小物件** | `9` 类 Props 提示词已定稿 | 无需 `.glb` | 当前为程序化矢量绘制 | 走轨道一直接 2D 出图去背替换 |
| **MVP NPC (`13` 位) & 怪物 (`10` 种)** | 已有初版设定图 | 无需全量 `.glb` | 当前为程序化矢量绘制 | NPC 走轨道一（2D 直出）；野兽怪走轨道三（4 方向镜像）；人形 Boss 可走轨道二 |
| **全门派共享动作库** | — | — | `7 / 7` 共享动作 + `3 / 3` 重刀招式 JSON ✅ | 直接供 `pnpm bake:iso` 复用，无需重导 |

> **macOS 运行 `pnpm bake:iso` 提示**：`scripts/bake-iso-sprites.mjs` 中 `findBrowserExecutable()` 初始仅配置了 Windows Chrome/Edge 路径；在 macOS 补烘精灵前需补充 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` 候选路径。
