# 《墨雪江湖（InkSnow）》MVP 之后续开发里程碑与任务拆解蓝图

> **前置基线**：首版 MVP（`M0–M6` + 实机动画/贴图/根位移/点怪普攻/范围与挂机全拾修复）已于 `main` 分支通过全栈验证与实机浏览器验收。
> **推进原则**：按本清单 **P1 → P6 逐里程碑自主推进**；每个子里程碑（或独立阶段）完成后必须完整跑通 `pnpm build:shared && pnpm typecheck && pnpm test && pnpm build` + 实机验证，确认零报错且未污染 `apps/server/data/` 后，**按里程碑粒度独立 `commit` 并推送 `origin main`**。

---

## 1. 总体演进蓝图与里程碑依赖图

```mermaid
flowchart LR
    MVP["MVP 已完成 (M0-M6 + 实机修复)"] --> P1["P1 · 经济交易与手感体验 (MVP+1)"]
    P1 --> P2["P2 · 其余五大门派全栈实装"]
    P1 --> P4["P4 · 3D 美术资产量产与替换"]
    P2 --> P3["P3 · 03-10 号大域与无极雪境"]
    P4 --> P3
    P3 --> P5["P5 · 帮派社交与长线生态"]
    P3 --> P6["P6 · 容器部署、安全加固与百人压测"]
    P5 --> P6
```

### 里程碑总览表

| 阶段 | 代号 | 核心目标 | 建议提交分支/粒度 |
| :---: | --- | --- | --- |
| **P1** | `MVP+1` | 主城摆摊交易、国风音效反馈、HUD/小地图体验打磨、真兵器/披风挂点底座 | `P1-1`~`P1-4` 可按子项或整阶段提交推送 |
| **P2** | `Phase 2A` | 流云阁/破阵营/杏林谷/追星楼/听风堂全百级技能、气功、装备与战斗机制实装 | `P2-1`→`P2-2`→`P2-3`→`P2-4` 逐项提交推送 |
| **P3** | `Phase 2B` | 开放 `03–10` 八大野外疆域（`Lv.21–100`）与 `paragon_realm` 无极雪境 | 按地图批次 `P3-1`/`P3-2`/`P3-3`/`P3-4`/`P3-5` 提交 |
| **P4** | `Art Pipeline` | `scripts/check-assets.mjs` 离线质检 + 两图/六门派外部 GLB 与动作替换 | 按 `P4-1`~`P4-4` 逐步替换并提交 |
| **P5** | `Social & Endgame` | 好友私聊、帮派（门庭）、全服排行榜、称号图鉴与离线邮件回款 | 按 `P5-1`~`P5-4` 逐模块提交 |
| **P6** | `Production & Ops` | Docker/Caddy 一键部署、SQLite 热备、防外挂限流与 `100–300` Bot 压测 | `P6-1`~`P6-4` 逐项验证后提交 |

---

## 2. 逐阶段详细任务拆解

### P1（MVP+1）：经济交易与手感体验打磨

> 目标：在两张新手图与重刀框架上率先补齐玩家摆摊流通闭环、视听打击反馈与常见交互细节。

| 任务 ID | 模块与涉及路径 | 具体施工内容 | 前置依赖 | 验收标准 |
| :---: | --- | --- | :---: | --- |
| **`P1-1`** | **青墨镇个人摆摊交易街**<br>`packages/shared/src/`<br>`apps/server/src/rooms/ZoneRoom.ts`<br>`apps/server/src/db/`<br>`apps/client/src/ui/` | 1. 仅允许在 `starter_village` 安全区广场（半径 `110m`）摆摊，提供 **`12` 格货架**，自定义碎银单价。<br>2. 成交扣 **`3%` 交易税**，买卖双方资金/道具变更走 `better-sqlite3` 同步事务防双花与负余额。<br>3. 上架物品从背包冻结/托管，下架/离线收摊自动退回背包；场景内展示摆摊招牌可左键点击逛摊。 | MVP | 新增 Vitest 集成测试验证 12 格上限、3% 税率、并发抢购不双花、安全区外拒绝摆摊；Chrome 实机完成摆摊购买闭环 |
| **`P1-2`** | **Web Audio 音效与打击感管线**<br>`apps/client/src/audio/`<br>`apps/client/public/assets/audio/`<br>`apps/client/src/ui/GameHud.tsx` | 1. 建立无外网阻塞的 `AudioEngine`（支持用户首次点击解锁 AudioContext、BGM 淡入淡出及音量/静音开关）。<br>2. 为重刀三段斩、技能命中、暴击、拾取碎银/装备、升级、淬锋成败配置清晰辨识音效。 | MVP | 浏览器无 AudioContext 报错，静音切换与各类战斗/强化事件均有稳定音频回调，构建包零废弃资源 |
| **`P1-3`** | **HUD 交互与战斗细节打磨**<br>`apps/client/src/game/EngineHost.ts`<br>`apps/client/src/ui/` | 1. 背包/装备栏增加当前已穿戴同槽位属性对比 Tooltip 与一键穿戴。<br>2. 小地图支持左键点击目的地自动寻路，浮动伤害数字按普攻/暴击/治疗/破防分级放大配色。<br>3. 断线重连提示与技能栏剩余 CD 毫秒级平滑进度遮罩。 | MVP | 浏览器实机验证小地图点击寻路、Tooltip 对比与浮动伤害分级表现无误，控制台 `0` 报错 |
| **`P1-4`** | **重刀兵器与披风标准挂点适配**<br>`apps/client/src/game/EntityVisualAdapter.ts`<br>`packages/shared/src/` | 1. 基于 `blade.glb` 的 `R_Hand` 与 `Spine02` 建立骨骼朝向/比例校准表，支持外部兵器与披风 GLB 即插即用（无 GLB 时保留防穿模脚下流光 `auraRing`）。<br>2. 确保 `+7/+10/+12/+15` 淬锋流光与 `GlowLayer` 严格对齐刃身且不污染角色贴图。 | MVP | 挂载测试兵器/披风节点不发生错位穿模，离开视野销毁时遵循 `dispose(false, false)` 不出现白模 |

---

### P2（Phase 2A）：其余五大门派全栈实装

> 依据真值文档：[sect-skills.md](./sect-skills.md)、[sect-equipment.md](./sect-equipment.md)、[progression.md](./progression.md)。所有新增 ID 严格遵循 1:1 中文全字全拼规则。

| 任务 ID | 模块与涉及路径 | 具体施工内容 | 前置依赖 | 验收标准 |
| :---: | --- | --- | :---: | --- |
| **`P2-1`** | **全六门派 `@inksnow/shared` 静态配表**<br>`packages/shared/src/constants/` | 补齐 `sword`（流云阁）、`spear`（破阵营）、`medic`（杏林谷）、`bow`（追星楼）、`twinblade`（听风堂）：<br>1. `5×7 = 35` 个主动技能数值表（全拼 `skillId`、耗蓝/CD/射程/范围/倍率）。<br>2. `5×12 = 60` 项气功成长函数与全部 `72` 项气功枚举。<br>3. 全门派 `Lv.1–9` 新手装、`Lv.10–100` 十阶兵器/衣甲与剩余 `20` 条百级绝世词缀。 | `P1`（推荐） | `shared` Vitest 单测校验 6 门派技能数量、72 项气功上限、全百级装备槽位与 24 条绝世词缀完整性 |
| **`P2-2`** | **服务端多门派战斗机制扩展**<br>`apps/server/src/systems/CombatSystem.ts`<br>`apps/server/src/rooms/ZoneRoom.ts` | 1. `bow`：超远程射程判定、风筝位移技与暴击加成。<br>2. `medic`：友方单体/群疗与护盾状态、PVP 下强制 `×0.60` 盾疗衰减、半奶半输出融合姿态。<br>3. `twinblade`：短时隐匿/身法、高暴击率与背刺增益。<br>4. `sword`/`spear`：高攻速连击与破甲减防状态叠加。 | `P2-1` | 服务端 Vitest 覆盖远程/治疗/护盾/潜行/破甲与 PVP 互殴矩阵测试通过 |
| **`P2-3`** | **多门派创角选择与双盟光效适配**<br>`apps/client/src/ui/AuthScreen.tsx`<br>`apps/client/src/game/VfxPipeline.ts` | 1. 创角面板开放全 6 门派创建入口与武器/定位介绍。<br>2. `VfxPipeline` 支持 `righteous`（青云晴雪蓝）vs `evil`（赤霄墨焰红）全门派技能刀/剑/枪/箭/符光效区分，并复用通用 7 键栏与气功面板。 | `P2-1`, `P2-2` | 浏览器实机可创建并切换 6 门派角色释放各自 7 键技能与双盟光效 |
| **`P2-4`** | **六门派跨职业平衡性与回归测试**<br>`packages/shared/src/`<br>`apps/server/src/` | 补充 6 门派 `Lv.1/10/40/60/80/100` 战力曲线校验脚本与组队治疗/混战回归用例。 | `P2-2`, `P2-3` | 全量 `typecheck + test + build` 通过，无数值溢出或卡级突破漏洞 |

---

### P3（Phase 2B）：`03–10` 号大域与「无极雪境」公共巅峰秘境

> 依据真值文档：[world-roster-and-spawns.md](./world-roster-and-spawns.md)、[geography.md](./geography.md)、[monsters-and-drops.md](./monsters-and-drops.md)。严格落实全部 `56` 位 NPC、`1,328` 只怪物与 `47` 只首领。

| 任务 ID | 模块与涉及路径 | 具体施工内容 | 前置依赖 | 验收标准 |
| :---: | --- | --- | :---: | --- |
| **`P3-1`** | **开放 `03–05` 号大域（`Lv.21–50`）**<br>`packages/shared/src/constants/maps.ts`<br>`apps/server/src/systems/` | 实装 `cuisong_forest`（翠松林海 `Lv.21–30`）、`redmaple_valley`（红枫剑谷 `Lv.31–40`）、`waterfall_plank`（飞瀑栈道 `Lv.41–50`）全部片区刷怪（约 `360` 怪 / `12` 首领）、`15` 位 NPC、二/三转试炼与对应主支线任务。 | `P2` | 地图刷怪总数与 `world-roster-and-spawns.md` 100% 匹配，跨图传送与 AI 警戒/回巢正常 |
| **`P3-2`** | **开放 `06–08` 号大域（`Lv.51–80`）**<br>`packages/shared/src/constants/`<br>`apps/server/src/systems/` | 实装 `bamboo_mist`（烟雨竹海 `Lv.51–60`）、`herb_marsh`（百草灵泽 `Lv.61–70`）、`crimson_forge`（赤金熔炉谷 `Lv.71–80`）全部 `15` NPC、约 `360` 怪、`12` 首领、四转试炼任务与高阶材料掉落池。 | `P3-1` | 四转 `Lv.60` 轻功升阶与 `Lv.80` 冲刺前任务闭环跑通 |
| **`P3-3`** | **开放 `09–10` 号大域（`Lv.81–100`）**<br>`packages/shared/src/constants/`<br>`apps/server/src/systems/` | 实装 `snowlisten_pass`（听雪雄关 `Lv.81–90`）、`snow_summit`（映雪绝巅·墨雪论剑台 `Lv.91–100`）全部 `10` NPC、约 `244` 怪、`8` 首领、五转终极试炼与百级绝世装备词缀掉落。 | `P3-2` | `Lv.100` 满级解锁墨雪巅峰与 24 条绝世词缀全池实测通过 |
| **`P3-4`** | **「无极雪境 `paragon_realm`」无限公共秘境**<br>`apps/server/src/rooms/`<br>`apps/client/src/ui/` | 1. 实现 `paragon_realm` 公共分层房间（房间 Key 绑定层数 `T_n`，同层玩家同图共战；安全营地 `3` 位 NPC 含一键切层 `T1/T2/T5/T10…`）。<br>2. 实装 `85` 只主动怪（含正北无极雪坛 `3` 位 ★无极雪尊幻象）按 `Lv.100+10(T-1)` 与文档倍率动态缩放经验/掉落。 | `P3-3` | 集成测试验证层数缩放公式、同层玩家可见性及巅峰经验循环正常 |
| **`P3-5`** | **客户端三大地形空间范式升级**<br>`apps/client/src/game/ZoneSceneBuilder.ts` | 按 `world-roster-and-spawns.md` §1.2 为不同大域匹配三种空间范式（双环高台营地、溪谷栈道地形、四向分峰论剑台）与差异化天色/水体/树木植被配色。 | `P3-1` | 浏览器实机逐图传送验证地形高度函数 `getTerrainHeight` 与客户端地面/人物贴合零浮空 |

---

### P4（Art Pipeline）：2D 等距美术资产量产与双轨管线替换

> 依据规范：[iso-2d-asset-pipeline.md](./iso-2d-asset-pipeline.md)、[pitfalls-and-fixes.md](./pitfalls-and-fixes.md)。严格贯彻源/产分离与客户端零 `.glb` 铁律（建筑/Props/NPC 走纯 2D 直出；主角/人形 Boss 离线模具烘焙 8 方向精灵表；野兽怪走 4 方向镜像纯 2D）。

| 任务 ID | 模块与涉及路径 | 具体施工内容 | 前置依赖 | 验收标准 |
| :---: | --- | --- | :---: | --- |
| **`P4-1`** | **离线烘焙与资产质检工具**<br>`scripts/import-mixamo-anim.mjs`<br>`scripts/bake-iso-sprites.mjs`<br>`scripts/check-assets.mjs` | 1. 维护 Mixamo 动作重定向脚本与 `pnpm bake:iso` 8 方向离线精灵烘焙管线。<br>2. 通过 `scripts/check-assets.mjs` 自动检测命名规范、资产体积与 `iso/` 清单完整性。 | `P1` | `pnpm check:assets` 0 错误 0 警告通过 |
| **`P4-2`** | **新手两图首批 2D 建筑/NPC/怪物精灵上线**<br>`apps/client/public/assets/iso/`<br>`apps/client/src/game/iso/IsoSpriteRegistry.ts` | 1. 建筑与 Props 走轨道一：直接抠图替换青墨镇设定图并校准 `buildings_manifest.json` 锚点。<br>2. 两图 `13` 位 NPC 走轨道一、两图 `10` 种怪物走轨道三（4 方向镜像）或轨道二（人形 Boss），保留缺失安全降级。 | `P4-1` | 两图建筑、NPC 与怪物 Y-Sort 遮挡准确，全程零 404 |
| **`P4-3`** | **全六大门派主角 8 方向精灵表量产**<br>`assets/characters/`<br>`apps/client/public/assets/iso/characters/` | 按轨道二补烘重刀剩余 `t2/t3/t5` 及 `t4` 女号，并为其余五大门派制作 4.5 头身模具 `.glb` + 门派专属 3 式招式 JSON，一键烘焙 8 方向 `22×8` 帧精灵表。 | `P2-3`, `P4-1` | 全 6 门派 8 方向精灵切换流畅、2D 展示台验收通过 |
| **`P4-4`** | **2D 视口裁剪、合批与发版包体清理**<br>`apps/client/src/game/iso/IsoMapRenderer.ts` | 保持 PixiJS 8 纹理图集合批与视口裁剪，发版前将离线烘焙 `.glb` 模具迁出 `public/`，确保百人同屏稳定 `60fps` 且构建包体轻量化。 | `P3-5`, `P4-2` | 同屏帧率稳定 `60fps`，`dist/` 零 `.glb` 冗余 |

---

### P5（Social & Endgame）：帮派、社交与长线生态

| 任务 ID | 模块与涉及路径 | 具体施工内容 | 前置依赖 | 验收标准 |
| :---: | --- | --- | :---: | --- |
| **`P5-1`** | **好友、私聊与黑名单系统**<br>`apps/server/src/services/`<br>`apps/client/src/ui/` | SQLite 持久化好友关系与黑名单；跨房间在线状态推送、私聊消息与一键邀请入队。 | `P1` | 双客户端 WS 集成测试验证加好友、跨图私聊、拉黑屏蔽消息 |
| **`P5-2`** | **帮派（门庭）系统**<br>`apps/server/src/db/`<br>`apps/server/src/services/`<br>`apps/client/src/ui/` | 创建/申请/审批/踢出帮派、帮主/副帮主/堂主/帮众职级、帮派公告与专属频道、帮派每日贡献任务与修炼加成。 | `P3`, `P5-1` | 事务持久化帮派成员与贡献，重启后状态 100% 恢复 |
| **`P5-3`** | **江湖排行榜与称号图鉴**<br>`apps/server/src/services/`<br>`apps/client/src/ui/` | 定时快照汇总等级/巅峰榜、神兵淬锋榜、双盟侠义/豪杰榜（每分钟低频增量缓存）；完善多称号收集与头顶称号实时切换。 | `P3` | 接口低开销响应，玩家切换称号即时通过 Colyseus schema 同步周围玩家 |
| **`P5-4`** | **邮件与离线补偿系统**<br>`apps/server/src/db/`<br>`apps/client/src/ui/` | 支持摆摊离线成交碎银自动入账通知、系统活动/补偿邮件附件领取与 30 天过期自动清理。 | `P1-1` | 附件领取走 SQLite 事务防重复领取，领空即标记状态 |

---

### P6（Production & Ops）：生产部署、安全加固与百人压测

> 依据真值文档：[tech-architecture.md §5–§8](./tech-architecture.md#L204)。

| 任务 ID | 模块与涉及路径 | 具体施工内容 | 前置依赖 | 验收标准 |
| :---: | --- | --- | :---: | --- |
| **`P6-1`** | **Docker + Compose + Caddy 2 一键部署包**<br>`Dockerfile`<br>`docker-compose.yml`<br>`Caddyfile` | 多阶段构建 Node 22 单容器镜像（含 `better-sqlite3` 原生编译、产物自托管 `client/dist`），宿主机 `./data:/app/data` 挂卷，`Caddyfile` 自动签发 HTTPS 并代理 WS。 | `P3` | `docker compose build && up` 单命令启动并可通过健康检查 |
| **`P6-2`** | **SQLite 在线热备与生产启动守卫**<br>`apps/server/src/config.ts`<br>`apps/server/src/db/` | 1. 定时调用 `db.backup()` 在不停服下每日备份保留最近 `7` 天快照。<br>2. 生产模式下强制校验不可使用默认 `dev-only-secret` 且默认 `ENABLE_GM_COMMANDS=false`。<br>3. 扩展 `/api/health` 输出各房间在线人数与 Tick 耗时。 | `P6-1` | 生产模式缺省密钥直接安全拒启，在线热备期间并发写入零锁死报错 |
| **`P6-3`** | **反外挂校验与接口限流加固**<br>`apps/server/src/rooms/ZoneRoom.ts`<br>`apps/server/src/auth/` | 1. 增加移动速度/位移总量时间窗校验与越墙强制回拉审计日志。<br>2. 对登录/注册/聊天/摆摊/重铸接口加入基于 IP 与账号的速率限制及非法包防御。 | `P3`, `P5` | 模拟超速位移与高频发包测试均被服务端精准拦截且不崩溃 |
| **`P6-4`** | **`100–300` 并发无头 Bot 容量压测**<br>`scripts/load-test-bots.mjs` | 编写无头 Colyseus Bot 集群压测脚本（模拟 `100–300` 并发玩家移动、自动打怪、释放技能与组队拾取），持续运行并输出统计报告。 | `P6-1`–`P6-3` | 单房间 **`20Hz` Tick 平均耗时 `< 25ms`（P99 `< 45ms`）**、堆内存平稳无泄漏 |

---

## 3. 建议首轮推进顺序（Sprint 1 执行策略）

按依赖收益比排序，接下来建议按以下顺序逐里程碑推进并独立提交推送：

1. **第一棒：`P1-1`（青墨镇个人摆摊交易街）** → 打通玩家间碎银与极品装备自由交易闭环；
2. **第二棒：`P1-2` + `P1-3`（音频打击感与 HUD/小地图体验）** → 显著拉高即时试玩手感与操作完整度；
3. **第三棒：`P1-4` + `P4-1`（兵器/披风挂点标准化与离线资产质检脚本）** → 铺平后续外部 GLB 量产替换路径；
4. **第四棒：`P2-1` → `P2-4`（其余 5 大门派全栈实装）** → 完成全部 6 大职业体系与 72 项气功；
5. **第五棒：`P3-1` → `P3-5`（`03–10` 八大疆域与无极雪境 + 三大地形范式）** → 完成满级百级与巅峰内容版图；
6. **第六棒：`P4-2..P4-4` + `P5` + `P6`（美术资产替换、帮派社交与百人压测部署交付）**。

---

## 4. 每阶段交付与提交铁律

1. **完整验证链（零例外）**：每次里程碑交付前必须执行并全部通过：
   ```bash
   pnpm build:shared && pnpm typecheck && pnpm test && pnpm build
   ```
2. **测试库与运行隔离**：Vitest 测试严禁读写 `apps/server/data/`，一律使用 `:memory:` SQLite 与 `port: 0`。
3. **实机必过踩坑红线**：所有前端改动须对照 [pitfalls-and-fixes.md](./pitfalls-and-fixes.md) 与 [AGENTS.md](../AGENTS.md) 自查（禁 `data:image/svg+xml` 纹理、禁 `dispose(false, true)` 销毁容器共享材质、剥离 `Hip` 水平 Root Motion、移动意图续帧防回退）。
4. **独立提交推送**：每个子里程碑验收通过后，立即以规范的 Conventional Commits（附 `Co-authored-by`）提交并 `git push origin main`。

---

## 5. 当前落地交付进度总览

| 阶段 | 状态 | 说明与验收摘要 |
| :--- | :---: | --- |
| **`P1-1`~`P1-4`** | **已完成** | 青墨镇自由摆摊街、Web Audio 零外部资产五声雅乐/打击音效、HUD/可点击小地图与对比提示、重刀兵器/披风骨骼挂点校准 |
| **`P2-1`~`P2-4`** | **已完成** | 全 6 门派（重刀/轻剑/长枪/杏林谷/追星楼/听风堂）、49 技能、72 项气功、24 条绝世词缀、全防具分系与双盟流光特效 |
| **`P3-1`~`P3-5`** | **已完成** | `01–10` 十域 +「无极雪境 `paragon_realm`」共 11 图、56 位 NPC、1,328 只怪物与 47 首领、按层分房缩放与三大地形范式 |
| **`P4-1` / `P4-4`** | **已完成** | 离线质检工具 `pnpm check:assets`、Mixamo 动作重定向去根位移脚本、PixiJS 8 视口裁剪与 `pnpm bake:iso` 离线烘焙管线 |
| **`P4-2` / `P4-3`** | **按新三轨流水线推进中** | 青墨镇建筑与断雪门 8 套角色 2D 精灵已上线；剩余角色按轨道二补烘、建筑精修/NPC/怪物按轨道一与轨道三持续替换为纯 2D 精灵（详见 [iso-2d-asset-pipeline.md](./iso-2d-asset-pipeline.md)） |
| **`P5-1`~`P5-4`** | **已完成** | 双向好友/跨图私聊/黑名单屏蔽、帮派门庭（建帮/加入/签到/公告/职级/帮聊）、三大风云榜、称号图鉴与原子事务邮箱 |
| **`P6-1`~`P6-4`** | **已完成** | Docker + Caddy 部署清单、SQLite 在线热备（`db.backup()` 7 天保留）、生产密钥/GM 守卫、REST/WS 限流反外挂及 100 并发压测 |
