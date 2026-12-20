# 《墨雪江湖（InkSnow）》2.5D 等距地图设定图设计规范与资源产出标准

> **状态**：**已定稿 · 后续新地图与重制地图唯一设计真值**  
> **适用范围**：全部 `11` 张区域地图（`01–10` 线性大域与 `11 无极雪境`）的新建与重制。  
> **核心目标**：实现 **「设定母图 = 大地图 = 小地图 = 游戏实机 1:1 画面」四位一体同源对齐**，从根源上消除透视变形、比例尺断层、平铺地砖硬边与单件拼接错位。  
> **配套文档**：
> - 2D 资产三轨生产总纲与命名质检红线 → [iso-2d-asset-pipeline.md](./iso-2d-asset-pipeline.md)
> - 全疆域 NPC 坐标与刷怪片区明细 → [world-roster-and-spawns.md](./world-roster-and-spawns.md)
> - 江湖十域与无极雪境世界版图 → [geography.md](./geography.md)

---

## 一、单张地图「设定母图」设计规范（7 条硬性标准）

### 1. 画布比例与正交投影（消灭变形的根本）
- **画布尺寸与比例**：统一采用 **`2:1` 横版画布**（源图 **`4096 × 2048 px`** 或 **`2048 × 1024 px`**），与引擎等距投影公式 `ISO_HALF_W : ISO_HALF_H = 28 : 14 (2:1)`（见 `packages/shared/src/isoMap.ts`）**100% 几何同构**，禁止再产出 `1:1` 方形图后再纵向压缩 `50%`。
- **相机视角**：严格的 **45° 正交等距俯视（Orthographic Isometric 3/4 Top-Down View）**——全图远近物体比例恒定，**无近大远小灭点**。
- **严禁天际线**：**禁止出现天空、地平线、夕阳云海或远景天际线**（杜绝此前 `08–10` 类正面海报构图导致无法与正交相机对齐）。

### 2. 独立菱形沙盘边界与 `3%` 安全留白标尺
- **沙盘形态**：地图必须完整收束为一个**独立的 `2:1` 菱形沙盘**，放置在干净的暖宣纸 `#F4EBDC` 或纯白 `#FFFFFF` 底色上，**严禁景物填满矩形画布四个外角**。
- **四顶点像素锚点**：菱形四个地面边界顶点严格对齐画布四边中点并预留 **`3%` 安全边距**：
  - 顶角（西北）：`(50%, 3%)`
  - 右角（东北）：`(97%, 50%)`
  - 底角（东南）：`(50%, 97%)`
  - 左角（西南）：`(3%, 50%)`
- **边界收束**：边缘以矮岩、灌木、竹林、浅坡或薄雾自然收边；顶角山岩向上立面凸出**不得超过画布顶边**，确保大/小地图与世界坐标映射毫米级准确。

### 3. 罗盘方位铁律（与世界坐标 `(X, Z)` 严格锁死）
- **右上斜边 = 正北 (`-Z`)** ｜ **左下斜边 = 正南 (`+Z`)**
- **左上斜边 = 正西 (`-X`)** ｜ **右下斜边 = 正东 (`+X`)**
- **四角对应**：顶角 = 西北 `(-X, -Z)` ｜ 右角 = 东北 `(+X, -Z)` ｜ 底角 = 东南 `(+X, +Z)` ｜ 左角 = 西南 `(-X, +Z)`

**全 `11` 张地图构图朝向对照表**：

| 空间范式 | 适用地图 | 构图朝向铁律 |
| :--- | :--- | :--- |
| **主城枢纽 (`city`)** | `01 starter_village`（青墨镇） | 方形/八角主城居于菱形正中心，十字街通四门，四向微地貌环绕 |
| **中心营地 · 四向环带 (`A`)** | `02 taoxi_road`（桃溪古道）、`03 cuisong_forest`（翠松林）、`06 bamboo_mist`（烟雨竹海）、`07 herb_marsh`（百草泽） | 安全营地居正中，道路与水系向四方辐射，双首领区呈对角或北侧分布 |
| **南麓营地 · 纵深推进 (`B`) / 盘山绝巅 (`C`)** | `04 redmaple_valley`（红枫谷）、`05 waterfall_plank`（飞瀑栈道）、`08 crimson_forge`（赤金锻炉）、`09 snowlisten_pass`（听雪关）、`10 snow_summit`（晴雪绝巅） | 安全营地大门必须位于**左下侧（正南 `+Z`）**，主干道沿**左下 → 右上**斜轴节节推进，双首领高台分列**右上侧（正北偏西/偏东）**；**严禁画成“正下方居中大门、正上方远山”的正面轴对称海报** |
| **公共无限秘境 (`paragon`)** | `11 paragon_realm`（无极雪境） | 圆形/八角中央传送雪台居中，四周开放式演武雪坪环带 |

### 4. 美术风格与全局唯一光源
- **统一画风**：**2D 手绘国风青绿山水武侠**（水彩厚涂 + 暖棕细墨线勾勒，阳光明快、少年豪气）；**严禁**暗黑血腥、末世废土或修真术语。
- **全局唯一光源**：固定 **左上方 45° 柔和暖阳顶侧光**，全图建筑、山崖、树木、岩石的接地投影统一投向**右下方**，保证后续独立立面组件叠回底图时光影 100% 吻合。

### 5. 可玩空间、道路净宽与刷怪区开阔度
- **主干道与桥梁净宽**：主路净宽占菱形总宽的 **`3.5% ~ 5.5%`**，路面平整连续；桥梁两端与道路自然顺接，桥面禁止绘制杂物封路。
- **刷怪区开阔度**：每张地图的 `6~8` 个刷怪片区须预留明显的**平整草坪、林间空地、石滩或演武台**，全图可走平地占比 **`≥ 60%`**；悬崖与密林仅作为分区围合与边界屏障。

### 6. 建筑朝向与内置书法牌匾
- **朝向**：主要交互建筑正门统一朝向**左下方**或**右下方**（面向镜头），避免玩家长期面对光秃后墙。
- **牌匾文字**：带牌匾的功能建筑**直接将清晰端正的书法店名绘于牌匾上**（如「墨雪堂」「聚宝斋」「百炼坊」），并在 manifest 中标记 `hasBakedPlaque: true`，避免运行时额外叠字错位。

### 7. 画面纯净度红线
- 设定母图及地表底图内**严禁**出现任何现代 UI 标注文字、等级数字（如 `Lv.10`）、传送点红点、虚线安全圈或水印。

---

## 二、分层设计原则（「总图定全局、地皮整图切块、立面成组单出」）

判断元素归属底图还是单独出图的唯一标准：**「角色走到它旁边时，它会不会挡住角色的腿或身体？」**

| 层级 | 包含元素 | 出图方式 | 核心作用 |
| :---: | :--- | :--- | :--- |
| **0. 设定母图**<br>（全局蓝图 + UI 舆图） | 山川、河流、道路、建筑、桥梁、林木**全部画全** | **整张一起画**（`2:1` 独立菱形） | 人工验收全局构图；直接用作游戏内大地图与小地图底图；作为垫图编辑器底板 |
| **1. 纯地表无立面底图**<br>（永远在角色脚底） | 草地冷暖色块、梯田草坡起伏、黄土荒坡肌理、蜿蜒土路与车辙、青石广场与裂纹、河床浅滩与岸边碎石泥滩、花田药圃底纹、建筑台基压痕阴影 | **基于母图剥离立面成纯地皮大图，再切块** | 彻底消除平铺地砖重复感与多边形硬切边界，1:1 还原母图道路弯度、河岸过渡与高低光影 |
| **2. 独立立面遮挡组件**<br>（与角色 Y-Sort 穿插） | 功能建筑/院落、城门与连体折角城墙、山寨木栅与哨塔、石拱桥/木桥、高耸山崖岩壁、桃树/松树/枫树/竹丛、巨石、摊位、石碑、水车、传送阵 | **纯白底成组单独出高清透明底 PNG** | 保障近景锐利（牌匾字迹清晰），支持精确 `Y-Sort`、屋檐树冠半透明与摇曳/火光/水车等动态效果 |

### 消除「贴纸感」与「遮挡穿帮」的 3 条工程细则
1. **成组出图，拒绝拆碎**：按设定图将「城门楼 + 左右两翼连接城墙」「石拱桥 + 两端驳岸石阶」「一整簇 6~8 竿翠竹 / 双株桃松」「一整座悬崖高台岩体」作为**完整组合件**单独出高清图，避免零碎小件硬拼产生的浮空和接缝错位。
2. **地皮留影 + 根部带草石接地**：纯地表底图抹除建筑/岩石立面时须保留淡淡的**地面接触暗影（AO）与地基痕迹**；独立立面 PNG 底部保留一圈柔和的青苔、碎石或草叶边缘，摆回对应坑位后自然融合。
3. **通行件二段拆层 + 遮挡半透明**：
   - 玩家会“踩在上面又穿过下方”的大型物件（拱桥、城门洞、传送阵、凉亭），按需拆为 **`*_base.png`（贴地底座/桥面，始终在角色脚下）** 与 **`*_canopy.png`（上盖栏杆/门楼/树冠，参与 `Y-Sort`）**；
   - 当主角进入高大建筑屋檐、城门洞或密林树冠遮挡框时，对应遮挡精灵自动过渡至 **`alpha = 0.45` 半透明**，绝不遮死操作视野。

---

## 三、单张地图标准产出资源包（1 图 4 套交付物）

### 3.1 目录、格式与体积预算

所有下游运行时目录与文件名必须严格满足全小写 `snake_case` 正则 `/^[a-z0-9_]+(\.[a-z0-9]+)?$/`（严禁连字符 `-`、空格、中文与多余 `.`），**客户端运行时严格零 `.glb`**，每次入库后必须跑通 `pnpm check:assets`（`0` 错误 `0` 警告）。

| 序号 | 资源名称 | 设计与内容要求 | 上游源文件路径（`assets/raw/`） | 下游运行时路径（`apps/client/public/assets/iso/`） | 像素尺寸与体积预算 |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | **完整设定母图 & UI 舆图** | 含全部地形、建筑、桥梁、林木的完整 `2:1` 独立菱形总图，直接供大地图/小地图/垫图编辑器使用 | `assets/raw/scenes/<map_id>/handpainted/<map_id>_map.png` | `ui/<map_id>_map.webp`（兼容 `.png`） | 源图 `4096×2048`<br>运行时 `2048×1024`（`≤ 800 KB`） |
| **2** | **纯地表无立面底图 & 切片包**<br>*(+ 可选水域掩码)* | 与母图 **100% 像素同源对齐**，仅保留地皮/道路/广场/河床浅滩/AO 地基印；有水系/熔岩的地图额外产出黑白水域掩码（白=水面/熔岩，黑=陆地）供叠加动态水纹 | `assets/raw/scenes/<map_id>/handpainted/<map_id>_terrain_base.png`<br>`.../<map_id>_water_mask.png` | `terrain/<map_id>/chunk_<r>_<c>.webp`<br>`terrain/<map_id>/terrain_manifest.json` | 拼合源图 `8192×4096`<br>切分为 `1024×512` WebP 有效图块（约 `36~48` 块，整图合计 **`3~5 MB`**） |
| **3** | **独立高清立面遮挡组件**<br>（建筑 / 地貌 / 植被簇） | 纯白底 `#FFFFFF` 成组出图 → 去白底裁边透明 PNG（保留 `4–8px` 安全边），根部带碎石/草边接地：<br>① **核心建筑群** `3~8` 件（含书法牌匾）；<br>② **成组地貌/桥梁** `3~6` 件（拱桥/门墙按需拆 `*_base.png` + `*_canopy.png`）；<br>③ **植被簇与小品** `4~8` 件 | `assets/raw/scenes/<map_id>/handpainted/<prefix>_<asset_name>.png` | 分别归入：<br>`buildings/` + `buildings_manifest.json`<br>`landmarks/` + `landmarks_manifest.json`<br>`props/` + `props_manifest.json` | 建筑/高台：`640~1024 px`（单件 `≤ 450 KB`）<br>植被簇/小品：`256~512 px`（单件 `≤ 180 KB`）<br>`pixelArt: false` |
| **4** | **空间布局与高精度碰撞配置** | 在垫图模式下 1:1 描图导出：菱形四顶点校准值、立面 `props[]`（坐标/缩放/`anchorY`/屋檐半透明框）、`zones[]`、`gameObjects[]` 与 **`1m×1m` 阻挡/水域网格** | —（随代码入 Git 管理） | `maps/<map_id>.json`（并与 `@inksnow/shared` 权威碰撞保持一致） | JSON `≤ 150 KB` |

### 3.2 `terrain_manifest.json` 标准字段

每张使用分块手绘地表的地图须在 `apps/client/public/assets/iso/terrain/<map_id>/terrain_manifest.json` 中提供以下元信息：

```json
{
  "mapId": "starter_village",
  "version": 1,
  "fullWidth": 8192,
  "fullHeight": 4096,
  "chunkWidth": 1024,
  "chunkHeight": 512,
  "cols": 8,
  "rows": 8,
  "format": "webp",
  "diamondVerticesUv": {
    "top": [0.5, 0.03],
    "right": [0.97, 0.5],
    "bottom": [0.5, 0.97],
    "left": [0.03, 0.5]
  },
  "waterMask": "./water_mask.png",
  "chunks": ["chunk_0_3", "chunk_0_4"]
}
```

- `diamondVerticesUv`：标定母图/底图中菱形四个真实边界顶点相对于画布的归一化 `[u, v]` 坐标，大地图/小地图与实机地表共用同一套校准参数；
- `chunks`：仅列出非全空（与菱形相交）的有效图块键名，避免客户端请求空白角落图块。

---

## 四、三步同源生图提示词模板（Prompt 模板）

生成每张地图时严格按以下 **A → B → C** 顺序执行，确保透视、光影与画风 100% 同源一致：

### 步骤 A：生成 `2:1` 完整设定母图（产物 1）
- **画幅比例**：`2:1` 横版（优先 `4096×2048`）
- **基础词模板**：
  > `2D hand-painted Chinese wuxia qinglv shanshui isometric map diorama, strict 2:1 orthographic isometric projection (30-degree game isometric), complete floating diamond-shaped island centered on clean warm cream Xuan paper (#F4EBDC) background, 3% margin around all four diamond vertices, vertices aligned to top/right/bottom/left canvas midpoints, NO sky, NO horizon line, NO perspective vanishing point, NO text labels, NO level numbers, NO UI icons. Watercolor gouache painting with delicate warm brown ink outlines, bright cheerful sunlit atmosphere, single top-left 45-degree warm sunlight casting soft shadows toward bottom-right.` + **【按“右上=正北、左下=正南、左上=正西、右下=正东”补充该地图安全营地、水系桥梁、主干道走势、6~8 处平地刷怪区与地标高台】**

### 步骤 B：垫图剥离立面，产出纯地表底图（产物 2）
- **垫图输入**：步骤 A 产出的 `<map_id>_map.png`
- **基础词模板**：
  > `Keep the exact same 2:1 isometric diamond terrain shape, vertices, riverbeds, dirt roads, stone plazas, terraced grass slopes, and cliff base footprints in the exact same pixel positions. Remove all buildings, walls, gates, bridges, pavilions, and tree canopies, leaving smooth continuous natural ground terrain, subtle ambient-occlusion contact shadows where structures stood, shallow water beds and riverbank pebbles, seamless hand-painted watercolor texture. NO sky, NO horizon, NO text.`

### 步骤 C：参考母图局部，成组出纯白底高清立面组件（产物 3）
- **基础词模板**：
  > `2D hand-painted Chinese wuxia isometric game asset, strict 2:1 orthographic isometric view, front entrance facing bottom-left (or bottom-right), isolated on pure solid white (#FFFFFF) background, watercolor gouache painting with delicate warm brown ink outlines, top-left 45-degree warm sunlight casting subtle shadows bottom-right, minimal stone/grass base grounding, NO extended background lawn, NO sky.` + **【具体描述成组建筑/连体门墙/石拱桥/悬崖高台/成簇林木；带牌匾建筑直接写明牌匾汉字】**

---

## 五、单张新地图入库验收清单

- [ ] **投影与边界**：母图与纯地表底图均为严格 `2:1` 独立菱形，无天空、无地平线、无灭点，四顶点留白 ≈ `3%` 且无顶角溢出画布；
- [ ] **方位一致**：右上 = 正北 (`-Z`)，左下 = 正南 (`+Z`)，南麓推进型地图大门位于左下侧，双首领高台位于右上侧；
- [ ] **风格与光源**：统一水彩厚涂 + 暖棕细墨线，左上 45° 阳光、右下投影，无违禁暗黑/血腥/修真元素；
- [ ] **可玩性**：主路与桥面净宽达标（`3.5%~5.5%`），可走平地占比 `≥ 60%`，牌匾文字清晰且无 UI 数字标注；
- [ ] **资产落地与对齐**：
  - `terrain_manifest.json` 的 `diamondVerticesUv` 与大/小地图坐标映射校准完成；
  - 独立立面均已完成去白底、裁边、锚点 (`anchorX`/`anchorY`) 与 `worldUnitsWidth` 校准；
  - 通行拱桥/城门已完成底座与上盖拆层，高大屋檐/树冠已配置遮挡半透明区域；
  - 体积符合预算，命名全小写 `snake_case`，客户端零 `.glb`；
  - 已通过 `pnpm check:assets`（`0` 错误 `0` 警告）。
