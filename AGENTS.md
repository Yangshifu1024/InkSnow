# 《墨雪江湖（InkSnow）》工程协作与开发规范

本文件为仓库内所有代码贡献者与 AI Agent 的最高工程指引，反映 M0 里程碑落地后的实际技术栈、目录边界与不可违背的业务/性能铁律。

---

## 1. 项目定位与命名红线

- **项目名称**：《墨雪江湖（InkSnow）》——阳光青野、桃花酒肆、少年豪气、轻松幽默的 Q 版武侠 3D 网页 MMORPG。
- **包命名空间**：全工作区统一使用 `@inksnow/*`（`@inksnow/shared`、`@inksnow/server`、`@inksnow/client`）。
- **严格禁用词**：代码、配表、UI、测试与日常文档中**严禁使用**暗黑血腥、末世废土或修真术语，坚持明快阳光的武侠风格。
- **全字完整拼音 ID 规则**：重刀技能、气功、绝世词缀与新增标识符必须与中文名称 1:1 全拼对应（如 `blade_duanshan_zhongpi`、`bl_liba_qianjun`、`kuanglan_juanxue`），禁止缩写黑话。

---

## 2. 设计真值源（修改玩法/数值前必读）

任何新增功能、配表修改或 UI 文案调整，必须先核对 `docs/` 已定稿文档，严禁凭记忆修改数值：

| 文档 | 真值范围 |
| :--- | --- |
| [docs/mvp-spec.md](./docs/mvp-spec.md) | **MVP 施工总纲**：`01 青墨镇` + `02 桃溪古道` + 重刀百级完整功能、任务线 `Q1–Q10`/`T1–T5`/`B1`、PK/组队/拆解重铸、`M0–M6` 里程碑 |
| [docs/tech-architecture.md](./docs/tech-architecture.md) | **全栈技术架构**：Three.js（`WebGPURenderer` 优先 / `WebGLRenderer` 降级）+ R3F + Drei + Rapier + Howler.js + React/Zustand、Colyseus `20Hz/15Hz` + 网格 AOI、SQLite WAL + Drizzle、账号认证、部署及资产规范 |
| [docs/progression.md](./docs/progression.md) | `Lv.100` 封顶曲线、`10/20/40/60/80` 卡级、`1/2/3/4/5/6` 气功点、`Δ>10` 零奖励、死亡扣 `1%` 经验、线性巅峰星盘 |
| [docs/world-roster-and-spawns.md](./docs/world-roster-and-spawns.md) | NPC 精确坐标与怪物分片刷怪表（青墨镇 `8` NPC / `159` 怪；桃溪古道 `5` NPC / `118` 怪） |
| [docs/sect-skills.md](./docs/sect-skills.md) | 全 6 门派 7 键技能数值、双盟光效色系（青云晴雪蓝 vs 赤霄墨焰红）、PVP `0.45×` 系数与 `72` 项气功 |
| [docs/sect-equipment.md](./docs/sect-equipment.md) | 精简 `6` 槽全百级兵器/衣甲/护腕/战靴/护心玉/披风数值、`24` 条绝世词缀与披风染坊配色 |
| [docs/forging-and-enhancement.md](./docs/forging-and-enhancement.md) | `+1~+15` 淬锋概率/材料、永不碎装、`100` 祝福保底、`0` 碎银全阶段免费无损继承、`7` 阶神兵流光 |
| [docs/tripo-model-prompts-and-pipeline.md](./docs/tripo-model-prompts-and-pipeline.md) | **3D 角色/兵器/披风与 Mixamo 动作流水线标准**：4.5 头身垫图比例标尺、Tripo HD v3.5 2K + Mixamo 53 骨参数、纯外部动作 JSON 与朝向自动对齐铁律 |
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
├── apps/client/           # @inksnow/client: Vite 6 + Three.js (WebGPU 优先/WebGL 降级) + R3F + Drei + Rapier + GSAP + Howler.js + React 19 + Zustand 5 + Tailwind v4
│   ├── public/            # 下游运行时压缩资源 (assets/ 模型/动作 JSON/音效 + draco/ 解码器)
│   └── src/
│       ├── audio/         # AudioEngine (Howler.js + WAV 合成音色/BGM 管理)
│       ├── game/          # WorldCanvas + ZoneSceneBuilder + ZonePhysicsWorld + EntityVisualAdapter + VfxPipeline + ScenePostProcessing
│       ├── net/           # apiClient + colyseusClient
│       ├── state/         # hudStore (Zustand 低频 HUD 状态)
│       └── ui/            # React 19 + Tailwind 游戏面板、登录界面与 CharacterPreviewCanvas
├── assets/                # 上游制作源文件库 (2D 概念图、静模、Mixamo 绑骨/动作 FBX，绝不进构建)
└── scripts/               # import-mixamo-anim.mjs、optimize-glb.mjs、check-assets.mjs 等离线资产管线脚本
```

---

## 4. 关键工程约束与避坑铁律

1. **60fps 渲染与 React 状态严格解耦**：
   - R3F `useFrame` 渲染循环（`apps/client/src/game/`）不得高频触发 React/Zustand 状态更新；坐标、朝向、插值、`THREE.AnimationMixer` 骨骼动画、粒子与 `GSAP` 缓动必须直接操作 Three.js `Object3D` 与本地 `Map`，**禁止以 60fps 写入 Zustand / React State**；HUD 展示坐标等数据必须按 `≤10Hz` 节流同步。
2. **glTF 右手坐标系与双后端渲染约定**：
   - Three.js 原生采用标准 glTF 右手坐标系（`+Z` 朝前）；`rendererFactory.ts` 优先创建 `WebGPURenderer`（搭配 TSL `RenderPipeline` + `BloomNode`）并在浏览器不支持 WebGPU 时自动降级至 `WebGLRenderer`（搭配 `@react-three/postprocessing` `EffectComposer` + `Bloom` + `ToneMapping`），确保 `blade.glb` 与 Mixamo 动作 JSON 手性及色彩管线一致。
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

## 6. 美术资产存放与命名规范

- **源/产彻底分离**：
  - 上游源文件放 `assets/`（按角色/实体聚合，如 `assets/characters/blade/blade_mixamo_rig.fbx`、`assets/animations/mixamo/blade_slash_01_outward.fbx`），绝不进入前端构建；
  - 运行时压缩资源放 `apps/client/public/assets/`（`models/`、`anims/`、`audio/`），未引用的文件严禁留存在 `public/` 下。
- **1:1 业务 ID 命名（全小写 `snake_case`，禁用空格与中文）**：
  - 主角：`models/characters/<sect>.glb`
  - 兵器：`models/weapons/<sect>/<itemId>.glb`
  - 怪物：`models/monsters/<monsterId>.glb`
  - NPC：`models/npcs/<npcId>.glb`
  - 动画：`anims/humanoid/shared/*.json` 与 `anims/humanoid/<sect>/*.json`

### 多门派角色与兵器制作强制标准（重刀实战定版，后续门派必须遵守）

1. **Low-Poly 风格、握拳 T-Pose 与头身比例标尺铁律**：
   - 全项目角色、兵器、披风、NPC 与怪物统一采用 **Low-Poly 平直着色（Flat Shading）几何切面风格**（干净明快纯色块、无写实噪点、无卡通黑线描边）；全人形角色标准正面水平 T-Pose 统一为**双手空手自然握拳**。
   - 全门派统一以已定版的 `blade_male_t4_righteous.glb` 与 `blade_male_t0.glb` 为 4.5 头身黄金比例标尺（归一化网格 `Y ∈ [-1, 1]` 下：`hipsY ≈ 0.385–0.412`、`neckY ≈ 0.600–0.604`、`headTopY ≈ 0.732–0.736`、`approxHeadRatio ≈ 5.54–5.57`）。
   - **严禁脱离垫图裸跑文生 3D**：制作新门派或新性别 `t0–t5` 时，必须先以标尺渲染/展示图为垫图参考（Reference）生成纯白底、Low-Poly 握拳、标准水平 T-Pose 的 2D 正面立绘，目视与比例核验无大头短腿漂移后，再走 Tripo **Image to 3D**。
2. **Tripo Studio MCP 固定参数**：
   - 统一使用 **HD `v3.5`**（`model_family: "hd"`、`model_version: "v3.5-20261108"`、`texture_quality: "standard"`、`pbr: true`、`delight: true`），角色 `face_limit: 14000`，独立兵器/披风 `face_limit: 2500`；
   - 角色绑骨统一调用 `tripo_rig_model(topology: "biped", spec: "mixamo")`（标准 53 骨 `mixamorig:*`，**严禁将任何动作内嵌进 `.glb`**）；导出统一 `format: "glb", texture_size: 2048`。
3. **`gltf-transform` 压包防剥骨铁律（`--prune false`）**：
   - 角色压包必须携带 `--prune false`（`npx @gltf-transform/cli optimize <raw.glb> <out.glb> --compress meshopt --texture-compress webp --texture-size 2048 --prune false`），防止无内嵌动画的静态绑骨 GLB 被误剪末端骨骼；
   - 仅当角色压包体积超过 `1.5 MB`（`1,572,864` 字节）时才降级为 `--texture-size 1024`；独立兵器统一 `--texture-size 1024`（预算 `≤ 500 KB`）。
4. **100% 纯外部动作 JSON 与实战校正参数**：
   - 全门派共用 `apps/client/public/assets/anims/humanoid/shared/` 下的 7 个基础动作（`idle`、`walk`、`run`、`sit`、`fall`、`dance_male`、`dance_female`），后续新门派**无需重复导出基础动作**，仅需以 `assets/animations/mixamo/mixamo_ref_tpose.fbx` 为 `--ref` 导出门派专属攻击动作（`anims/humanoid/<sect>/slash_01..03.json`）；
   - 如需重导基础动作，必须保留实战校正参数：`idle` 加 `--upright-deg 16`（防低头含胸）、`walk` 与 `run` 加 `--align-legs`（防背后鸭子腿外撇）、超长动作（如 `sit`）使用 `--fps 20` 控制单文件 `< 512 KB`。
5. **骨骼朝向（`+X` vs `+Z`）与 `mixamorig:` 冒号自动兼容**：
   - Tripo MCP 导出的 Mixamo 角色原始面向 `+X`（`LeftHand.z < 0`、`RightHand.z > 0`），网页或 Blender 手工导出可能面向 `+Z`，且 Three.js `GLTFLoader` 会自动剥离骨骼名中的 `:` 冒号；
   - **严禁按文件名硬编码朝向分支**，统一通过运行时 `BladeAnimLoader.resolveHumanoidFacingYaw` 与离线脚本 `detectWrapperYawToPlusZ` 自动对齐至 `+Z`，骨骼查找统一忽略 `:`。
6. **兵器几何原点与双态持握校验**：
   - 独立兵器绝不绑骨，握柄中心必须置于 `(0, 0, 0)`、刃尖/枪尖朝正上方 `+Y`；入库后须同时验证 `idle` 与 `walk` 状态下的右手挂载角（如重刀 Mixamo 右手校准为旋转 `(0, 35°, -90°)`、缩放 `0.72`），确保行走时兵器朝正前方而非斜偏。
7. **MCP S3 上传/下载与双档同屏验收门槛**：
   - 向 Tripo 预签名 S3 `upload_url` 上传参考图必须使用 Node `fetch(url, { method: 'PUT', headers, body })`（Windows `curl.exe --upload-file` 会因额外请求头返回 `403`），下载禁传 `--http2`，且**严禁在终端输出或回复中打印带签名 URL**；
   - 每批新模型入库后必须跑通 `pnpm check:assets`，并在创角 3D 展示台对比 `0转初入` 与 `4转` 的正面朝向、头身比例与持武姿态。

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

