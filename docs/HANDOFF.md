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
| **G4 压测、烟雾、部署与文档** | 本次提交 | NBomber 100 机器人真实压测与 `ZoneInstance` 热路径优化（Server GC + 惰性 DTO 缓存 + 错峰 `PlayerSelf` + 进图初始化 `LastSaveAtMs`）；LiteNetLib 大包 `ReliableOrdered` 回退；`INKSNOW_SMOKE_TEST=1` 端到端烟雾；`Dockerfile` / `docker-compose.yml` / `ops/prometheus.yml` / `run-dev.sh` / `export_presets.cfg`；更新 `AGENTS.md` 与 `docs/HANDOFF.md` |

---

## 4. 关键性能与验收基线

- **资产校验（`InkSnow.Tools check-assets`）**：`1066` 文件、`226` Tiled 引用、`11` 张地图、`0` 错误、`0` 警告。
- **地图编译校验（`InkSnow.Tools compile-maps --check`）**：`11/11` 一致。
- **Luban 配表校验（`InkSnowTables.g.cs`）**：maps=`11`、npcs=`56`、monsters=`45`、skills=`49`、qigongs=`72`、items=`279`、quests=`44`、enhance=`15`。
- **单元测试（`dotnet test InkSnow.sln -c Release`）**：
  - `InkSnow.Shared.Tests`：`9/9` 通过
  - `InkSnow.Server.Tests`：`8/8` 通过（含 `:memory:` SQLite + LiteNetLib 双人 AOI 与 `4001` 防顶号、新手村全被动、自愿 PK 矩阵、锁装保护、批量分解、`Δ>5` 零收益、受击打断回城）
- **NBomber 100 并发压测**（`starter_village`，100 真实 LiteNetLib+MemoryPack 机器人，617 怪物，8s 持续压测）：
  - `PacketsSent: 4400` / `ServerPacketsRecv: 4500`
  - `NBomber Ok: 4000 | Fail: 0 | RPS: 500.0 | ClientLatencyP99: 0.07 ms`
  - **`Zone 20Hz Tick Avg: 0.964 ms | P99: 7.973 ms | Max: 47.155 ms`**（预算 `< 25.0 ms`）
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
   - `System.IdentityModel.Tokens.Jwt 8.25.0` 传递依赖 `Microsoft.Bcl.Cryptography 10.0.2` 会产生 `NU1903` 警告（0 错误），后续升级 JWT 包时一并消除。
   - Godot 无头模式退出偶现 `4 ObjectDB instances were leaked at exit`（字体/纹理缓存），不影响运行与退出码。
4. **Git 红线**：切勿暂存或修改 `.gemini/skills/.gitignore`；未获明确指令前不得 `git push` 或合并 `main`。

---

## 6. 历史 2D 手绘美术资产总账（迁移前已完成，现驻 `src/InkSnow.Client/assets/`）

- **全 `11/11` 域 2D 手绘国风资产已 100% 迁入客户端运行目录**：
  - `01 starter_village`（青墨镇）、`02 taoxi_road`（桃溪古道）、`03 cuisong_forest`（翠松林海）、`04 redmaple_valley`（红枫剑谷）、`05 waterfall_plank`（飞瀑栈道）、`06 bamboo_mist`（烟雨竹海）、`07 herb_marsh`（百草灵泽）、`08 crimson_forge`（赤金熔炉谷）、`09 snowlisten_pass`（听雪雄关）、`10 snow_summit`（映雪绝巅）、`11 paragon_realm`（无极雪境）。
- **核心计数**：`132` 套角色 8 向拆层精灵表 + `76` 把兵器拆层精灵表 + `10` 套双盟披风拆层精灵表 + `56/56` 位专属 NPC + `45/45` 种专属怪物 + `11/11` 张 `1024×1024` 手绘舆图 + `11/11` 份静态地图数据；零 `.glb` 进客户端包。
- **Tiled 工程**：`assets/tiled/` 下 `tilesets/*.tsj` 图片路径已全部更新指向 `../../../src/InkSnow.Client/assets/iso/`，可继续用本地 Tiled Map Editor 精细编辑并通过 `InkSnow.Tools compile-maps` 编译校验。
