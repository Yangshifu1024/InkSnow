# 《墨雪江湖（InkSnow）》客户端与全栈实战踩坑记录（Pitfalls & Fixes）

本文档系统沉淀 M6 联调与实机验收阶段定位到的 **7 大真实工程问题**、根因分析、已落地修复方案及后续开发红线，避免在 Babylon.js 8、glTF / Tripo 骨骼动画与 Colyseus 多人同步中重复踩坑。

---

## 1. `data:image/svg+xml` 纹理导致 Babylon 8 全场景动画时钟永久冻结（全员 T-pose 静止）

- **现象**：
  - `blade.glb` 成功加载、骨骼节点完整、`idle` `AnimationGroup` 状态为 `isPlaying = true` 且绑有 `54` 个 `Animatable`，但角色始终保持水平张臂 Bind Pose 静止不动，`masterFrame` 在数秒内纹丝不动停在 `0`。
- **根因**：
  - Babylon 8 的 `Scene.prototype._animate()`（见 `@babylonjs/core/Animations/animatable.core.js`）存在前置守卫：
    ```js
    if (!this._animationTimeLast) {
      if (this._pendingData.length > 0) return;
      this._animationTimeLast = now;
    }
    ```
  - [VfxPipeline.ts](../apps/client/src/game/VfxPipeline.ts) 原先使用 `new Texture('data:image/svg+xml;utf8,...', scene)` 创建粒子柔光贴图，该内置 Data URI 纹理在浏览器中未能完成 `InternalTexture` 就绪回调，导致 `scene._pendingData` 永远残留 1 个 `InternalTexture` 实例，`scene._animationTimeLast` 一直为 `null`，直接阻断整个 `Scene` 所有骨骼与属性动画推进。
- **修复方案**：
  - 在 [VfxPipeline.ts](../apps/client/src/game/VfxPipeline.ts) 中改用同步 Canvas 2D `DynamicTexture` 绘制径向渐变贴图（调用 `particleTex.update()` 即刻就绪），使 `scene.getWaitingItemsCount() === 0`，彻底打通场景动画时钟。
- **防复发红线**：
  - **严禁**在 Babylon `Scene` 中传入 `data:image/svg+xml` 字符串创建 `new Texture(...)`；程序化纹理一律使用 `DynamicTexture` 或 `RawTexture` 同步生成，并在排查动画不动时第一时间核查 `scene.getWaitingItemsCount()`。

---

## 2. `AssetContainer` 共享材质被 `dispose(false, true)` 销毁导致“全场白模”

- **现象**：
  - 首次进入青墨镇时主角拥有完整的红金服饰与黑发贴图；一旦任意远端玩家离开 120m AOI 视野或玩家切图/传送，场上所有已存在及新生成的主角瞬间变成无贴图的纯白模型。
- **根因**：
  - `AssetContainer.instantiateModelsToScene(..., cloneMaterials = false)` 默认复用 `bladeContainer` 内的同一份 `PBRMaterial` 与内嵌 `albedoTexture`（JPEG BaseColor）。
  - [EntityVisualAdapter.ts](../apps/client/src/game/EntityVisualAdapter.ts) 原先在玩家离开视野或 `clearDynamicEntities()` 时调用 `vis.root.dispose(false, true)`（`disposeMaterialAndTextures = true`），把共享材质和贴图实例连根销毁，殃及全局所有角色。
  - 同时 `LoadAssetContainerAsync` 默认按 `GLTFLoaderAnimationStartMode.FIRST` 自动播放容器内的 `idle` 动画，克隆后未停止会在隐藏容器节点上泄漏 54 个后台 `Animatable`。
- **修复方案**：
  - 在 [EntityVisualAdapter.ts](../apps/client/src/game/EntityVisualAdapter.ts) 中：
    1. `preloadAssets()` 加载完成后立即对 `container.animationGroups` 全部执行 `ag.stop()`；
    2. 新增 `disposePlayerVisual(vis)` 专用销毁器：仅销毁每个玩家私有的 `auraRingMat`、`auraRing`、`fallbackNode`、`nameplate` 与动画组，对根节点明确调用 **`vis.root.dispose(false, false)`**；
    3. 克隆角色网格一律加入 `GlowLayer.addExcludedMesh(...)`，防止辉光后处理过曝洗白角色轮廓。
- **防复发红线**：
  - 销毁由 `AssetContainer.instantiateModelsToScene()` 实例化出来的节点时，**严禁**传入 `dispose(false, true)`。

---

## 3. `blade.glb` 内嵌动作含水平 Root Motion 且 `BoneRoot` 带 ~13° 倾角（跑动时模型漂移）

- **现象**：
  - 角色持续移动时，3D 人物模型相对脚下坐标与头顶名牌不断向前滑出（并在动作循环衔接处回跳），导致模型位置与实际碰撞坐标不一致。
- **根因**：
  - 经解析 `blade.glb` 动画轨道证实：`run`（`1.27s`）中 `Hip.position` 世界坐标存在高达 `1.72` 单位（`1.75×` 缩放后约 `3.01m`）的水平前移，`walk` 存在 `0.90` 单位位移，`slash` 第 3 段也含 `0.32` 单位位移。
  - 更关键的是：`BoneRoot` 自身携带非单位四元数旋转（`[-0.783, 0.066, 0.066, 0.615]`），其局部坐标相对于角色整体存在约 `13°` 倾角。若暴力将 `Hip.position` 的局部 `x/z` 归零，角色在跑动时会出现俯冲/下沉进地面的穿帮。
- **修复方案**：
  - 在 [EntityVisualAdapter.ts](../apps/client/src/game/EntityVisualAdapter.ts) 新增 `stripHorizontalRootMotion(container)`：在加载 `blade.glb` 后遍历所有动画组的 `Hip.position` 关键帧，借助 `BoneRoot.rotationQuaternion` 将相对偏移旋转到骨架标准空间，**仅清零水平 `X/Z` 轴分量并保留 `Y` 轴自然起伏**，再通过逆四元数还原回局部空间覆盖关键帧。
- **防复发红线**：
  - 所有 Tripo / Mixamo 导出的周期性动作接入 MMO 网游移动控制器前，必须检测 `Hip` / `Root` 的位移动画轨；清理水平 Root Motion 时必须先转换到角色局部空间，禁止直接改动倾斜父骨骼的局部轴。

---

## 4. `blade.glb` 朝向/尺寸错配、骨骼原语方盒穿模与异步状态锁死

- **现象**：
  - 人物未面对移动方向、体型偏小、手部 `R_Hand` 与背部 `Spine02` 上长出突兀的几何长条方盒挡住角色；且 `blade.glb` 异步下载完成前就已写入 `activeAnim = 'idle'`，导致模型挂载后跳过 `start(true)`；另外 `BladeAnimLoader` 只剥离 `clone_`，未兼容 `${sessionId}_` 实例前缀。
- **确认事实**：
  - 当前使用的是完整的**带骨骼与 9 段内嵌动画的 [blade.glb](../apps/client/public/assets/models/characters/blade.glb)**（含 `idle`、`walk`、`run`、3 段武学劈砍、`hurt`、`fall`、`sit`），并非静态模型 [blade_static.glb](../assets/characters/blade/blade_static.glb)。
- **修复方案**：
  - 在 [EntityVisualAdapter.ts](../apps/client/src/game/EntityVisualAdapter.ts) 中按 `scripts/import-mixamo-anim.mjs` 标准设定 `modelRoot.rotation.y = -Math.PI / 2` 与 `scaling.setAll(1.75)`；
  - 移除会随骨骼错误拉伸穿模的 `weaponNode` / `cloakMesh` 方盒，改为脚下不穿模的淬锋/披风流光圆环 `auraRing`；
  - 模型挂载完成后强制复位 `vis.activeAnim = 'idle'` 并立即调用 `vis.namedAnims.idle?.start(true)`，在 `EngineHost.playPlayerLocomotion` 中加入 `if (!vis.modelAttached) return;` 守卫并统一 `fall` / `run` / `sit` / `idle` 单一动作切换；
  - 在 [BladeAnimLoader.ts](../apps/client/src/game/BladeAnimLoader.ts) 支持传入 `namePrefix` 准确匹配带 `sessionId` 前缀的骨骼节点。

---

## 5. 服务端 20Hz 每 tick 清空 `pendingMove` 导致走路高频回退（Rubber-Banding）

- **现象**：
  - 长按或连续点击地面移动时，客户端位置频繁向后回拉跳变，手感顿挫。
- **根因**：
  - [EngineHost.ts](../apps/client/src/game/EngineHost.ts) 每 `>= 50ms`（在 60fps 帧对齐下实际常为 `50~66.7ms`）上行一次 `move_input`；而服务端 [ZoneRoom.ts](../apps/server/src/rooms/ZoneRoom.ts) 在 20Hz `simulationTick` 中每 tick 无条件执行 `player.pendingMove = null`，导致服务端平白丢弃约 20%~25% 的移动 tick，坐标持续落后于客户端预测并在超出阈值时触发强制拉回。
- **修复方案**：
  - 为 [types.ts](../apps/server/src/systems/types.ts) 的 `pendingMove` 增加 `updatedAt: number` 时间戳；
  - 服务端 [ZoneRoom.ts](../apps/server/src/rooms/ZoneRoom.ts) 在收到 `len <= 0.001` 停止包或连续超过 `180ms` 未续帧时才清空 `pendingMove`，消除 20Hz tick 空洞；
  - 客户端 [EngineHost.ts](../apps/client/src/game/EngineHost.ts) 在点击出发瞬间重置 `lastInputSentAt = 0`（零延迟发包），并将硬拉回阈值放宽至 `8.0m`（`挂机 / 死亡 / drift > 8.0`），日常走路微差通过平滑插值柔和吸收。

---

## 6. 纯鼠标网游操作规范、零惯性大范围右键视角与怪物实体优先拾取

- **需求与问题**：
  - 误残留 WASD 键盘移动、Babylon 默认相机 `0.9` 惯性滑行偏软且俯仰/缩放区间局促、左键点击偏小且移动中的怪物立方体经常穿透打到背面地面导致只走路不自动攻击。
- **修复方案**：
  - 在 [EngineHost.ts](../apps/client/src/game/EngineHost.ts) 彻底移除 WASD / 方向键移动，保留 `KeyA` / `Space` 原地普通斩击，左键点击/长按地面自动寻路移动（生成青色波纹落点圈），左键点击怪物锁定目标并开启持续自动普攻（`autoAttackTarget`）直到怪物阵亡或点击地面/其他动作取消；
  - 将相机惯性归零（`inertia = 0`、`panningInertia = 0`、`panningSensibility = 0`），扩大视角范围（`lowerRadiusLimit = 5`、`upperRadiusLimit = 70`、`lowerBetaLimit = 0.08`、`upperBetaLimit = Math.PI / 2 - 0.03`、`angularSensibilityX = 165`、`angularSensibilityY = 185`）并禁用右键菜单；
  - 在 [EntityVisualAdapter.ts](../apps/client/src/game/EntityVisualAdapter.ts) 为怪物添加透明大尺寸拾取圆柱 `mon_pick_${id}`（`visibility = 0`、`isPickable = true`），配合 [EngineHost.ts](../apps/client/src/game/EngineHost.ts) 实体优先拾取与地面落点 `1.25m` 就近吸附，显著提高点怪命中率与近战自动普攻稳定性。

---

## 7. 周围物品范围一键全拾（8m）与一键挂机自动寻路拾取

- **需求与问题**：
  - 原先 `pickup_loot` 每次只能拾取单个 `lootId`，面对击杀掉落的碎银+多件物品需反复按 `G` 或逐个点击；开启「一键挂机」后只打怪不拾取战利品。
- **修复方案**：
  - 服务端 [ZoneRoom.ts](../apps/server/src/rooms/ZoneRoom.ts) 将拾取逻辑升级为半径 `8.0m` 的范围全拾 `pickupNearbyLoot(player, targetLootId?)`：一次校验归属与背包空间后批量收取所有碎银与可入包物品，汇总提示并在单次同步客户端状态（`apps/server/src/m2.test.ts` 已新增自动化集成测试覆盖）；
  - 服务端 [CombatSystem.ts](../apps/server/src/systems/CombatSystem.ts) 在 `autoHunt` 循环中自动扫拾 `8.0m` 内战利品，在击杀间隙优先走向 `18m` 内有归属权的可拾掉落，并通过 `lastAutoLootFullAt` `5s` 冷却防止满包后反复寻路死锁或刷屏；
  - 客户端 [GameHud.tsx](../apps/client/src/ui/GameHud.tsx)、[EngineHost.ts](../apps/client/src/game/EngineHost.ts) 与 [colyseusClient.ts](../apps/client/src/net/colyseusClient.ts) 同步匹配 `8.0m` 半径、支持空参数 `KeyG` 全拾并将按钮文案更新为 `一键拾取附近 (G)`。
