# 《墨雪江湖（InkSnow）》工程协作与开发规范

本文件为仓库内所有代码贡献者与 AI Agent 的最高工程指引，反映 M0 里程碑落地后的实际技术栈、目录边界与不可违背的业务/性能铁律。

---

## 1. 项目定位与命名红线

- **项目名称**：《墨雪江湖（InkSnow）》——阳光青野、桃花酒肆、少年豪气、轻松幽默的 Q 版武侠 **2.5D 等距** 网页 MMORPG（`main` 主线采用 PixiJS 8 2.5D 等距渲染引擎；`01 青墨镇` 全场景及登录/选角背景图已全量升级为统一 **2D 手绘国风武侠** 美术风格（水彩厚涂 + 暖棕细墨线，纯 2D 直出零 Tripo3D），与方案 B 宣纸 UI、手绘舆图及 `256×256` 角色/兵器拆层精灵、`192×192` 8 向四态怪物精灵保持统一；带 `pixelArt: true` 标记的资产启用 `scaleMode = 'nearest'` + `roundPixels: true`）。
- **包命名空间**：全工作区统一使用 `@inksnow/*`（`@inksnow/shared`、`@inksnow/server`、`@inksnow/client`）。
- **严格禁用词**：代码、配表、UI、测试与日常文档中**严禁使用**暗黑血腥、末世废土或修真术语，坚持明快阳光的武侠风格。
- **全字完整拼音 ID 规则**：重刀技能、气功、绝世词缀与新增标识符必须与中文名称 1:1 全拼对应（如 `blade_duanshan_zhongpi`、`bl_liba_qianjun`、`kuanglan_juanxue`），禁止缩写黑话。

---

## 2. 设计真值源（修改玩法/数值前必读）

任何新增功能、配表修改或 UI 文案调整，必须先核对 `docs/` 已定稿文档，严禁凭记忆修改数值：

| 文档 | 真值范围 |
| :--- | --- |
| [docs/mvp-spec.md](./docs/mvp-spec.md) | **MVP v2 施工总纲（2.5D 像素风重设版）**：完整 `01 青墨镇` 像素实景全玩法 + 重刀（`blade`）男女 0–5 转全 22 套服装与 Lv.1–100 全 15 把独立兵器（拆层换装/像素刀光/像素装备图标）、`Q1–Q6`/`T1–T5`、百炼淬锋/摆摊/组队/GM 调试（桃溪古道及五大扩展门派归入 Post-MVP） |
| [docs/tech-architecture.md](./docs/tech-architecture.md) | **全栈技术架构**：Colyseus `20Hz/15Hz` + 网格 AOI、SQLite WAL + Drizzle、账号认证、部署及资产规范（含历史 3D 架构归档对照） |
| [docs/progression.md](./docs/progression.md) | `Lv.100` 封顶曲线、`10/20/40/60/80` 卡级、`1/2/3/4/5/6` 气功点、`Δ>10` 零奖励、死亡扣 `1%` 经验、线性巅峰星盘 |
| [docs/world-roster-and-spawns.md](./docs/world-roster-and-spawns.md) | NPC 精确坐标与怪物分片刷怪表（青墨镇 `8` NPC / `159` 怪；桃溪古道 `5` NPC / `118` 怪） |
| [docs/sect-skills.md](./docs/sect-skills.md) | 全 6 门派 7 键技能数值、双盟光效色系（青云晴雪蓝 vs 赤霄墨焰红）、PVP `0.45×` 系数与 `72` 项气功 |
| [docs/sect-equipment.md](./docs/sect-equipment.md) | 精简 `6` 槽全百级兵器/衣甲/护腕/战靴/护心玉/披风数值、`24` 条绝世词缀与披风染坊配色 |
| [docs/forging-and-enhancement.md](./docs/forging-and-enhancement.md) | `+1~+15` 淬锋概率/材料、永不碎装、`100` 祝福保底、`0` 碎银全阶段免费无损继承、`7` 阶神兵流光 |
| [docs/HANDOFF.md](./docs/HANDOFF.md) | **全仓唯一交接文档（铁律：后续所有交接仅原地更新 `docs/HANDOFF.md`，严禁新建其它交接文档）**：PixiJS 8 2.5D 等距客户端架构、Low-Poly 风格圣经、青墨镇资产清册、脚本速查与验收基线 |
| [docs/iso-2d-asset-pipeline.md](./docs/iso-2d-asset-pipeline.md) | **2D 美术资产生产唯一真值**：三轨分流流水线（静物零 `.glb` 纯 2D 直出、主角离线 `.glb` 模具烘焙、野兽怪 4 方向纯 2D）、目录/命名红线与全仓资产实时总账 |
| [docs/iso-map-design-spec.md](./iso-map-design-spec.md) | **新地图设定图设计规范与产出标准**：严格 `2:1` 独立菱形无天空投影、罗盘方位铁律、总图/纯地表切块/成组立面分层原则、1 图 4 套交付物路径/预算与 Prompt 模板 |
| [docs/tripo-model-prompts-and-pipeline.md](./docs/tripo-model-prompts-and-pipeline.md) | **轨道二动态角色提示词库与离线模具 SOP**：4.5 头身标尺、Tripo HD v3.5 + Mixamo 53 骨参数与外部动作 JSON 重定向细则 |
| [docs/pitfalls-and-fixes.md](./docs/pitfalls-and-fixes.md) | **实战踩坑与根因手册**：共享材质释放、贴图同步生成、`Hip` 水平根位移剥离、20Hz 移动同步防回退与挂机全拾要点 |
| [docs/post-mvp-roadmap.md](./docs/post-mvp-roadmap.md) | **MVP 后续研发任务拆解蓝图**：`P1–P6` 里程碑规划（摆摊/音效/五大门派/`03–10` 大域/无极雪境/美术管线/帮派社交/压测部署） |

---

## 3. Monorepo 结构与技术栈

```text
InkSnow/
├── packages/shared/       # @inksnow/shared: 全栈共享类型、静态配表、公式、2D 碰撞与地形高度函数
├── apps/server/           # @inksnow/server: Node 22 + Express + Colyseus 0.16 + Drizzle + better-sqlite3 (WAL)
│   └── src/
│       ├── auth/          # scrypt 加盐哈希、HS256 JWT、4 角色槽位 REST API
│       ├── db/            # Drizzle Schema、SQLite WAL 初始化、Repository 事务接口
│       ├── rooms/         # ZoneRoom (20Hz 权威仿真 / 15Hz 同步 / StateView AOI)
│       ├── schema/        # @colyseus/schema v3 状态建模 (@view() 视野隔离)
│       └── services/      # SessionRegistry (4001 防顶号) 等跨房间进程服务
├── apps/client/           # @inksnow/client: Vite 6 + PixiJS 8 (2.5D 等距渲染) + Howler.js + React 19 + Zustand 5 + Tailwind v4
│   ├── public/            # 下游运行时资源 (assets/iso/ 建筑/地标/Props/地砖/NPC/怪/角色/兵器/特效/图标 + audio/)
│   └── src/
│       ├── audio/         # AudioEngine (Howler.js + WAV 合成音色/BGM 管理)
│       ├── game/          # WorldCanvas + iso/ (IsoWorldEngine, IsoMapRenderer, IsoEntityLayer, IsoVfxLayer, IsoSpriteRegistry)
│       ├── net/           # apiClient + colyseusClient
│       ├── state/         # hudStore (Zustand 低频 HUD 状态)
│       └── ui/            # React 19 + Tailwind 游戏面板、登录界面、CharacterStageCanvas 与 CharacterPreviewCanvas
├── assets/                # 上游制作源文件库 (2D 概念图、静模、Mixamo 绑骨/动作 FBX，绝不进构建)
└── scripts/               # import-mixamo-anim.mjs、optimize-glb.mjs、check-assets.mjs 等离线资产管线脚本
```

---

## 4. 关键工程约束与避坑铁律

1. **60fps 渲染与 React 状态严格解耦**：
   - PixiJS 8 `app.ticker` 渲染循环（`apps/client/src/game/iso/`）不得高频触发 React/Zustand 状态更新；坐标插值、A* 路径点推进、8 方向帧动画、粒子与刀光必须直接操作 PixiJS `Container` / `Sprite` 与本地 `Map`，**禁止以 60fps 写入 Zustand / React State**；HUD 展示数据必须按 `≤10Hz` 节流同步。
2. **2.5D 渲染采样与拆层纸娃娃渲染**：
   - `pixelArt: true` 资产（如像素刀光及 UI 像素兵器图标）必须使用 `tex.source.scaleMode = 'nearest'`（Canvas 使用 `imageSmoothingEnabled = false`，DOM 图标使用 `imageRendering: 'pixelated'`），并保持 `app.init({ roundPixels: true })`；Low-Poly 平滑等距资产（场景建筑/地标/地砖/Props/NPC/怪物及 `256×256` 角色精灵表）按 manifest 中的 `pixelArt: false` 进行高清平滑渲染。
   - 离线烘焙 `blade` 等门派时使用 `--split-weapon`（支持 `256×256` 高清或 `--pixel --frame-size 96`），身体层置入 `iso/characters/`（含 `splitWeapon: true`），武器层以 `colorWrite: false` 深度遮挡烘焙后置入 `iso/weapons/`，运行时按 `weaponItemId` 独立叠加换装。
3. **Colyseus 装饰器 TypeScript 配置**：
   - `apps/server/tsconfig.json` 必须保留 `"experimentalDecorators": true` 与 `"useDefineForClassFields": false`，否则 ES2022 类字段初始化会覆盖 `@colyseus/schema` v3 的 `@type` / `@view()` 装饰器。
4. **`pnpm` 依赖约束**：
   - 服务端直接依赖 `@colyseus/core` + `@colyseus/ws-transport` + `@colyseus/schema` + `@colyseus/monitor`（测试使用 `colyseus.js`）；**禁止引入**依赖 `uWebSockets.js` Git URL 的包（触发 pnpm `ERR_PNPM_EXOTIC_SUBDEP`）。
   - `pnpm-workspace.yaml` 保持 `autoInstallPeers: false` 及 `better-sqlite3` / `esbuild` / `msgpackr-extract` 的 `allowBuilds: true`。
   - 全工作区统一使用单版本 `three`（客户端运行时、`@react-three/fiber`、`@react-three/drei` 与离线脚本 `scripts/import-mixamo-anim.mjs` 共用），资产压缩统一基于 `@gltf-transform/cli` + `draco3dgltf` + `meshoptimizer`（`pnpm optimize:glb`）。
5. **服务端权威与数据库防刷装铁律**：
   - 移动、战斗判定、掉落、经验、`Δ>10` 红线、强化/继承/拆解/重铸全部以服务端为唯一权威，**绝不信任客户端传入的结果数值**。
   - 涉及金币、材料扣减、装备词条变更、转职或角色删除的操作，必须走 `better-sqlite3` 同步事务（`sqlite.transaction(...)`）立即落盘，私有背包/任务/属性数据通过 `client.send('player_self', ...)` 单播，禁止放进公开 `@colyseus/schema` 广播。
6. **修改共享包后必须构建**：
   - `@inksnow/server` 与 `@inksnow/client` 读取 `@inksnow/shared` 编译产物 `./dist/index.js`；修改 `packages/shared` 后需运行 `pnpm build:shared`（或 `pnpm dev` 自动 watch 编译）。
7. **Three.js / glTF 动画与同步避坑红线（详见 [docs/pitfalls-and-fixes.md](./docs/pitfalls-and-fixes.md)）**：
   - **严禁**异步 SVG URL 阻塞贴图加载，程序化铭牌/地面纹理统一使用同步 Canvas `THREE.CanvasTexture`；
   - **严禁**对 `loadGltfCached` + `cloneGltfScene` 共享的 GLB 材质调用无条件销毁，卸载实体必须保留 `{ disposeGeometries: false, disposeMaterials: false, disposeTextures: false }`（仅销毁按实体单独 `clone()` 的兵器/披风材质）；
   - Tripo/Mixamo 动作若带 `Hip.position` 水平 Root Motion，必须在 `BoneRoot` 骨架空间清零 `X/Z` 并保留 `Y` 轴起伏，防止跑动漂移或下沉；
   - 服务端 `pendingMove` 须按 `updatedAt` 续帧（收到停止包或 `>180ms` 超时才清空），禁止在 20Hz `simulationTick` 中每帧无条件置空导致走路回退。

---

## 5. 不可妥协的核心玩法红线

- **新手村绝对安全**：`starter_village`（青墨镇）全图怪物强制 `aggroRange = 0` 被动反击，安全区半径 `110m`，严禁任何形式 PK。
- **高怪 10 级零奖励**：`player.level - monster.level > 10` 时，经验、碎银与所有物品掉落严格归 `0`。
- **死亡无痛苦保障**：阵亡固定扣除当前升级经验槽 `1%`（最低至 `0`），绝不掉级、绝不掉装。
- **百炼护肝承诺**：强化上限 `+15` 永不碎装、`+1~+5` 不降级、祝福满 `100` 必成、**同部位继承永远 `0` 碎银且 `100%` 无损**。
- **自愿 PK 矩阵**：仅允许在非安全区、已完成一转分宗、非同队、且双方均开启 PK 模式的 **青云 vs 赤霄** 敌对玩家之间交手；PVP 最终伤害 `×0.45`，盾疗 `×0.60`。

---

## 6. 美术资产存放与生产红线

全仓资产生产流程、目录结构、三轨分工与实时进度总账以 **[docs/iso-2d-asset-pipeline.md](./docs/iso-2d-asset-pipeline.md)** 为唯一真值源，此处仅强调不可违背的核心红线：

1. **客户端运行时零 `.glb` 与源/产彻底分离**：
   - 上游源文件（2D 设定图、展示图、Tripo 原始模具 `.glb`、Mixamo 动作 `.fbx`）全部归档于根目录 `assets/`，绝不进入前端构建；
   - 2.5D 等距客户端运行时图形资源统一存放于 `apps/client/public/assets/iso/`（Low-Poly 建筑/地标/Props PNG、无缝等距地砖、NPC 与 8 方向四态 `192×192` 怪物精灵、`256×256` 角色身体与武器拆层精灵表、战斗刀光/阵纹特效、技能与装备图标、静态地图 JSON）；正式发版前须将离线烘焙临时使用的 `.glb` 模具迁出 `public/`。
2. **三轨分流生产铁律（禁止一刀切）**：
   - **轨道一（像素建筑 / 地标 / 植被 / 道具 / 站桩 NPC）**：**彻底放弃 Tripo3D 与 `.glb`**，使用 2D 像素素材或等距原画像素化（`HighQualityBicubic` 缩至目标像素高度 + 1px 深色外轮廓）→ 登记 manifest 锚点（含 `pixelArt: true`）入 `iso/`。
   - **轨道二（六大门派主角 / 兵器 / 人形 Boss）**：仅将 `.glb` 作为离线烘焙模具——按 [docs/tripo-model-prompts-and-pipeline.md](./docs/tripo-model-prompts-and-pipeline.md) 垫图出 Low-Poly 握拳 T-Pose → Tripo HD v3.5 + Mixamo 53 骨（压包须带 `--prune false`、零内嵌动画）→ 复用共享动作库跑 `node scripts/bake-iso-sprites.mjs --pixel --frame-size 96 --split-weapon` 输出身体层 + 深度遮挡武器层 `96×96` 像素精灵表。
   - **轨道三（野兽 / 异形怪物）**：优先采用 4/8 方向像素精灵表（如 `fox`/`grey_wolf`/`boar`）或像素化立绘，避开非人形绑骨成本。
3. **1:1 业务 ID 命名与入库质检**：
   - `apps/client/public/assets/` 下所有目录与文件名必须严格满足 `/^[a-z0-9_]+(\.[a-z0-9]+)?$/`（全小写 `snake_case`，禁用连字符 `-`、空格与中文），并与 `@inksnow/shared` 业务 ID 1:1 对齐；
   - 向 Tripo S3 预签名 URL 上传图片必须用 Node `fetch` `PUT`（严禁打印带签名 URL），每批新资产入库后必须跑通 `pnpm check:assets` 且零错误零警告。

---

## 7. 常用命令与提交前验收门槛

```bash
# 安装依赖（含原生模块编译）
pnpm install

# 本地零依赖一键起服（shared watch + server 3001 + client 5173）
pnpm dev

# 生产全量构建与单端口启动
pnpm build
pnpm start
```

**任何代码改动合并或交付前，必须完整跑通以下验证链且保持零错误：**

```bash
pnpm build:shared && pnpm typecheck && pnpm test && pnpm build
```

- **测试隔离约定**：所有 `apps/server` 自动化测试必须使用 `databasePath: ':memory:'` 与 `port: 0`，禁止向 `apps/server/data/` 写入真实数据库文件污染工作区。

---

## 8. Git 版本管理与提交规范

1. **分支命名约定**：
   - `main`：可随时构建与运行的稳定主干分支；
   - 开发分支按职责前缀命名：`feat/<topic>`（新功能/里程碑）、`fix/<topic>`（缺陷修复）、`docs/<topic>`（设定与文档更新）、`refactor/<topic>`（重构）、`assets/<topic>`（美术资源入库）。
2. **提交信息规范（Conventional Commits）**：
   - 格式：`<type>(<scope>): <简明中文或英文摘要>`；
   - 常用 `type`：`feat`、`fix`、`docs`、`refactor`、`test`、`chore`、`assets`；
   - 常用 `scope`：`shared`、`server`、`client`、`assets`、`docs`、`m0`~`m6`、`deps`；
   - 若由 AI Agent 协助提交，提交信息末尾须空一行附带协作声明：
     ```text
     Co-authored-by: Antigravity <antigravity@google.com>
     ```
3. **禁止入库与体积红线**：
   - 严禁提交 `node_modules/`、`dist/`、`.env` / `.env.*`、`apps/server/data/`、`*.db` / `*.db-wal` / `*.db-shm` 与 `.DS_Store`；
   - 提交新美术资产前，确认源文件在 `assets/`、压缩运行时产物在 `apps/client/public/assets/` 且体积符合 `docs/tech-architecture.md` 第 9.4 节上限预算。
4. **提交前门槛与安全操作铁律**：
   - **代码类提交前**必须先执行 `pnpm build:shared && pnpm typecheck && pnpm test && pnpm build` 且全部通过；
   - **禁止**在未明确确认的情况下执行 `git push --force`、`git reset --hard` 或修改远端已推送历史；每次提交保持单一职责、粒度清晰（如按里程碑 `M0`/`M1` 或独立特性提交）。

