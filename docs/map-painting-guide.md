# 语义草图地图制作指南（`paint-map` + Godot 地图编辑器）

本指南介绍《墨雪江湖》新的地图制作管线：你只需画一张 `320×320` 的**语义草图（`layout.png`）**，其余地表混合、碰撞网格、植被泊松撒点与可达性校验全部由工具自动完成；建筑、地标、桥与排除区则在 Godot 所见即所得编辑器中精修。

---

## 一、坐标与朝向对应关系

- **草图左上角 `(0, 0)` = 游戏画面最上方的菱形顶点**（世界坐标 `(-halfExtent, -halfExtent)`）。
- `+x`（草图向右）对应游戏画面**右下**；
- `+z`（草图向下）对应游戏画面**左下**。
- 每个像素对应 `1` 格碰撞格（默认 `cellSize = 2m`，`320×320` 即 `640m×640m` 世界）。

---

## 二、全局调色板（`assets/maps_src/palette.json`）

在 Krita / Aseprite / Photoshop 中画图时，务必使用**铅笔工具、关闭抗锯齿**：

| ID | 名称 | 色值 | 含义 | 碰撞 flag | 地表混合权重 (R=ground, G=path, B=stone, A=water) | 自动处理 |
|---|---|---|---|---|---|---|
| 0 | `Grass` | `#6abe30` | 草地（默认） | `0x00` 可走 | R=1 | 稀疏撒小花、矮草 |
| 1 | `Dirt` | `#a0522d` | 土路 | `0x00` 可走 | G=1 | 不撒植被，柔和混合边缘 |
| 2 | `Stone` | `#c0c0c0` | 石板/广场/主路 | `0x00` 可走 | B=1 | 不撒植被 |
| 3 | `DeepWater` | `#3c8dd8` | 深水（河/湖/池） | `0x20` 阻挡 | A=1 | 动态水面闪光 + 岸边撒芦苇 |
| 4 | `ShallowWater` | `#7fd0ff` | 浅滩 | `0x40` 可走浅水 | A=0.55, R=0.45 | 半透明浅水 |
| 5 | `DenseForest` | `#1e6b2e` | 密林 | `0x20` 阻挡 | R=1, shade=1.0 | 边缘密植树木 + 林荫着色 |
| 6 | `SparseForest` | `#9bd36a` | 疏林 | `0x00` 可走 | R=1, shade=0.45 | 稀疏撒树与灌木 |
| 7 | `Cliff` | `#303030` | 山崖 | `0x60` 阻挡+挡视线 | B=1, shade=0.3 | 边缘撒巨石，内部摆崖体地标 |
| 8 | `Wall` | `#7b2cbf` | 城墙 | `0x60` 阻挡+挡视线 | B=1 | 阻挡区域（不自动撒点） |
| 9 | `Exit` | `#ff00ff` | 出入口 | `0x00` 可走 | G=1 | 强制可走并纳入可达性校验 |
| 10 | `GrassB` | `#f0dc64` | 草地区域 B | `0x00` 可走 | `groundB`=1 | 撒点用 `grassB`（未配则回退 `grass`） |
| 11 | `GrassC` | `#ffbee6` | 草地区域 C | `0x00` 可走 | `groundC`=1 | 撒点用 `grassC`（未配则回退 `grass`） |
| 12 | `SparseForestB` | `#f08c1e` | 疏林区域 B | `0x00` 可走 | `groundB`=1, shade=0.45 | 撒点用 `sparseForestB`（未配则回退 `sparseForest`） |
| 13 | `SparseForestC` | `#e664a0` | 疏林区域 C | `0x00` 可走 | `groundC`=1, shade=0.45 | 撒点用 `sparseForestC`（未配则回退 `sparseForest`） |
| 14 | `DenseForestB` | `#821414` | 密林区域 B | `0x20` 阻挡 | `groundB`=1, shade=1.0 | 撒点用 `denseForestB`（未配则回退 `denseForest`） |
| 15 | `DenseForestC` | `#5a1e6e` | 密林区域 C | `0x20` 阻挡 | `groundC`=1, shade=1.0 | 撒点用 `denseForestC`（未配则回退 `denseForest`） |

> 透明像素（alpha `< 128`）按草地处理并报警告；接近调色板色值（欧氏距离 `≤ 40`）会就近匹配并报警告；超出容差会直接报错并列出前 10 个坐标。

---

## 三、六步制作流程

### 1. 整理需求清单
对照 `docs/geography.md`、设定图（如有）以及 `data/compiled/maps.json`，确认该图相邻出入口、安全区、NPC 位置、刷怪区与必有地标。

### 2. 画语义草图（`layout.png`）
- 新建 `assets/maps_src/<mapId>/layout.png`（或先用 `--init-from-legacy` 从旧数据导出初稿）。
- 若有 2:1 等距设定图，可先反投影生成俯视参考底图放在画图软件底层临摹：
  ```bash
  # 先用 --probe 核对四个角点 (上x,上y,右x,右y,下x,下y,左x,左y)
  dotnet run --project tools/InkSnow.Tools -c Release -- paint-map starter_village \
    --ref assets/raw/scenes/starter_village/handpainted/starter_village_map_2to1.png \
    --diamond 1024,115,1870,508,1020,936,178,508 --probe

  # 核对无误后去掉 --probe，生成 ref_topdown.png 与 ref_topdown_4x.png
  dotnet run --project tools/InkSnow.Tools -c Release -- paint-map starter_village \
    --ref assets/raw/scenes/starter_village/handpainted/starter_village_map_2to1.png \
    --diamond 1024,115,1870,508,1020,936,178,508
  ```

### 3. 运行 `paint-map` 烘焙并看预览
```bash
dotnet run --project tools/InkSnow.Tools -c Release -- paint-map <mapId>
```
生成预览图（已加入 `assets/maps_src/.gitignore`，不入库）：
- `assets/maps_src/<mapId>/preview_topdown.png`：4 倍俯视总览（含 NPC 红点、刷怪区黄框、自动/手摆 prop 与不可达红叉）；
- `assets/maps_src/<mapId>/preview_iso.png`：2:1 等距预览（若存在 `ref_topdown.png`，左侧放设定图、右侧放草图对照）。

若无错误，命令会同步写出 3 份运行数据：
- `src/InkSnow.Client/assets/iso/maps/<mapId>.json`
- `data/compiled/maps/<mapId>.json`
- `data/compiled/iso_map_seeds.json`（仅原地替换该图条目，其余地图逐字节不变）

### 4. 迭代草图与 `biome.json`
调整 `layout.png`（地形轮廓）或 `biome.json`（材质与植被密度），重复第 3 步直到布局满意且零错误。

### 5. 在 Godot 地图编辑器中精修地标
```bash
godot-mono --path src/InkSnow.Client res://scenes/tools/MapEditor.tscn -- --map <mapId>
```
- 编辑器会每 `0.5s` 监视 `layout.png` 与 `biome.json`，你在画图软件保存后自动热重载。
- 从左侧面板搜索并摆入建筑、地标、桥与道具；右键挡路的自动植被添加排除区。
- 完成后按 `Ctrl+S`（macOS 为 `Cmd+S`）保存 `manual.json` 并写出 3 份地图 JSON。

### 6. 跑全量门禁
```bash
export DOTNET_ROOT=/usr/local/share/dotnet
export PATH="/usr/local/share/dotnet:$PATH"
./tools/luban/gen.sh
dotnet run --project tools/InkSnow.Tools -c Release -- check-assets
dotnet run --project tools/InkSnow.Tools -c Release -- compile-maps --check
dotnet build InkSnow.sln -c Release
dotnet test InkSnow.sln -c Release --no-build
godot-mono --headless --path src/InkSnow.Client --quit
```

> `compile-maps --check` 会自动调用 `paint-map --check`，验证所有已迁入 `assets/maps_src/` 的地图重新烘焙结果与提交的 3 份 JSON 完全一致。

---

## 四、`biome.json` 字段说明

```jsonc
{
  "seed": 1001,                     // 确定性随机种子（与 mapId FNV-1a 异或）
  "meta": {
    "name": "青墨镇 · 映雪原",
    "subtitle": "新手主城与四向青野",
    "theme": { "skyHex": "...", "groundHex": "...", "accentHex": "...", "foliageHex": "...", "waterHex": "..." },
    "ambientLight": { "tintHex": "#fff8eb", "darknessAlpha": 0.02 }
  },
  "materials": {                    // 4 个主通道 + 2 个区域变体通道（雪地请用 snow_field）
    "ground": "grass",
    "path": "earth",
    "stone": "stone",
    "water": "creek_water",
    "groundB": "autumn_leaf",       // 可选；B 族地表贴图，留空则沿用 ground
    "groundC": "grass"              // 可选；C 族地表贴图，留空则沿用 ground
  },
  "tintHex": "#ffffff",             // 地表整体色调
  "forestShadeHex": "#2f5d3a",      // 密林/疏林地面阴影色
  "legacyFeatures": [],             // 例如青墨镇的 ["starter_village_wall"]
  "maxAutoProps": 1500,             // 自动道具上限（超出按区域等比裁剪并报警告）
  "scatter": {
    "grass":         { "spacing": 12, "chance": 0.28, "assets": [{ "key": "wildflower_yellow", "weight": 1 }] },
    "sparseForest":  { "spacing": 9,  "chance": 0.65, "assets": [{ "key": "peach_tree", "weight": 2 }] },
    "denseForest":   { "edgeBand": 3, "edgeSpacing": 6.5, "interiorSpacing": 12, "assets": [{ "key": "pine_tree", "weight": 1 }] },
    "shore":         { "spacing": 6,  "chance": 0.55, "assets": [{ "key": "reed", "weight": 1 }] },
    "cliffEdge":     { "spacing": 7,  "chance": 0.6,  "assets": [{ "key": "boulder", "weight": 1 }] },
    "cliffInterior": { "spacing": 32, "chance": 0.9,  "assets": [{ "key": "sv_cliff_mesa_nw", "weight": 1 }] }
  }
}
```

---

## 五、编辑器快捷键与参数

| 操作 | 作用 |
|---|---|
| `WASD` / 方向键 / 中键拖动 | 平移视角 |
| 滚轮 | 缩放视角（`0.03` ~ `3.0`） |
| 左侧选中资产后左键点击空地 | 放置手摆对象 |
| 左键点击并拖动手摆对象 | 选中并移动位置 |
| `Delete` / `Backspace` | 删除选中对象 |
| `F` | 水平翻转选中对象（`FlipX`） |
| `[` / `]` | 缩放选中对象（`±0.05`，范围 `0.3~3.0`） |
| 右键点击自动生成的植被/道具 | 在该点添加半径 `3m` 的排除区 |
| `Ctrl+S`（macOS `Cmd+S`） | 保存 `manual.json` 并烘焙写盘 |
| `Esc` | 取消选中 / 退出放置模式 |

常用命令行参数：
- `--map <id>`：打开指定地图（默认 `starter_village`）；
- `--at <x,z>`：初始镜头世界坐标；
- `--zoom <f>`：初始缩放；
- `--overlay collision,reach,entities`：启动时开启指定叠加层；
- `--snapshot /abs/path.png`：等待 5 帧后截屏退出；
- `--selftest`：无头自检（不写入任何文件）。

---

## 六、区域色变体（B / C 族）

为避免整张图只能用同一种植被，调色板为 `Grass`、`SparseForest`、`DenseForest` 各提供了 **B**、**C** 两种区域色变体（ID `10~15`）：

- 变体的**碰撞属性、林荫强度**与原类型完全相同。
- **地表材质**：B 族使用 `materials.groundB`，C 族使用 `materials.groundC`；字段为空或找不到对应 key 时沿用 `materials.ground`。
- **撒点规则**：分别读取 `scatter.grassB/C`、`sparseForestB/C`、`denseForestB/C`；未配置时自动回退到原类型规则。
- **密林边缘判定按族合并**：`DenseForest` 与 `DenseForestB/C` 相邻处不算林缘，避免分界线上多出一圈树墙。
- **青墨镇约定**：B = **红枫**（`autumn_leaf` 地表 + 枫树/金枫），C = **桃花**（`grass` 地表 + 桃树/花丛/山茶）。其他地图可在各自的 `biome.json` 中自由赋予不同含义。

---

## 七、AI 草图初稿（`--draft-from-ref`）

如果有 2:1 设定图，可以先自动生成一版粗糙草图作为起点：

```bash
# 1. 先反投影生成 ref_topdown.png
dotnet run --project tools/InkSnow.Tools -c Release -- paint-map starter_village \
  --ref assets/raw/scenes/starter_village/handpainted/starter_village_map_2to1.png \
  --diamond 1024,115,1870,508,1020,936,178,508

# 2. 基于 ref_topdown.png 的 HSV 颜色分类 + 5x5 众数去噪生成初稿
dotnet run --project tools/InkSnow.Tools -c Release -- paint-map starter_village --draft-from-ref
```

- 会输出 `assets/maps_src/<id>/layout_draft.png`（已加入 `.gitignore`，**绝不会覆盖 `layout.png`**）。
- 若 `layout.png` 已存在，其中的 `Wall` 和 `Exit` 像素会原样保留并盖在初稿上。
- 在画图软件中打开 `layout_draft.png`，对照 `ref_topdown_4x.png` 人工修整建筑区、水岸与路径，满意后另存为 `layout.png` 并重新烘焙。

---

## 八、青墨镇（`starter_village`）限制

- 八角城墙目前仍由 `legacyFeatures: ["starter_village_wall"]` 控制程序化渲染。
- 修改 `assets/maps_src/starter_village/layout.png` 时，**不要挪动紫色的 `Wall` 色环及四向城门缺口位置**，否则视觉城墙会与碰撞格脱节。

---

## 九、常见报错处理

- **Invalid palette color at (x, z)**：画图时开了抗锯齿或羽化，或误用了调色板外的颜色。改用铅笔工具、关闭抗锯齿后用调色板纯色重涂报错坐标附近。
- **layout.png size WxH does not match expected GridDim**：图片尺寸必须严格等于地图 `GridDim × GridDim`（目前全图均为 `320×320`）。
- **unreachable from safe zone origin**：某个 NPC、刷怪区、传送点或 `Exit` 连通块被山崖/水面/密林/建筑围死。检查 `preview_topdown.png` 上的红叉位置，在 `layout.png` 中打通道路或补桥（`bridge` 会强制清除水面阻挡），然后重新烘焙。
- **Auto props count exceeded maxAutoProps**：自动撒点总数超过了 `biome.json` 的 `maxAutoProps`，工具会自动等比裁剪并提示警告；调大 `spacing` 或减小 `chance` 即可消除警告。
