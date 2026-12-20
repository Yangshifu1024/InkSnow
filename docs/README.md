# 《墨雪江湖（InkSnow）》设定文档中心

> **状态**：**四大核心系统（等级经验 / 地图怪物掉落 / 装备体系 / 强化体系）已逐项确认定稿**  
> **项目代号**：`InkSnow`（推荐包命名空间：`@inksnow/*`）  
> **核心定位**：阳光青野、桃花酒肆、少年豪气、轻松幽默的 Q 版武侠 2.5D 等距网页 MMORPG（`main` 主线采用 PixiJS 8 等距引擎与统一 Low-Poly Flat-Shading 美术风格）。

---

## 文档目录

| 文档 | 状态 | 涵盖内容 |
| --- | :---: | --- |
| [mvp-spec.md](./mvp-spec.md) | **已定稿 · MVP 施工总纲** | **首版 MVP 开发规格**：`01 青墨镇` + `02 桃溪古道` + 断雪门百级/巅峰全功能、转职与桃溪任务、自愿 PK、组队赏格、拆解重铸、GM 指令及 `M0–M6` 里程碑 |
| [post-mvp-roadmap.md](./post-mvp-roadmap.md) | **已定稿 · 后续拆解蓝图** | **MVP 之后续开发计划（`P1–P6`）**：摆摊经济与音效手感、其余 5 大门派、`03–10` 大域与无极雪境、2D 等距美术管线替换、帮派社交与百人压测部署 |
| [pitfalls-and-fixes.md](./pitfalls-and-fixes.md) | **实战避坑手册** | **客户端与全栈实战踩坑总结**：同步 Canvas 贴图、共享材质防误销毁、`Hip` 水平 Root Motion 剥离、20Hz 防回退与范围全拾规范 |
| [tech-architecture.md](./tech-architecture.md) | **已定稿 · 技术架构总纲** | **前后端全栈技术底座**：前端渲染与 UI 解耦、`Colyseus + 20Hz/15Hz + 网格 AOI`、`SQLite WAL + Drizzle`、JWT 四角色账号、防丢档与 Docker/Caddy 部署 |
| [HANDOFF.md](./HANDOFF.md) | **全仓唯一交接文档** | **唯一交接入口（禁止新建其它交接文档）**：PixiJS 8 2.5D 等距引擎、Low-Poly 风格圣经、青墨镇资产清册、脚本速查与验收基线 |
| [iso-2d-asset-pipeline.md](./iso-2d-asset-pipeline.md) | **已定稿 · 资产管线唯一真值** | **2D 等距资产三轨生产流水线**：静物/建筑纯 2D 直出（零 `.glb`）、动态人形角色离线模具烘焙、野兽怪 4 方向纯 2D、目录命名铁律与全仓资产实时总账 |
| [iso-map-design-spec.md](./iso-map-design-spec.md) | **已定稿 · 新地图设计规范** | **2.5D 等距地图设定图设计规范与资源产出标准**：`2:1` 独立菱形无天空投影、罗盘方位铁律、纯地表切块 + 成组立面分层规范、1 图 4 套交付物预算、`terrain_manifest.json` 与三步同源 Prompt 模板 |
| [starter-village-level-design.md](./starter-village-level-design.md) | **已定稿 · 场景总规** | **青墨镇 · 映雪原（`starter_village`）场景与 2D 建筑总规**：六大街区坐标、六大微地貌与 21 项纯 2D 等距建筑/地标/Props 设定图提示词 |
| [worldview.md](./worldview.md) | 设定基石 | **世界观总纲**：「墨雪」核心意象、盛世武林背景、「墨雪六绝器」与十年论剑、正邪双盟哲学与《墨雪盟约》 |
| [progression.md](./progression.md) | **已定稿** | **1. 等级与经验**：`Lv.100` 封顶（新手半小时 / 满级 1 个月）、五段严格卡级转职、`10` 级正邪分宗、`1/2/3/4/5/6` 分段气功点、自愿 PK 加成与「墨雪巅峰」无上限线性成长 |
| [geography.md](./geography.md) | **已定稿** | **2. 江湖版图**：全服共用 `Lv.1–100` 线性十域（`480×480m` 阶梯大域）、扩容 16 倍（`640×640m`）安全新手村与纯公共阶梯「无极雪境」 |
| [monsters-and-drops.md](./monsters-and-drops.md) | **已定稿** | **2. 怪物与掉落**：新手村全员被动反击铁律、野外渐进警戒 AI、全 `11` 域怪物图鉴、无极雪境动态缩放、最高伤害归属 `+30s` 保护与首领 `≥3%` 赏格箱 |
| [world-roster-and-spawns.md](./world-roster-and-spawns.md) | **已定稿** | **全疆域 NPC 与怪物片区分布**：`11` 张地图空间范式、全服 `56` 位有名有姓的 NPC 坐标人设及 `1,328` 只分片刷怪位置明细 |
| [equipment.md](./equipment.md) | **已定稿** | **3. 装备体系**：精简 `6` 槽（含披风染坊）、仅按门派不按阵营区分、紧扣转职梯队、百级永久保值、五阶品质与气功词缀、太古满值词条、纯散件混搭与自由交易拆解 |
| [forging-and-enhancement.md](./forging-and-enhancement.md) | **已定稿** | **4. 强化体系**：极简专注 `+1~+15` 百炼淬锋（不做镶嵌/铭纹）、永不碎装、祝福值 `100` 必成、全阶段免费无损继承、节点突破红利与 `7` 阶神兵流光特效 |
| [classes-and-skills.md](./classes-and-skills.md) | **已定稿** | **职业体系与武学战斗**：六大职业蓝图（`10` 级一转分宗、杏林谷半奶半输出融合）、3 段随机平砍、主动武功与怒气机制 |
| [sects-qigong-and-gear.md](./sects-qigong-and-gear.md) | **已定稿** | **六大门派总览导览**：门派定位、防具归属、转职解锁与 7 键技能栏架构总览 |
| [sect-skills.md](./sect-skills.md) | **已定稿** | **六大门派武学技能与气功全书**：全 `6` 门派 `7` 键技能施工级数值（ID/耗蓝/CD/射程/倍率/特效）、双盟光效与全部 `72` 项气功详表 |
| [sect-equipment.md](./sect-equipment.md) | **已定稿** | **六大门派全百级装备与绝世词缀全书**：全 `6` 门派 `Lv.1–9` 新手装、`Lv.10–100` 逐件专属兵器/衣甲、三系护腕战靴、护心玉/披风与 `24` 条绝世词缀 |
| [character-and-equipment-visuals.md](./character-and-equipment-visuals.md) | **已定稿** | **主角模型与装备外观变化规范**：男女双性别、转职正邪换装（`132` 套 + 5 级降级链）、6 槽 3D 外观分工、7 阶流光、11 色染坊与 3D 试衣预览 |
| [tripo-model-prompts-and-pipeline.md](./tripo-model-prompts-and-pipeline.md) | **轨道二专属 · 角色提示词库** | **动态人形角色提示词库与 Tripo/Mixamo 离线模具 SOP**：全 `132` 套主角/兵器/披风统一画风中文提示词、4.5 头身标尺、Mixamo 重定向与 `pnpm bake:iso` 前置模具规范 |
| [characters-and-quests.md](./characters-and-quests.md) | 已同步 | **青墨镇人物志与任务线**：`640×640` 主城 8 位核心 NPC（含正邪特使与染坊）、全被动野怪生态摘要与全 6 条主支线任务 |
| [items-and-forging.md](./items-and-forging.md) | 已收口 | **江湖经济、丹药与材料**：碎银收支循环、杂货药水、功能符箓与战利品材料回收表 |

---

## 全项目统一红线速查

- **✅ 坚持**：明快欢脱、阳光青野、少年热血与市井幽默；保持 4.5–5 头身 Q 版明快武侠造型与亮眼刀光强化特效。
- **❌ 禁止**：暗黑血腥、末世废土或修真术语。
