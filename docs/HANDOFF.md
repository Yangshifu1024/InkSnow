# 《墨雪江湖（InkSnow）》.NET 10 + Godot 4.8 迁移与开发交接文档

> **唯一交接文档规定**：本文件 **`docs/HANDOFF.md` 是全仓库唯一的项目交接文档**；后续任何 Agent 或开发者进行工作交接时，**只允许原地更新本文件，严禁新建额外交接文档（如 `*-handoff.md` 等）**。
> **当前分支**：`feat/godot-csharp`（基于 `main` `d2bcf3b` 的破坏性重写分支，已彻底移除原 TS / PixiJS / React / Colyseus 栈，等待人工审阅后合入 `main`）。
> **架构栈**：纯 **C# (.NET 10.0.405 LTS) + Godot 4.8 (.NET)** 权威服架构（LiteNetLib 双通道 UDP + MemoryPack + Dapper SQLite/PostgreSQL + Luban 配表 + R3 响应式 HUD）。

---

## 1. 本地环境、启动与常用命令

### 1.1 环境锁定
- **Godot 4.8 (.NET)**：`/Applications/Godot_mono.app`（CLI `godot-mono`）
- **.NET 10 SDK (`10.0.405`)**：必须使用 `/usr/local/share/dotnet/dotnet`（`global.json` 已锁定 `10.0.405` / `latestMinor`，匹配 Godot 4.8 `GodotTools.runtimeconfig.json` 的 `net10.0` 运行时）。

```bash
export DOTNET_ROOT=/usr/local/share/dotnet
export PATH="/usr/local/share/dotnet:$PATH"
```

### 1.2 一键启动联调
```bash
# 同时启动 .NET 10 权威服 (HTTP + LiteNetLib UDP) 与 Godot 4.8 客户端
./run-dev.sh
```

### 1.3 Docker 部署与监控
- `Dockerfile`：.NET 10 多阶段构建权威服镜像
- `docker-compose.yml`：Server + PostgreSQL 16 + Garnet + Prometheus + Grafana（配置见 `ops/prometheus.yml`）
- 健康检查与指标端点：`/health`、`/metrics`（OpenTelemetry Prometheus）

### 1.4 桌面导出预设（`src/InkSnow.Client/export_presets.cfg`）
- 已预置 `macOS arm64` 与 `Windows x86_64` 导出配置。
- **说明**：首次生成 `.app` / `.exe` 发行包前，需在 Godot 4.8 编辑器中一次性下载对应平台的导出模板（Export Templates）。

### 1.5 工具链与验收门禁
```bash
export DOTNET_ROOT=/usr/local/share/dotnet
export PATH="/usr/local/share/dotnet:$PATH"
./tools/luban/gen.sh                                  # Luban 配表生成 InkSnowTables.g.cs
dotnet run --project tools/InkSnow.Tools -- check-assets
dotnet run --project tools/InkSnow.Tools -- compile-maps --check
dotnet build InkSnow.sln -c Release
dotnet test InkSnow.sln -c Release --no-build
godot-mono --headless --path src/InkSnow.Client --quit
```

### 1.6 NBomber 并发压测与端到端烟雾测试
```bash
# 100 真实 LiteNetLib+MemoryPack 机器人压测
dotnet run --project tests/InkSnow.LoadTest -c Release -- --bots 100 --seconds 8

# 客户端无头全链路烟雾（注册 -> 创角 -> UDP 握手 -> 收包 -> 移动/攻击）
INKSNOW_SMOKE_TEST=1 godot-mono --headless --path src/InkSnow.Client
```

---

### 1.7 青墨镇 1–10 级回归

- `dotnet test tests/InkSnow.Server.Tests --filter FullyQualifiedName~StarterVillageTests` 使用内存库，覆盖六门派任务、满包重试、交互距离、补给和挂机。
- 本机图形客户端可选联调需先设置一次性开发密码环境变量 `INKSNOW_STARTER_TEST_PASSWORD`，随后运行 `INKSNOW_STARTER_TEST_DIR="$(mktemp -d)" ./run-dev.sh`。请先退出其他占用同一端口的开发实例。
- 仅 Debug 启用。每次在本地开发库注册新账号和断雪门角色，使用 Godot 寻路、任务按钮、正常强化与自动战斗，输出截图和 `[ROUTE]` 日志。通过时保留角色在青墨镇，失败时在日志中报告步骤。角色数据不会自动清除。

## 2. 仓库目录结构（`InkSnow.sln`）

```text
InkSnow/
├── InkSnow.sln
├── global.json                 # 锁定 .NET 10.0.405 (latestMinor)
├── Directory.Build.props       # 统一 net10.0 / Nullable / ImplicitUsings
├── Directory.Packages.props    # NuGet 集中版本管理
├── NuGet.config                # nuget.org + GodotSharp 本地包源
├── run-dev.sh                  # 一键启动服务端 + Godot 4.8 客户端
├── Dockerfile / docker-compose.yml / ops/prometheus.yml
├── data/
│   ├── compiled/               # 静态配表 JSON + 全 11 图数据 & 碰撞几何表
│   └── luban/                  # Luban 配表工程（luban.conf + Defines/inksnow.xml）
├── src/
│   ├── InkSnow.Shared/         # Domain、GameDataCatalog、2:1 投影/碰撞/A*、公式、MemoryPack 协议、Luban 生成表
│   ├── InkSnow.Server/         # Minimal API + LiteNetLib 双通道 UDP + 20Hz Zone + SpatialGrid AOI + Dapper SQLite/PG + Server GC
│   └── InkSnow.Client/         # Godot 4.8 (.NET) 客户端：assets/{iso,audio,ui,cursors}、scripts/{Net,Audio,Ui,World}
├── tests/
│   ├── InkSnow.Shared.Tests/   # xUnit：配表、投影、碰撞、全 11 图 A*、6 门派公式、MemoryPack 往返
│   ├── InkSnow.Server.Tests/   # xUnit：:memory: SQLite + LiteNetLib 联调、4001 防顶号、全玩法红线
│   └── InkSnow.LoadTest/       # NBomber：真实 LiteNetLib+MemoryPack 百人并发压测
├── tools/
│   ├── InkSnow.Tools/          # check-assets / compile-maps [--check] / gen-tables
│   └── luban/gen.sh            # Luban 生成入口
├── assets/                     # 上游美术源文件与 assets/tiled/ 工程（绝不进客户端包）
└── docs/                       # 设计真值源文档与本唯一交接文档
```

---

## 3. 里程碑提交历史（`feat/godot-csharp`）

| 里程碑 | Commit | 主要交付内容 |
| :--- | :--- | :--- |
| **G0** | `2f86462` | 根目录 `.NET 10 + Godot 4.8` 工程骨架、静态表导出至 `data/compiled/`、运行时资产迁移至 `src/InkSnow.Client/assets/`、删除旧 TS/Node 目录、`InkSnow.Tools`（`check-assets` / `compile-maps --check`） |
| **G1 + G2 + G3 核心** | `950a14d` | `InkSnow.Shared` 全量领域/碰撞/A*/公式/MemoryPack 协议；`InkSnow.Server` 权威服底座（HTTP+JWT+LiteNetLib+Dapper+20Hz Zone+SpatialGrid+全玩法系统）；`InkSnow.Client` 登录/选角、HUD 与 17 个宣纸风模态弹窗 |
| **G3 打磨 & Luban** | `fb353a9` | `MapProjection` 2:1 罗盘小地图（圆形遮罩 shader、朝向锥、A* 预览、FPS 徽标）；真实技能/物品图标、冷却遮罩与 12 个 `.ogg` 音效；Luban 配表管线与 `InkSnowTables.g.cs`；深度回归测试 |
| **G4 压测、烟雾、部署与文档** | 已提交 | NBomber 100 机器人真实压测与 `ZoneInstance` 热路径优化；LiteNetLib 大包 `ReliableOrdered` 回退；`INKSNOW_SMOKE_TEST=1` 端到端烟雾；`Dockerfile` / `docker-compose.yml` / `ops/prometheus.yml` / `run-dev.sh` / `export_presets.cfg`；更新 `AGENTS.md` 与 `docs/HANDOFF.md` |
| **依赖与脚本治理** | `1385e27`, `e630689` | 移除 `run-dev.sh` 与 `gen.sh` 硬编码 `DOTNET_ROOT`；启用传递依赖钉选，将 `Microsoft.Bcl.Cryptography` 钉选至 `10.0.16` 修复 `GHSA-jhxf-6qff-p2jg` |
| **架构与类型治理** | `5998085`, `b687036`, `84cd664` | 拆分 8 个超 500 行核心文件为高内聚 `partial` 模块；增补核心业务决策与领域模型字段注释；将 13 个核心有限集升级为 `enum : byte` 并集中收口魔法字符串/魔法数 |
| **4 阶段百倍性能优化** | `2b90d69`, `fd2bd09`, `d858d5d`, `7ba1c6f` | 静态碰撞空间网格、寻路零分配复用与直线短路、扁平零拷贝帧、异步 Write-Behind 批量落库、动静分离 `ZoneDeltaPacket`、AOI 视野上限（48/48/32）、怪物休眠与 5Hz 分帧 AI、VFX/环境粒子单节点 `_Draw` 批处理与树木 GPU Shader 摇曳 |

---

## 4. 关键性能与验收基线

- **资产校验（`InkSnow.Tools check-assets`）**：`1066` 文件、`226` Tiled 引用、`11` 张地图、`0` 错误、`0` 警告。
- **地图编译校验（`InkSnow.Tools compile-maps --check`）**：`11/11` 一致。
- **Luban 配表校验（`InkSnowTables.g.cs`）**：maps=`11`、npcs=`56`、monsters=`45`、skills=`49`、qigongs=`72`、items=`279`、quests=`44`、enhance=`15`。
- **单元测试（`dotnet test InkSnow.sln -c Release`）**：
  - `InkSnow.Shared.Tests`：`12/12` 通过（含性能回归基准：`MapCollision` 100,000 次 `20.46 ms`、`IsoNavGrid` 寻路分配 `9.61 KB/op` 较优化前 ~1,330 KB/op 降 **139×**、`PacketEnvelope` 100,000 次往返 `41.82 ms` / `19 B` 扁平帧）
  - `InkSnow.Server.Tests`：`8/8` 通过（含 `:memory:` SQLite + LiteNetLib 双人 AOI 与 `4001` 防顶号、新手村全被动、自愿 PK 矩阵、锁装保护、批量分解、`Δ>5` 零收益、受击打断回城）
- **NBomber 并发压测**（`starter_village`，617 怪物，真实 LiteNetLib+MemoryPack 机器人，5s 持续压测）：
  - **100 并发**：`Avg 0.261 ms | P99 4.004 ms | Max 6.807 ms | ClientLatencyP99 0.03 ms`
  - **500 并发**：`Avg 0.658 ms | P99 10.742 ms | Max 15.618 ms | ClientLatencyP99 0.04 ms`（较 Phase 1 优化前 Avg 提速 **47.8×**、P99 提速 **57.7×**、Max 提速 **51.8×**）
  - **1,000 并发（5,000 RPS）**：`Avg 11.803 ms | Max 770.025 ms | NBomber Ok: 25,000/25,000（0 失败）`
- **Godot 客户端启动与端到端烟雾**：
  - `godot-mono --headless --path src/InkSnow.Client --quit` 干净退出（exit `0`）
  - `INKSNOW_SMOKE_TEST=1` 全链路验证：`[SMOKE_PASS]`（HTTP 注册 → 创角 → LiteNetLib 握手 → 接收 `PlayerSelf` 与 `ZoneSnapshot` → 移动与攻击发包，exit `0`）

---

## 5. 玩法红线与工程注意

1. **玩法红线（已由 `Server.Tests` 回归锁定）**：
   - `starter_village`（青墨镇）全图怪物强制被动反击（`aggroRange = 0`），安全区禁 PK；
   - `player.level - monster.level > 5` 严格零经验、零碎银、零掉落；
   - 阵亡仅扣当前升级经验槽 `1%`，不掉级不掉装；
   - 百炼淬锋上限 `+15`，永不碎装、`+1~+5` 不降级、祝福满 `100` 必成、同部位继承 `0` 碎银 `100%` 无损；
   - 自愿 PK 矩阵：仅非安全区、已一转分宗、非同队、双方开启 PK 的青云 vs 赤霄侠客可交手（PVP 伤害 `×0.45`，盾疗 `×0.60`）。
2. **LiteNetLib MTU**：单包超过 `1020B`（如同屏人数较多时的 `ZoneSnapshot`）已自动回退到通道 `0` 的分片 `DeliveryMethod.ReliableOrdered`，避免抛出异常。
3. **已知无害提醒**：
   - `Microsoft.Bcl.Cryptography` 已在 `e630689` 通过传递依赖钉选升至 `10.0.16`，修复 `GHSA-jhxf-6qff-p2jg`（`NU1903`），当前 Release 构建 `0` 警告 `0` 错误。
   - Godot 无头模式退出偶现 `4 ObjectDB instances were leaked at exit`（字体/纹理缓存），不影响运行与退出码。
4. **Git 红线**：切勿暂存或修改 `.gemini/skills/.gitignore`；未获明确指令前不得 `git push` 或合并 `main`。

---

## 6. 历史 2D 手绘美术资产总账（迁移前已完成，现驻 `src/InkSnow.Client/assets/`）

- **全 `11/11` 域 2D 手绘国风资产已 100% 迁入客户端运行目录**：
  - `01 starter_village`（青墨镇）、`02 taoxi_road`（桃溪古道）、`03 cuisong_forest`（翠松林海）、`04 redmaple_valley`（红枫剑谷）、`05 waterfall_plank`（飞瀑栈道）、`06 bamboo_mist`（烟雨竹海）、`07 herb_marsh`（百草灵泽）、`08 crimson_forge`（赤金熔炉谷）、`09 snowlisten_pass`（听雪雄关）、`10 snow_summit`（映雪绝巅）、`11 paragon_realm`（无极雪境）。
- **核心计数**：`132` 套角色 8 向拆层精灵表 + `76` 把兵器拆层精灵表 + `10` 套双盟披风拆层精灵表 + `56/56` 位专属 NPC + `45/45` 种专属怪物 + `11/11` 张 `1024×1024` 手绘舆图 + `11/11` 份静态地图数据；零 `.glb` 进客户端包。
- **Tiled 工程**：`assets/tiled/` 下 `tilesets/*.tsj` 图片路径已全部更新指向 `../../../src/InkSnow.Client/assets/iso/`，可继续用本地 Tiled Map Editor 精细编辑并通过 `InkSnow.Tools compile-maps` 编译校验。

---

## 7. 后续待办（Backlog）

- **地图与客户端实机 Profiler 采样（延后执行）**：
  - 在非 `--headless` 实机渲染模式下，使用 Godot Profiler / `Performance.GetMonitor` 对青墨镇及野外地图进行逐帧采样：
    1. **2D DrawCall 与合批打断定位**：统计名牌、建筑、城墙切片与血条导致的 DrawCall 分布；
    2. **CPU 帧耗时细分**：拆解 `WorldScene._Process`、`IsoEntityLayer.Update`、`IsoMapRenderer`、YSort 与 UI Layout 的真实毫秒占比；
    3. **切图卡顿与显存（VRAM）评估**：排查 `IsoAssetRegistry.GetTexture` 同步解码 PNG 的瞬时尖刺，评估是否迁移为 VRAM 压缩纹理或后台异步预加载；
    4. **托管内存与 GC 尖刺排查**：实机跑图 1~2 分钟，监控 .NET Gen0/Gen1/Gen2 GC 频率与微卡顿。

---

## 8. 语义草图地图管线（`paint-map` + Godot 地图编辑器）

- **提交记录**：
  - `490c971` `feat(shared): 新增语义草图地图烘焙核心与网格碰撞模式`
  - `3bdbeac` `feat(tools): 新增 paint-map 语义草图烘焙/参考图反投影/预览命令`
  - `5089418` `feat(client): 新增 splat 混合地表渲染与地图查看/快照场景`
  - `05b5442` `feat(maps): 青墨镇迁移至语义草图烘焙管线`
  - `ee7e23e` `fix(tools): 青墨镇城内主路导入为石板并修正雪地材质 key`
  - `MapBakeWriter` 重构、交互式 `MapEditorScene` 与 `docs/map-painting-guide.md`（见当前提交）。
- **当前状态**：
  - **青墨镇（`starter_village`）已迁移**至 `assets/maps_src/starter_village/` + splat 混合地表 + 统一网格碰撞（`reachable=95544/95544`，`manualProps=83`，`autoProps=1499`，`blockedCells=6856`），并通过 `compile-maps --check`（内置 `paint-map --check`）。
  - **其余 10 张地图仍走旧管线**（`IsoMapData.Painted == null`），渲染与碰撞行为完全不变。
  - 使用说明见 `docs/map-painting-guide.md`。
  - **区域色变体与草图初稿**：已新增 `GrassB/C`、`SparseForestB/C`、`DenseForestB/C`（ID `10~15`）及双 splat 地表材质通道（`groundB`/`groundC`，青墨镇约定 B=红枫、C=桃花），并新增 `paint-map <id> --draft-from-ref` 从 `ref_topdown.png` 生成 `layout_draft.png` 初稿。
  - **一站式地图工具与数据驱动区域舆图**：M 键区域地图与小地图改为读取 `src/InkSnow.Client/assets/iso/ui/region_maps.json`（青墨镇经 `--basemap` 登记 AI 底图，其余 10 张经 `--region-auto-all` 生成宣纸水彩 2:1 校准舆图）；`MapEditorScene` 支持三模式（摆件/地形/实体）、底图半透明叠加（`B` 键）、16 色地形画笔与吸管、50 步撤销重做、拖拽编辑 NPC/刷怪区/安全区并写回 `data/compiled/maps.json`（`WorldDataWriter`）。
- **下一步建议**：
  1. 在 Godot 地图编辑器中精修青墨镇（城内广场徽纹、桃花林密度与排除区）；
  2. 逐张用 `paint-map <id> --init-from-legacy` 迁移其余 10 张地图，结合 `layout.png` 与 `biome.json` 对齐设定；
  3. 补充崖壁边缘、岸线、路缘等过渡精灵资产，提升地形高低与边界立体感。
