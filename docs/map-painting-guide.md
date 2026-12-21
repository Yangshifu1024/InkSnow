# 一站式语义地图制作指南（AI 底图 + 地图编辑器）

本指南介绍《墨雪江湖》的一站式地图制作流程：**一张 2:1 菱形手绘底图作为唯一真源**，同时承担设计参考、编辑器半透明叠加底图和游戏内 M 键区域舆图 / 小地图。你在编辑器里刷地形、摆建筑地标、拖 NPC 与刷怪区，按 `Ctrl+S`（macOS 为 `Cmd+S`）即可自动烘焙并写回游戏数据。

---

## 一、AI 生成 2:1 底图（可选，新地图推荐）

如需为某张地图生成全新底图，调用 `image-generator` 时务必遵守以下约束：
- **完整 2:1 等距菱形**：整块正方形世界以 2:1 等距视角完整画入画面，**四周留出素色宣纸边距**，不要裁切四角；
- **风格统一**：阳光青野、国风手绘水彩质感、柔和描边，与 `assets/maps_src/starter_village/basemap.png` 保持同一画风；
- **禁止无关元素**：无文字标签、无 UI 边框、无人物特写。

**推荐提示词模板**：
```text
Hand-painted Chinese wuxia 2:1 isometric diamond map tile on clean warm cream xuan-paper background with generous margins around all four diamond corners. Complete top-down 2:1 orthographic isometric view matching the soft watercolor ink-line style of starter_village_map_2to1.png. Bright daylight, cheerful martial-arts mood, no text, no labels, no UI, no characters. Region: <区域名与地貌描述：城池/道路/水系/桥梁/林区/山崖位置>.
```

> 若需展示用概念图，**请以生成的底图为输入让 AI 改绘**，不要分别生成两张图，否则布局必然无法对齐。

---

## 二、登记底图与生成初稿

### 1. 登记底图（`--basemap`）
先把底图放入项目，并用 `--probe` 核对菱形四个角点（上、右、下、左像素坐标）：
```bash
dotnet run --project tools/InkSnow.Tools -c Release -- paint-map <mapId> \
  --ref <底图路径> --diamond tx,ty,rx,ry,bx,by,lx,ly --probe
```
确认 `assets/maps_src/<mapId>/ref_probe.png` 四角准确贴合后，正式登记底图：
```bash
dotnet run --project tools/InkSnow.Tools -c Release -- paint-map <mapId> \
  --basemap <底图路径> --diamond tx,ty,rx,ry,bx,by,lx,ly
```
此命令会：
- 保存 `assets/maps_src/<mapId>/basemap.png` 与 `basemap.json`（设计真源，需提交 Git）；
- 反投影生成 `ref_topdown.png` / `ref_topdown_4x.png`（参考用，已 gitignore）；
- 导出 `src/InkSnow.Client/assets/iso/ui/<mapId>_region.png`（最大宽 2048px）并更新 `region_maps.json`，让 M 键区域舆图与小地图自动对齐。

### 2. 自动生成地形草图初稿（`--draft-from-ref`）
```bash
dotnet run --project tools/InkSnow.Tools -c Release -- paint-map <mapId> --draft-from-ref
```
输出 `layout_draft.png`（不覆盖 `layout.png`，保留既有 `Wall`/`Exit` 像素），可在编辑器或画图软件里以此为起点修整。

---

## 三、区域舆图规则（M 键地图与小地图）

- 校准真源统一为 `src/InkSnow.Client/assets/iso/ui/region_maps.json`（不再写死在代码中）。
- **有 `basemap.json` 的地图**（如青墨镇）：直接使用 AI 底图 `<id>_region.png`。
- **尚未绘制 AI 底图的地图**：使用宣纸水彩风格自动生成，保证位置与游戏实际布局严格对齐：
  ```bash
  # 单张生成
  dotnet run --project tools/InkSnow.Tools -c Release -- paint-map <mapId> --region-auto
  # 批量生成（自动跳过已有 basemap.json 的地图）
  dotnet run --project tools/InkSnow.Tools -c Release -- paint-map --region-auto-all
  ```

---

## 四、在 Godot 地图编辑器中一站式制作

```bash
godot-mono --path src/InkSnow.Client res://scenes/tools/MapEditor.tscn -- --map <mapId>
```

### 三种编辑模式（`Tab` 或顶部按钮切换）
1. **摆件模式**：左侧搜索并放置建筑、地标、桥与道具；左键选中拖动，`Delete` 删除，`F` 水平翻转，`[`/`]` 调整缩放（`0.3~3.0`）；右键自动生成的植被添加 `3m` 排除区。
2. **地形模式**：16 色调色板画笔直接在底图上刷地形；`[`/`]` 或滑条调画笔半径（`1~15` 格）；右键吸管取色；松手自动 `0.3s` 防抖重烘焙并记入撤销栈。
3. **实体模式**：强制显示并可拖拽编辑：
   - **NPC 红点**：移动位置；
   - **刷怪区黄框**：拖中心平移、拖 4 个角柄缩放；
   - **安全区青圆**：拖中心平移、拖边缘柄调半径（同步更新 `manual.json` 中的安全区）。

### 通用快捷键
| 快捷键 | 功能 |
|---|---|
| `Tab` | 切换 `摆件 / 地形 / 实体` 模式 |
| `B` | 开关底图半透明叠加（默认透明度 `0.45`，面板滑条可调） |
| `WASD` / 方向键 / 中键拖动 | 平移镜头 |
| 滚轮 | 缩放镜头（`0.03` ~ `3.0`） |
| `Ctrl+Z` / `Cmd+Z` | 撤销（最多 50 步，涵盖地形、摆件与实体） |
| `Ctrl+Shift+Z` / `Cmd+Shift+Z` | 重做 |
| `Ctrl+S` / `Cmd+S` | **整体保存**：若无烘焙错误，同步写出 `layout.png`、`manual.json`、`data/compiled/maps.json`（仅实体改动时）及 3 份运行态地图 JSON |
| `Esc` | 取消选中 / 退出放置模式 |

> 当编辑器内的地形画笔存在未保存修改时，会自动暂停对 `layout.png` 的外部热重载，避免覆盖你的笔触；保存后自动恢复监视。

常用命令行参数：`--map <id>`、`--at <x,z>`、`--zoom <f>`、`--overlay basemap,collision,reach,entities`、`--snapshot /abs/out.png`、`--selftest`。

---

## 五、调色板与坐标规则

- **草图左上角 `(0, 0)` = 游戏画面最上方菱形顶点**（世界 `(-halfExtent, -halfExtent)`）；`+x` 朝右下，`+z` 朝左下。每像素 `1` 格（默认 `2m`）。
- 完整调色板（`assets/maps_src/palette.json`）：

| ID | 名称 | 色值 | 含义 | 碰撞 flag | 变体说明 |
|---|---|---|---|---|---|
| 0 | `Grass` | `#6abe30` | 草地 | `0x00` | 使用 `materials.ground` |
| 1 | `Dirt` | `#a0522d` | 土路 | `0x00` | 使用 `materials.path` |
| 2 | `Stone` | `#c0c0c0` | 石板/主路 | `0x00` | 使用 `materials.stone` |
| 3 | `DeepWater` | `#3c8dd8` | 深水 | `0x20` | 阻挡 + 动态水面 |
| 4 | `ShallowWater` | `#7fd0ff` | 浅滩 | `0x40` | 可走浅水 |
| 5 | `DenseForest` | `#1e6b2e` | 密林 | `0x20` | 阻挡 + 林荫 |
| 6 | `SparseForest` | `#9bd36a` | 疏林 | `0x00` | 可走 + 轻林荫 |
| 7 | `Cliff` | `#303030` | 山崖 | `0x60` | 阻挡 + 挡视线 |
| 8 | `Wall` | `#7b2cbf` | 城墙 | `0x60` | 阻挡 + 挡视线 |
| 9 | `Exit` | `#ff00ff` | 出入口 | `0x00` | 强制可走 |
| 10~11 | `GrassB/C` | `#f0dc64` / `#ffbee6` | 草地区域 B/C | `0x00` | `groundB/C`，未配撒点回退 `grass` |
| 12~13 | `SparseForestB/C` | `#f08c1e` / `#e664a0` | 疏林区域 B/C | `0x00` | 青墨镇：B=红枫、C=桃花 |
| 14~15 | `DenseForestB/C` | `#821414` / `#5a1e6e` | 密林区域 B/C | `0x20` | 按族合并判定密林边缘 |

> 常见地表贴图 key（`tiles_manifest.json`）：`grass`、`earth`、`stone`、`blue_brick`、`autumn_leaf`、`bamboo_moss`、`barren_rock`、`creek_water`、`snow_field`（雪地请勿写成 `snow`）。

---

## 六、注意事项与门禁

- **青墨镇城墙限制**：八角城墙仍由 `legacyFeatures: ["starter_village_wall"]` 程序化渲染，请勿挪动紫色 `Wall` 色环与四向城门缺口。
- **`maps.json` 改动提示**：编辑器实体模式会直接写回 `data/compiled/maps.json`；移动 NPC 或刷怪区可能影响任务引导与可达性测试，保存后务必跑全量门禁：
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
- **常见报错**：
  - `Invalid palette color`：用画图软件修改时误开抗锯齿，改用铅笔纯色重涂（推荐直接在编辑器地形画笔中修改）；
  - `unreachable from safe zone origin`：NPC/刷怪区/传送点/Exit 被水、山崖、密林或建筑围死，打开碰撞叠加或可达性标记查看红叉并打通路径或补桥；
  - 编辑器中存在任何烘焙错误时，`Ctrl+S` 会拒绝写出任何文件以防止数据不一致。
