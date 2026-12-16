# 《墨雪江湖（InkSnow）》技术架构说明书

> **状态**：**已定稿 · 技术架构总纲**  
> **目标规模**：单台云服务器公网运行（**`50–300` 人同时在线**），本地开发零外部服务一键启动，生产单镜像 Docker + Caddy 自动 HTTPS/WSS 部署。  
> **核心底座**：**Three.js（WebGPURenderer 优先 / WebGLRenderer 降级）+ React Three Fiber / Drei + Rapier + AnimationMixer & GSAP + Howler.js + React 19 / Zustand / Tailwind CSS**（前端）+ **Colyseus 0.16 + Express REST**（后端）+ **SQLite (WAL) + Drizzle ORM**（持久化）+ **100% TypeScript `@inksnow/shared`**（全栈共享公式与协议）。

---

## 1. 技术栈选型总览与系统架构图

### 1.1 核心选型矩阵

| 层级 | 选型方案 | 版本基线 | 选型依据与职责 |
| :--- | :--- | :---: | :--- |
| **构建工具与语言** | `pnpm` Monorepo + `Vite 6` + `TypeScript` | `pnpm 9+` / `TS 5.7+` | 极速热更新、现代打包、`@inksnow/*` 全栈类型安全，前后端零重复公式 |
| **3D 渲染与场景框架** | **Three.js (`WebGPURenderer` 优先) + React Three Fiber + Drei** | `three ^0.186` / `R3F ^9.8` / `Drei ^10.7` | 浏览器支持 WebGPU 时优先启用 `WebGPURenderer`，否则平滑降级 `WebGLRenderer`；R3F 声明式组件 + Drei `OrbitControls` |
| **物理碰撞与后处理** | **Rapier (`@react-three/rapier`) + `@react-three/postprocessing` / TSL Bloom** | `Rapier ^2.2` / `Postprocessing ^3.2` | 高性能 WASM `KinematicCharacterController` 墙体滑动阻挡；WebGL 走 `EffectComposer + Bloom + ToneMapping(ACES_FILMIC)`，WebGPU 走原生 `RenderPipeline + bloom` |
| **动画、音频与资产** | **Three.js `AnimationMixer` + GSAP + Howler.js + `gltf-transform` (Draco/Meshopt)** | `GSAP ^3.15` / `Howler ^2.2` / `gltf-transform ^4.5` | 外部 JSON 骨骼动画交叉淡入淡出 + GSAP 刀光/镜头插值；Howler.js 统一 BGM/SFX；Meshopt/Draco 运行时压缩加载 |
| **UI 与状态管理** | **React 19 + Zustand + Tailwind CSS** | `React 19` / `Zustand 5` | 复杂网游 UI（百炼 4 页签、6 槽词条对比、12 气功、组队/PK 状态）高效开发，与 60fps 渲染循环严格隔离 |
| **多人游戏后端** | **Colyseus**（`colyseus` + `@colyseus/schema`） | `^0.16` | 权威房间仿真（`ZoneRoom`）、二进制增量同步、`StateView` 视野裁剪、断线重连与 `/colyseus` Monitor 运维面板 |
| **HTTP / 认证** | **Express + Node.js `crypto.scrypt` + `jsonwebtoken`** | `Node 22 LTS` | 账号注册/登录、多角色槽位管理、健康检查 `/api/health`、生产环境托管客户端静态资源 |
| **数据库与 ORM** | **SQLite (`better-sqlite3`, WAL 模式) + Drizzle ORM** | `SQLite 3` / `Drizzle` | 单文件零运维、支持 ACID 事务防并发刷装、预留 Repository 接口以便未来无痛迁 PostgreSQL |
| **测试框架** | **Vitest + `@colyseus/testing`** | `^3.2` | 共享公式与客户端渲染/动画/音频单元测试 + 内存 SQLite 服务端全流程多客户端集成测试 |
| **生产部署** | **Docker 单镜像 + Caddy 2** | `Docker Compose` | Node 22 进程托管 Colyseus + SPA 静态包，Caddy 自动签发 Let's Encrypt 证书提供 HTTPS/WSS |

### 1.2 系统运行时架构图

```mermaid
flowchart LR
  User["玩家浏览器"] --> Caddy["Caddy 2 (HTTPS / WSS 反向代理)"]
  Caddy --> HTTP["Express HTTP & 静态资源托管"]
  Caddy --> WS["Colyseus WebSocket 网关"]

  subgraph ClientApp["浏览器客户端 (Three.js WebGPU/WebGL + R3F + React)"]
    R3F["WorldCanvas (R3F + Three.js 60fps 场景/插值/流光 + Postprocessing)"]
    Rapier["Rapier 3D 运动学角色碰撞 & Shared 地形高度"]
    Store["Zustand 低频 HUD Store"]
    UI["React 19 + Tailwind 游戏界面"]
    R3F <--> Rapier
    Store --> UI
  end

  subgraph ServerApp["游戏服务端进程 (Node.js 22 + Colyseus)"]
    Auth["JWT 认证 & 4角色槽位 REST API"]
    Reg["SessionRegistry (防顶号) & PartyManager"]
    Room1["ZoneRoom: starter_village (20Hz 仿真)"]
    Room2["ZoneRoom: taoxi_road (20Hz 仿真)"]
    AOI["40m 网格空间哈希 + StateView (120m 视野)"]
    Room1 <--> AOI
    Room2 <--> AOI
    Room1 <--> Reg
    Room2 <--> Reg
  end

  subgraph Persistence["持久化与运维"]
    DB["SQLite WAL + Drizzle ORM"]
    Mon["Colyseus Monitor (/colyseus)"]
    Backup["每日在线备份脚本"]
  end

  WS <--> Room1
  WS <--> Room2
  HTTP <--> Auth
  Auth --> DB
  Room1 --> DB
  Room2 --> DB
  ServerApp --> Mon
  DB --> Backup
```

---

## 2. Monorepo 工程目录结构（`@inksnow/*`）

按领域清晰拆分为以下 Monorepo 模块结构：

```text
InkSnow/
├── package.json                       # 根脚本: pnpm dev / build / typecheck / test / db:migrate
├── pnpm-workspace.yaml
├── Dockerfile                         # 多阶段单镜像构建 (Node 22 + better-sqlite3 原生编译)
├── docker-compose.yml                 # inksnow 服务 + caddy 反向代理 + 数据卷挂载
├── Caddyfile                          # 自动 HTTPS 与 WSS /ws 转发规则
├── packages/
│   └── shared/                        # @inksnow/shared (前后端 100% 共享)
│       └── src/
│           ├── types.ts               # 核心枚举与接口 (Faction, ItemInstance, Affix, Party, MapConfig)
│           ├── protocol.ts            # REST DTO 与 Colyseus 客户端/服务端消息类型契约
│           ├── constants/             # 地图/NPC/怪物/技能/气功/装备/任务/强化词条静态表
│           ├── formulas.ts            # 六段经验曲线、战斗/PVP伤害、强化/拆解/重铸公式
│           ├── collision.ts           # 2D 圆形/AABB 障碍裁剪 + getTerrainHeight 地形高度函数
│           └── index.ts
├── apps/
│   ├── server/                        # @inksnow/server (Node 22 + Colyseus + Express + Drizzle)
│   │   ├── drizzle/                   # SQLite 迁移 SQL 文件
│   │   └── src/
│   │       ├── index.ts               # 启动入口: Express + Colyseus Server + Monitor + 优雅关服
│   │       ├── config.ts              # 环境变量校验 (PORT / JWT_SECRET / ENABLE_GM_COMMANDS 等)
│   │       ├── db/
│   │       │   ├── client.ts          # better-sqlite3 初始化 (WAL/PRAGMA) + Drizzle 实例
│   │       │   ├── schema.ts          # accounts / characters / character_items / quests / audit_logs
│   │       │   └── repository.ts      # 持久化仓库抽象与 DirtyFlushScheduler (30s 批量落盘)
│   │       ├── auth/
│   │       │   ├── password.ts        # scrypt 随机盐哈希与常量时间比对
│   │       │   ├── jwt.ts             # JWT 签发与校验
│   │       │   └── routes.ts          # /api/auth/register, /login, /api/characters CRUD
│   │       ├── services/
│   │       │   ├── sessionRegistry.ts # 在线会话登记与同账号顶号强制下线/先存盘机制
│   │       │   ├── partyManager.ts    # 跨房间 2–6 人组队管理、邀请与队友状态同步
│   │       │   └── chatBus.ts         # 世界 / 队伍 / 系统频道与 /gm 指令拦截器
│   │       ├── schema/
│   │       │   └── ZoneState.ts       # @colyseus/schema 定义 (ZoneState/Player/Monster/Loot)
│   │       ├── rooms/
│   │       │   └── ZoneRoom.ts        # 20Hz 权威仿真循环 + 15Hz 同步 + StateView AOI 裁剪
│   │       └── systems/               # 领域子系统 (纯函数/可单测服务)
│   │           ├── SpatialGrid.ts     # 40m 网格空间哈希与 120m 范围检索
│   │           ├── CombatSystem.ts    # 重刀 8 招式、12 气功效果、怒气、PVP 0.45x 与 1% 死亡扣经验
│   │           ├── MonsterAISystem.ts # 被动反击 vs 渐进主动、脱战回血、动态刷新
│   │           ├── ProgressionSystem.ts # 严格卡级、1/2/3/4/5/6 气功点、巅峰星盘与免费洗点
│   │           ├── ForgeSystem.ts     # +1~+15 淬锋、护符、祝福保底、0 碎银无损继承、拆解与单条重铸
│   │           ├── QuestSystem.ts     # Q1–Q10、T1–T5 五段转职、B1 无限循环悬赏
│   │           ├── PkSystem.ts        # 双向开红正邪敌对判定矩阵与 600s 冷却控制
│   │           ├── LootSystem.ts      # 最高伤害归属 + 30s 保护 + Boss 3% 赏格箱
│   │           └── GmCommandSystem.ts # /gm level / transfer / paragon / item / enhance / tp
│   └── client/                        # @inksnow/client (Vite 6 + Three.js WebGPU/WebGL + R3F + Rapier + React 19)
│       └── src/
│           ├── audio/
│           │   └── AudioEngine.ts     # Howler.js + WAV 五声音阶/战斗打击音效与 BGM 管理
│           ├── net/
│           │   ├── apiClient.ts       # 登录/注册/创角/选角 HTTP 请求封装
│           │   └── colyseusClient.ts  # 房间连接、重连、协议收发与消息桥接
│           ├── state/
│           │   └── hudStore.ts        # Zustand 低频 HUD 状态 (血蓝/冷却/背包/任务/队伍/PK)
│           ├── game/                  # Three.js + R3F + Drei + Rapier + GSAP 3D 表现层
│           │   ├── WorldCanvas.tsx    # R3F <Canvas> + WebGPU/WebGL 自适应渲染 + 输入与 60fps useFrame 主循环
│           │   ├── rendererFactory.ts # WebGPURenderer 优先 / WebGLRenderer 自动降级工厂
│           │   ├── gltfLoader.ts      # glTF 加载缓存 (Meshopt + Draco) 与骨架克隆/安全释放工具
│           │   ├── ScenePostProcessing.tsx # 双后端后处理 (WebGL EffectComposer+Bloom / WebGPU TSL RenderPipeline)
│           │   ├── ZonePhysicsWorld.tsx # @react-three/rapier 物理世界与 KinematicCharacterController
│           │   ├── ZoneSceneBuilder.ts # 01 青墨镇 (640×640) & 02 桃溪古道 (480×480) 程序化与 GLB 场景搭建
│           │   ├── EntityVisualAdapter.ts # 实体 3D 表现、AnimationMixer 动画混合、兵器/披风挂点与流光
│           │   ├── BladeAnimLoader.ts # 外部 Mixamo JSON 动作解析、防鸭步对齐与朝向自动校准
│           │   └── VfxPipeline.ts     # Three.js 几何 + GSAP 刀光/脉冲特效与 HTML 伤害飘字
│           └── ui/                    # React 19 + Tailwind CSS 界面层
│               ├── AuthScreen.tsx     # 登录/注册 + 4 角色槽位选择与创建
│               ├── GameHud.tsx        # 头像/血蓝怒/7键技能栏/PK开关与倒计时/经验巅峰条/小地图
│               ├── components/CharacterPreviewCanvas.tsx # R3F + Drei OrbitControls + GSAP 创角展示台
│               ├── modals/            # 背包6槽对比 / 12气功 / 百炼4页签 / 染坊 / 任务 / 组队 / 巅峰 / 舆图
│               └── ChatAndGmBar.tsx   # 世界/队伍聊天框与 /gm 测试命令输入
```

---

## 3. 服务端核心架构（Colyseus `ZoneRoom` + 领域子系统）

### 3.1 `ZoneRoom` 生命周期与双频调度循环

每张独立地图（`starter_village`、`taoxi_road`）对应一个独立的 Colyseus 房间实例（`roomId = mapId`）：

- **20Hz 权威仿真循环（每 `50ms` 一次 `simulationTick`）**：
  1. 消费玩家在本帧提交的移动输入包，按「角色当前移速 × `dt` + 宽容度 `15%`」校验位移并执行 `clampToMapAndObstacles` 与地形高度贴合，更新 `SpatialGrid` 位置；
  2. 执行 `CombatSystem`（普攻、技能 CD/耗蓝/射程/范围判定、怒气叠加、BUFF 到期）与 `MonsterAISystem`（寻敌/脱战/反击/复活）；
  3. 执行 `LootSystem`（`30s` 保护到期转公共、`90s` 过期清理）与安全区 PK 冷却状态检查；
  4. 将本帧产生的伤害飘字、受击特效等瞬时事件打包为轻量 `combat_events` 消息，仅向事件周围 `120m` 范围内的玩家推送。
- **15Hz 二进制状态同步（`patchRate = 66ms`）**：
  - Colyseus `@colyseus/schema` 自动收集脏字段并生成紧凑二进制差分包推送给客户端。
- **低频 AOI 视野刷新（每 `200ms` 执行一次）**：
  - 遍历房间内玩家，通过 `SpatialGrid.queryRadius(player.x, player.z, 120)` 计算新进入和离开 `120m` 视野的玩家、怪物与掉落物 ID 集合，增量调用 `client.view.add(entity)` 与 `client.view.remove(entity)`，从根源上保证单服 `300` 人同图时每个客户端仅接收视野内的增量数据。

### 3.2 `@colyseus/schema` 状态建模规范

| Schema 类 | 同步范围 (`@view()`) | 字段分类 |
| :--- | :--- | :--- |
| `ZoneState` | 全局房间可见 | `mapId`、服务端时间戳、公共怪物/玩家/掉落容器（带 `@view()` 过滤） |
| `PlayerSchema` | `120m` 视野可见 | `id`、`name`、`level`、`paragonLevel`、`faction`、`jobTier`、`x`、`z`、`yaw`、`hp`、`maxHp`、`pkMode`、`cloakId`、`cloakDye`、`weaponEnhance`、`isMountedQinggong`、`rageActive`、`partyId` |
| `MonsterSchema` | `120m` 视野可见 | `id`、`templateId`、`x`、`z`、`yaw`、`hp`、`maxHp`、`state`（待机/巡逻/追击/攻击/回位/死亡）、`targetId` |
| `LootSchema` | `120m` 视野可见 | `id`、`itemId`、`rarity`、`x`、`z`、`isPublic`、`ownerIds`、`protectUntil` |
| **私有全量状态** | 仅通过 `client.send('player_self', ...)` 单播 | 背包 `ItemInstance[]`、身上 `6` 槽详情、12 气功等级、巅峰潜能点、任务进度、PK 冷却时间戳（绝不放进广播 Schema，防抓包透视） |

### 3.3 进程内跨房间全局服务

- **`SessionRegistry`**：维护 `accountId -> { client, room, characterId }` 映射。玩家通过同一账号或角色在别处发起 `joinOrCreate` 时，先触发旧连接角色即时落盘并关闭旧 Socket（提示「您的账号已在其他设备登录」），随后放行新连接，杜绝双开复制物品。
- **`PartyManager`**：管理全局 `2–6` 人队伍实例。无论队友身处青墨镇还是桃溪古道，均可保持组队、聊天与查看队伍血条；仅当同地图且距离 `≤ 80m` 时触发 `CombatSystem` 经验池分成。
- **`ChatBus`**：支持世界频道、队伍频道、系统公告及 `ENABLE_GM_COMMANDS=true` 时的 `/gm` 指令解析分发。

---

## 4. 客户端核心架构（Three.js WebGPU/WebGL + R3F + Rapier + React/Zustand）

### 4.1 渲染线程与 UI 层严格解耦红线

- **性能铁律**：`Three.js` 场景与骨骼/粒子动画跑在 `WorldCanvas` 的 R3F `useFrame` 帧循环（`60fps`）中，所有角色的实时坐标 `(x, y, z)`、朝向、`THREE.AnimationMixer` 混合、GSAP 刀光/镜头动画与 `Points` 粒子全部存放在 `EntityVisualAdapter` / `VfxPipeline` 的可变本地 `Map` 引用中直接操作 Three.js `Object3D`，**绝不以 60fps 触发 React `setState` 或 Zustand 写入**。
- **节流同步至 Zustand**：仅当自身血蓝、经验、CD 倒计时、目标血条、小地图坐标（按 `10Hz` 节流）、背包/任务/百炼/组队面板状态变化时才更新 `hudStore.ts`，让 React 19 UI 始终保持极低重绘开销。

### 4.2 3D 表现、物理碰撞与双后端渲染

- **`EntityVisualAdapter` 实体接口**：统一管理玩家/NPC/怪物/掉落物的 GLB 加载（Meshopt + Draco）、程序化几何体占位、Mixamo 外部 JSON 动画混合、`YXZ` 骨骼挂点、披风染色与 `+1~+15` 强化材质流光。
- **`ZonePhysicsWorld`（Rapier）**：使用 `@react-three/rapier` 在客户端构建地形基准、地图边界墙及青墨镇建筑碰撞体，并通过 `KinematicCharacterController` 提供即时滑动阻挡。
- **`VfxPipeline` + `ScenePostProcessing`（刀光与后处理）**：
  - 使用 Three.js 几何与 GSAP 缓动驱动技能特效、脚步尘/受击火花粒子及 HTML 伤害飘字；
  - `WebGLRenderer` 下启用 `@react-three/postprocessing`（`EffectComposer` + `Bloom` + `ToneMapping`），`WebGPURenderer` 下启用原生 `RenderPipeline` + TSL `bloom`；
  - `Lv.10` 一转分宗后，青云正盟技能粒子注入晴雪银蓝（`#7dd3fc` / `#ffffff`），赤霄豪盟注入墨焰金芒（`#ff5722` / `#ffd54f`）。

### 4.3 本地移动预测与远端平滑插值

- **本地玩家预测**：WASD/方向键或点击地面寻路输入后，本地结合 `@inksnow/shared/collision.ts` 与 Rapier `KinematicCharacterController` 立即步进主角并上行输入包（最大上行频率 `20Hz`）；收到服务端权威位置校正包时：
  - 偏差 `< 0.3m`：忽略（信任本地平滑视觉）；
  - 偏差 `0.3m ~ 3.0m`：在随后 `150ms` 内按指数衰减软拉回；
  - 偏差 `> 3.0m` 或跨图/回城传送：直接瞬移同步。
- **远端玩家与怪物插值**：缓存最近状态快照并采用平滑线性插值与朝向最短角平滑，确保公网轻微抖动下远端角色移动丝滑不瞬移。

---

## 5. 账号认证、安全与防外挂基线

### 5.1 认证与多角色接口（Express REST + Colyseus `onAuth`）

| 接口 | 方法 | 鉴权 | 核心逻辑 |
| --- | :---: | :---: | --- |
| `/api/auth/register` | `POST` | 公开 | 校验用户名（`3–16` 字符）与密码强度，生成 `16` 字节随机盐并用 `crypto.scrypt` 计算哈希写入 `accounts` 表，签发 JWT |
| `/api/auth/login` | `POST` | 公开 | 校验密码哈希，签发 `7` 天有效期 JWT（包含 `accountId`、`username`） |
| `/api/characters` | `GET` | JWT | 返回该账号名下最多 **`4` 个角色摘要**（含姓名、等级、巅峰等级、正邪阵营、披风颜色） |
| `/api/characters` | `POST` | JWT | 校验槽位 `< 4`、角色名全服唯一（`2–10` 字符），按全新 Schema 初始化 `Lv.1` 重刀角色与 `wood_blade` / `cloth_robe` |
| `/api/characters/:id` | `DELETE` | JWT | 校验归属后软删除/清理对应角色（需先踢出在线状态） |
| Colyseus `onAuth` | WS | JWT + `characterId` | 校验 JWT 签名与角色归属，触发 `SessionRegistry` 顶号落盘并允许进入对应 `ZoneRoom` |

### 5.2 权威服务端防作弊基线

1. **客户端输入不可信原则**：移动坐标由服务端按最大合法移速与时间戳校验；技能冷却、耗蓝、距离、暴击、命中、`Δ>10` 无奖励红线、`PVP 0.45×` 与组队经验池全部由服务端计算。
2. **经济/锻造并发事务锁**：强化淬锋、`0` 碎银继承、装备拆解、单词条重铸、NPC 买卖全部按玩家 `characterId` 串行队列 + SQLite 事务提交，杜绝连续发包导致的“一次材料强化两次”或“并发拆解刷洗练石”。
3. **审计日志**：高价值操作（`+10` 以上强化成败、绝世装备掉落、Boss 赏格箱发放、`/gm` 指令调用）写入 `audit_logs` 便于排查异常。

---

## 6. 数据库 Schema 与持久化防丢档方案（SQLite WAL + Drizzle）

### 6.1 核心表结构设计

| 表名 | 核心字段 | 说明 |
| --- | :--- | :--- |
| `accounts` | `id (PK)`, `username (UNIQUE)`, `password_hash`, `salt`, `created_at` | 账号凭证与注册时间 |
| `characters` | `id (PK)`, `account_id (FK)`, `name (UNIQUE)`, `sect ('blade')`, `faction`, `job_tier`, `level`, `exp`, `paragon_level`, `paragon_exp`, `paragon_points`, `paragon_json`, `qigong_points`, `qigong_json`, `gold`, `map_id`, `x`, `z`, `hp`, `mp`, `rage`, `pk_mode`, `pk_enabled_at`, `cloak_dye`, `active_title`, `updated_at` | 角色核心状态、境界、星盘、气功与位置 |
| `character_items` | `uid (PK)`, `character_id (FK)`, `item_id`, `slot_type`, `equipped_slot`, `quantity`, `rarity`, `enhance_level`, `blessing`, `affixes_json`, `legendary_affix_id`, `locked_reroll_index`, `created_at` | **逐件规范化存储**装备实例与堆叠材料，直接支持强化、词条锁定、未来 MVP+1 摆摊与原子所有权转移 |
| `character_quests` | `character_id (FK)`, `quest_id`, `status`, `progress_json`, `completed_count`, `updated_at` | 主线 `Q1–Q10`、转职 `T1–T5` 与无限悬赏 `B1` 次数追踪 |
| `audit_logs` | `id (PK)`, `character_id`, `action`, `payload_json`, `created_at` | 强化/重铸/绝世产出/GM 调试操作审计记录 |

### 6.2 SQLite 生产 Pragmas 与三级防丢档机制

- **连接初始化配置**：
  - `PRAGMA journal_mode = WAL;`（读写并发不阻塞）
  - `PRAGMA synchronous = NORMAL;`（WAL 模式下兼顾性能与防崩溃安全）
  - `PRAGMA busy_timeout = 5000;`
  - `PRAGMA foreign_keys = ON;`
- **三级防丢档保护**：
  1. **高频字段 `30s` 周期落盘**：打怪经验、碎银、血蓝坐标变化在内存中标记脏位，每 `30s` 批量事务同步至 SQLite；
  2. **关键状态即时 ACID 事务落盘**：角色创建、升转职突破、穿脱装、淬锋强化、无损继承、装备拆解、单条重铸、NPC 交易、切换地图或下线/顶号时**立刻同步提交数据库事务**；
  3. **进程级优雅关服全量落盘**：捕获 `SIGTERM` / `SIGINT` 信号时，先暂停接收新连接并提示全服维护，随即对所有在线房间玩家执行全量事务落盘，再关闭 SQLite 连接退出。
- **未来平滑扩容隔离**：所有 DB 访问均收口在 `apps/server/src/db/repository.ts` 接口后面；待日后突破单服 `300–500` 人规模时，只需将 Drizzle 方言与 Repository 实现切换为 PostgreSQL + Redis 即可，上层游戏系统无需重写。

---

## 7. 部署架构、环境变量与运维监控

### 7.1 开发与生产启动方式

- **本地开发（零 Docker 一键起服）**：
  - 根工作区执行 `pnpm dev`，并发启动 `@inksnow/shared` (`tsc --watch`)、`@inksnow/server` (`tsx watch`，自动建本地 `./data/inksnow.db`) 与 `@inksnow/client` (`vite` 带 `/api` 与 `/ws` 代理)。
- **云服务器单容器部署（Docker Compose + Caddy 2）**：
  - 多阶段 `Dockerfile` 编译 `shared` → 打包 `client/dist` → 编译 `server/dist`（内含 `better-sqlite3` 原生构建），最终仅需运行单个 Node 22 容器；
  - `docker-compose.yml` 挂载宿主机 `./data:/app/data` 持久卷保护 SQLite 文件及 WAL；
  - `Caddyfile` 配置公网域名，自动签发 TLS 证书并将所有请求反代到 `inksnow:3001`（自动兼容 HTTP REST 与 WebSocket `wss://` 升级）。

### 7.2 核心环境变量清单

| 变量名 | 开发默认值 | 生产必填 | 说明 |
| --- | :---: | :---: | --- |
| `PORT` | `3001` | 可选 | HTTP + WebSocket 监听端口 |
| `DATABASE_PATH` | `./data/inksnow.db` | 建议显式挂卷 | SQLite 文件路径（集成测试传 `:memory:`） |
| `JWT_SECRET` | `dev-only-secret` | **是** | 登录 JWT 签名密钥 |
| `ENABLE_GM_COMMANDS` | `true` | **`false`** | 是否允许聊天框 `/gm` 测试指令（生产默认关闭） |
| `MONITOR_USER` / `MONITOR_PASS` | `admin` / `dev` | **是** | `/colyseus` 运维监控面板基础认证口令 |

### 7.3 备份与运维监控

- **在线安全备份**：使用 SQLite 原生 `.backup`（或 `better-sqlite3` `db.backup(destPath)` API）每日定时在不停服、不锁写的情况下生成一致性热备快照并保留最近 `7` 天。
- **监控入口**：
  - `GET /api/health`：返回运行状态、在线玩家数、各地图怪物存活数、当前 20Hz Tick 耗时均值与堆内存占用；
  - `GET /colyseus`：Colyseus 官方 Monitor 面板（受账号密码保护），实时查看房间数、人数与状态内存分布。

---

## 8. 自动化测试与性能压测验收标准

1. **共享层单元测试（Vitest）**：覆盖 `6` 段经验曲线、`Δ>10` 归零、PVP `0.45×` 伤害与暴击溢出 `1:2` 转暴伤、强化概率/祝福 `100` 保底/`0` 碎银无损继承、词条拆解与重铸计算、`40m` 网格空间检索。
2. **服务端集成测试（`@colyseus/testing` + 内存 SQLite `:memory:`）**：
   - 账号注册登录、JWT 鉴权、4 角色槽位上限与同账号顶号机制；
   - `Lv.10/20/40/60/80` 严格卡级拦截与 `T1–T5` 突破；
   - `starter_village` 100% 被动不追击 vs `taoxi_road` 花豹主动索敌、安全区脱战；
   - `120m` AOI 进出视野增删同步、组队 `2–6` 人经验池与 Boss `≥3%` 赏格箱发放；
   - PK 双向开红正邪敌对判定、10 分钟冷却与 `1%` 扣经验不掉装；
   - 淬锋 `+15` 护符、无损继承、拆解与单条锁定重铸事务一致性。
3. **公网容量压测基准**：用无头 Bot 脚本模拟 `100–300` 并发机器人连入两张地图移动打怪；要求服务端单房间 **`20Hz` Tick 平均耗时 `< 25ms`（P99 `< 45ms`）**、无内存持续增长泄漏、客户端帧率稳定在 `60fps` 上下。

---

## 9. 美术资产目录、命名与量产流水线规范

### 9.1 核心管理四铁律

1. **源/产彻底隔离**：根目录 `assets/` 为**上游制作源文件库**（2D 概念图、未绑骨静模、Mixamo 绑骨源与原始 FBX），**绝不打包进浏览器产物**；`apps/client/public/assets/` 为**下游运行时资源库**（仅放压缩后的 `.glb`、动作 `.json`、音频等），代码未引用的文件严禁放入 `public/`。
2. **全小写 `snake_case`**：严禁空格、中文或无意义模糊序号，统一采用 `<类别>_<业务ID>_<动作/部位>.<ext>`。
3. **文件名与 `@inksnow/shared` 业务 ID 1:1 对齐**：如怪物 `taoxi_chieftain` 对应 `models/monsters/taoxi_chieftain.glb`，兵器 `blade_wp_lv10` 对应 `models/weapons/blade/blade_wp_lv10.glb`，NPC `shen_qingya` 对应 `models/npcs/shen_qingya.glb`。代码按 ID 拼接路径加载，有模型即渲染 GLB，未就绪则由 `EntityVisualAdapter` 自动降级为程序化占位。
4. **动画按骨骼类型独立共享**：人形通用动作（待机、跑动、轻功、打坐、受击、倒地）放在 `anims/humanoid/shared/` 供全门派与人形 NPC/山贼共用；门派专属招式放在 `anims/humanoid/<sect>/`。

### 9.2 标准双目录结构

```text
InkSnow/
├── assets/                                  # 【上游源文件库：按角色/实体聚合，不进构建包】
│   ├── characters/
│   │   └── blade/
│   │       ├── concept.png                  # 2D 概念设定图（锁画风用）
│   │       ├── blade_static.glb             # 未绑骨历史静模归档
│   │       └── blade_mixamo_rig.fbx         # 刀客专属 Mixamo 绑骨参考源
│   ├── monsters/
│   │   └── <monster_id>/                    # 各怪物 concept / raw_glb / rig_fbx
│   ├── weapons/
│   │   └── blade/                           # 刀客兵器源文件
│   └── animations/
│       └── mixamo/                          # Mixamo 无皮肤动作 FBX
│           ├── blade_slash_01_outward.fbx
│           ├── blade_slash_02_chop.fbx
│           └── blade_slash_03_diagonal.fbx
│
└── apps/client/public/assets/               # 【下游运行时目录：仅放压缩成品，随 Vite 构建发布】
    ├── models/
    │   ├── characters/
    │   │   └── blade.glb                    # 带骨骼 + 基础动画集的可运行刀客模型
    │   ├── weapons/
    │   │   └── blade/                       # 与 itemId 同名: wood_blade.glb / blade_wp_lv10.glb ...
    │   ├── cloaks/                          # 披风背饰: cloak_base.glb
    │   ├── npcs/                            # 与 npcId 同名: shen_qingya.glb / zhou_butou.glb ...
    │   ├── monsters/                        # 与 monsterId 同名: mad_bull.glb / taoxi_chieftain.glb ...
    │   └── env/                             # common/（ThinInstances 合批复用树石）+ starter_village/ + taoxi_road/
    ├── anims/
    │   └── humanoid/
    │       ├── shared/                      # 全人形共享: qinggong.json / sit.json ...
    │       └── blade/
    │           ├── slash_01.json
    │           ├── slash_02.json
    │           └── slash_03.json
    └── audio/                               # bgm/、sfx/
```

### 9.3 当前已入库美术资产清单（`9` 项）

| 资产路径 | 分类 | 用途说明 |
| :--- | :---: | :--- |
| `assets/characters/blade/blade_mixamo_rig.fbx` | 上游源文件 | 刀客专属 Mixamo 骨骼参考源（用于动作重定向） |
| `assets/characters/blade/blade_static.glb` | 上游源文件 | 刀客静态模型备份 |
| `assets/animations/mixamo/blade_slash_01_outward.fbx` | 上游源文件 | Mixamo 原始动作：第一式寒锋横扫 |
| `assets/animations/mixamo/blade_slash_02_chop.fbx` | 上游源文件 | Mixamo 原始动作：第二式断浪重劈 |
| `assets/animations/mixamo/blade_slash_03_diagonal.fbx` | 上游源文件 | Mixamo 原始动作：第三式斜雪破风 |
| `apps/client/public/assets/models/characters/blade.glb` | 运行时产物 | 压缩后带骨骼与基础动画集的可运行刀客模型 |
| `apps/client/public/assets/anims/humanoid/blade/slash_01.json` | 运行时产物 | 重定向动作 JSON：第一式横扫 |
| `apps/client/public/assets/anims/humanoid/blade/slash_02.json` | 运行时产物 | 重定向动作 JSON：第二式重劈 |
| `apps/client/public/assets/anims/humanoid/blade/slash_03.json` | 运行时产物 | 重定向动作 JSON：第三式斜劈 |

### 9.4 现有资产复用与后续量产管线

1. **MVP 直接复用现有刀客资产**：
   - Three.js 原生遵循 glTF 右手坐标系（`+Z` 朝前），通过 `GLTFLoader`（Meshopt + Draco 解码）加载 `blade_male_t0.glb` 等角色素体及 `slash_01..03.json`、`idle/walk/run/sit/fall/dance_*.json` 外部动作，经 `BladeAnimLoader.resolveHumanoidFacingYaw` 自动对齐朝向与 `YXZ` 挂点。
   - 全工作区统一共用单版本 `three`，搭配 `scripts/import-mixamo-anim.mjs`（补充 `--target` / `--ref` 参数支持任意门派骨骼）将免费 Mixamo 动作离线重定向为游戏 JSON，并使用 `scripts/optimize-glb.mjs`（`pnpm optimize:glb`）基于 `gltf-transform + Meshopt + Draco` 离线压缩资产。
2. **后续量产标准流水线**：
   - **2D 锁画风**（`image-generator` 固定「严格 4.5 头身 Q 版明快武侠、纯白底、标准 T-Pose、空手」设定图）→ **Tripo 3D 生成/减面/绑骨**（`tripo_multiview_to_model` / `tripo_smart_low_poly_model` / `tripo_rig_model`）→ **Mixamo / Tripo 动作复用** → **`gltf-transform` 离线压包**（Meshopt 几何压缩 + WebP 贴图 + 脚底归 `y=0` + 朝向 `+Z`）。
3. **浏览器百人同屏性能预算**：

| 资产类型 | 三角面预算 | 贴图分辨率 | 压缩后单文件上限 |
| :--- | :---: | :---: | :---: |
| **门派主角（空手素体）** | `8k – 15k` | `1024×1024` | `≤ 1.5 MB` |
| **人形 NPC / 人形怪** | `4k – 8k` | `512×512` | `≤ 800 KB` |
| **野外小怪 / 区域首领** | 小怪 `4k–6k` / Boss `10k–15k` | `512–1024` | `≤ 1.2 MB` |
| **独立兵器 / 披风 / 建筑单件** | 兵器 `1k–3k` / 建筑 `3k–8k` | `512×512` | `≤ 500 KB` |

---

## 延伸阅读

- **首版 MVP 功能与工程里程碑** → [mvp-spec.md](./mvp-spec.md)
- **文档中心总览** → [README.md](./README.md)
