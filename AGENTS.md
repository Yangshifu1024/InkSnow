# 《墨雪江湖（InkSnow）》工程协作与开发规范（.NET 10 + Godot 4.8 版）

本文件为仓库内所有代码贡献者与 AI Agent 的最高工程指引。自 `feat/godot-csharp` 分支起，全仓已迁移为纯 **C# (.NET 10 LTS) + Godot 4.8 (.NET)** 架构，彻底取代原有 TS / PixiJS / React / Colyseus 栈。

---

## 1. 项目定位与核心红线

- **项目名称**：《墨雪江湖（InkSnow）》——阳光青野、桃花酒肆、少年豪气、轻松幽默的 Q 版武侠 **2.5D 等距** MMORPG。
- **严格禁用词**：代码、配表、UI、测试与文档中严禁使用暗黑血腥、末世废土或修真术语。
- **全字完整拼音 ID 规则**：技能、气功、绝世词缀与新增标识符必须与中文名称 1:1 全拼对应。
- **玩法红线**（与 `docs/` 定稿完全一致）：
  - 新手村 `starter_village`（青墨镇）全图怪物强制被动反击（`aggroRange = 0`），安全区禁任何 PK；
  - `player.level - monster.level > 5`（按 `ZERO_REWARD_LEVEL_DELTA`）严格零经验、零碎银、零掉落；
  - 阵亡仅扣除当前升级经验槽 `1%`，绝不掉级、绝不掉装；
  - 百炼淬锋上限 `+15`，永不碎装、`+1~+5` 不降级、祝福满 `100` 必成、**同部位继承永远 `0` 碎银且 `100%` 无损**；
  - 自愿 PK 矩阵：仅非安全区、已一转分宗、非同队、双方开启 PK 的青云 vs 赤霄敌对侠客间可交手（PVP 伤害 `×0.45`，盾疗 `×0.60`）。

---

## 2. 仓库目录结构（`InkSnow.sln`）

```text
InkSnow/
├── InkSnow.sln
├── global.json                 # 锁定 .NET 10.0.405 (latestMinor)，匹配 Godot 4.8 运行时
├── Directory.Build.props       # 统一 net10.0 / Nullable / ImplicitUsings
├── Directory.Packages.props    # NuGet 集中版本管理
├── NuGet.config                # nuget.org + GodotSharp 本地包源
├── run-dev.sh                  # 一键启动 .NET 服务端 + Godot 4.8 客户端
├── Dockerfile / docker-compose.yml / ops/prometheus.yml
├── data/
│   ├── compiled/               # 静态配表 JSON + 全 11 图数据 & 碰撞几何表
│   └── luban/                  # Luban 配表工程（luban.conf + Defines/inksnow.xml）
├── src/
│   ├── InkSnow.Shared/         # 纯 C# 共享库：Domain、GameDataCatalog、2:1 等距/碰撞/A*、公式、MemoryPack 协议、Luban 生成表
│   ├── InkSnow.Server/         # .NET 10 权威服：Minimal API + LiteNetLib 双通道 UDP + 20Hz Zone + SpatialGrid AOI + Dapper SQLite/PG + Serilog/OTel
│   └── InkSnow.Client/         # Godot 4.8 (.NET) 客户端：assets/{iso,audio,ui,cursors}、scripts/{Net,Audio,Ui,World}、scenes/Main.tscn
├── tests/
│   ├── InkSnow.Shared.Tests/   # xUnit：配表、投影、碰撞、全 11 图 A*、6 门派公式、MemoryPack 往返
│   ├── InkSnow.Server.Tests/   # xUnit：:memory: SQLite + LiteNetLib 联调、4001 防顶号、全玩法红线与防刷装事务
│   └── InkSnow.LoadTest/       # NBomber：真实 LiteNetLib+MemoryPack 百人并发压测
├── tools/
│   ├── InkSnow.Tools/          # C# 工具：check-assets / compile-maps [--check] / gen-tables
│   └── luban/gen.sh            # Luban 配表生成入口
├── assets/                     # 上游美术源文件与 assets/tiled/ 工程（绝不进客户端包）
└── docs/                       # 全套设计真值源文档与唯一交接文档 docs/HANDOFF.md
```

---

## 3. 工程约束与验收门禁

1. **环境约定**：
   - 使用 `/usr/local/share/dotnet/dotnet`（`net10.0`，`global.json` 锁定 `10.0.405`），避免误用 Homebrew 下的 `.NET 11` 导致与 Godot 4.8 `GodotTools` 不匹配。
2. **渲染与 UI 解耦**：
   - Godot 客户端 `WorldScene` 亚像素平滑跟随，HUD 状态经由 `R3` `ReactiveProperty` 与 `≤8Hz` 节流指标同步；
   - `pixelArt: true` 资产显式使用 `Nearest` 采样，手绘资产使用 `Linear`；
   - 所有运行期美术资产位于 `src/InkSnow.Client/assets/`，严禁 `.glb`/源文件进入，命名严格 `snake_case`。
3. **测试与提交铁律**：
   - 所有 `InkSnow.Server.Tests` 必须使用 SQLite `:memory:` 与随机端口 `0`，禁止污染 `data/`；
   - 交接文档**仅原地更新 `docs/HANDOFF.md`**，严禁新建其他交接文档；
   - 代码提交遵循 Conventional Commits，末尾空一行附 `Co-authored-by: Antigravity <antigravity@google.com>`；
   - 提交前必须跑通全量门禁：
     ```bash
     export DOTNET_ROOT=/usr/local/share/dotnet
     export PATH="/usr/local/share/dotnet:$PATH"
     ./tools/luban/gen.sh
     dotnet run --project tools/InkSnow.Tools -- check-assets
     dotnet run --project tools/InkSnow.Tools -- compile-maps --check
     dotnet build InkSnow.sln -c Release
     dotnet test InkSnow.sln -c Release --no-build
     godot-mono --headless --path src/InkSnow.Client --quit
     ```
