# 《墨雪江湖（InkSnow）》客户端与全栈实战踩坑记录（Pitfalls & Fixes）

本文档系统沉淀 M6 联调、实机验收与重刀 3D 全套模型管线打磨阶段定位到的 **10 大真实工程问题**、根因分析、已落地修复方案及后续开发红线，避免在 Babylon.js 8、glTF / Tripo 骨骼动画、Mixamo 动作重定向与 Colyseus 多人同步中重复踩坑。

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
- **演进注记（重刀定版阶段升级）**：
  - M6 阶段后，全角色管线已全面升级为 **Tripo HD v3.5 + Mixamo 标准 53 骨纯静态绑骨 GLB（`animations: 0`）+ 100% 外部动作 JSON + 左右手骨骼轴自动检测朝向**；详见下方第 `8–10` 条与 [tripo-model-prompts-and-pipeline.md](./tripo-model-prompts-and-pipeline.md)。
- **修复方案（M6 初版记录）**：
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
- **演进注记（重刀定版阶段升级）**：
  - M6 阶段后，全角色管线已全面升级为 **Tripo HD v3.5 + Mixamo 标准 53 骨纯静态绑骨 GLB（`animations: 0`）+ 100% 外部动作 JSON + 左右手骨骼轴自动检测朝向**；详见下方第 `8–10` 条与 [tripo-model-prompts-and-pipeline.md](./tripo-model-prompts-and-pipeline.md)。
- **修复方案（M6 初版记录）**：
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
- **演进注记（重刀定版阶段升级）**：
  - M6 阶段后，全角色管线已全面升级为 **Tripo HD v3.5 + Mixamo 标准 53 骨纯静态绑骨 GLB（`animations: 0`）+ 100% 外部动作 JSON + 左右手骨骼轴自动检测朝向**；详见下方第 `8–10` 条与 [tripo-model-prompts-and-pipeline.md](./tripo-model-prompts-and-pipeline.md)。
- **修复方案（M6 初版记录）**：
  - 在 [EntityVisualAdapter.ts](../apps/client/src/game/EntityVisualAdapter.ts) 新增 `stripHorizontalRootMotion(container)`：在加载 `blade.glb` 后遍历所有动画组的 `Hip.position` 关键帧，借助 `BoneRoot.rotationQuaternion` 将相对偏移旋转到骨架标准空间，**仅清零水平 `X/Z` 轴分量并保留 `Y` 轴自然起伏**，再通过逆四元数还原回局部空间覆盖关键帧。
- **防复发红线**：
  - 所有 Tripo / Mixamo 导出的周期性动作接入 MMO 网游移动控制器前，必须检测 `Hip` / `Root` 的位移动画轨；清理水平 Root Motion 时必须先转换到角色局部空间，禁止直接改动倾斜父骨骼的局部轴。

---

## 4. `blade.glb` 朝向/尺寸错配、骨骼原语方盒穿模与异步状态锁死

- **现象**：
  - 人物未面对移动方向、体型偏小、手部 `R_Hand` 与背部 `Spine02` 上长出突兀的几何长条方盒挡住角色；且 `blade.glb` 异步下载完成前就已写入 `activeAnim = 'idle'`，导致模型挂载后跳过 `start(true)`；另外 `BladeAnimLoader` 只剥离 `clone_`，未兼容 `${sessionId}_` 实例前缀。
- **确认事实**：
  - M6 当期使用的是带骨骼与 9 段内嵌动画的旧版 `blade.glb`（含 `idle`、`walk`、`run`、3 段武学劈砍、`hurt`、`fall`、`sit`；现已升级为纯静态绑骨的 [blade_male_t0.glb](../apps/client/public/assets/models/characters/blade_male_t0.glb)），并非早期静态模型 `blade_static.glb`。
- **演进注记（重刀定版阶段升级）**：
  - M6 阶段后，全角色管线已全面升级为 **Tripo HD v3.5 + Mixamo 标准 53 骨纯静态绑骨 GLB（`animations: 0`）+ 100% 外部动作 JSON + 左右手骨骼轴自动检测朝向**；详见下方第 `8–10` 条与 [tripo-model-prompts-and-pipeline.md](./tripo-model-prompts-and-pipeline.md)。
- **修复方案（M6 初版记录）**：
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
- **演进注记（重刀定版阶段升级）**：
  - M6 阶段后，全角色管线已全面升级为 **Tripo HD v3.5 + Mixamo 标准 53 骨纯静态绑骨 GLB（`animations: 0`）+ 100% 外部动作 JSON + 左右手骨骼轴自动检测朝向**；详见下方第 `8–10` 条与 [tripo-model-prompts-and-pipeline.md](./tripo-model-prompts-and-pipeline.md)。
- **修复方案（M6 初版记录）**：
  - 为 [types.ts](../apps/server/src/systems/types.ts) 的 `pendingMove` 增加 `updatedAt: number` 时间戳；
  - 服务端 [ZoneRoom.ts](../apps/server/src/rooms/ZoneRoom.ts) 在收到 `len <= 0.001` 停止包或连续超过 `180ms` 未续帧时才清空 `pendingMove`，消除 20Hz tick 空洞；
  - 客户端 [EngineHost.ts](../apps/client/src/game/EngineHost.ts) 在点击出发瞬间重置 `lastInputSentAt = 0`（零延迟发包），并将硬拉回阈值放宽至 `8.0m`（`挂机 / 死亡 / drift > 8.0`），日常走路微差通过平滑插值柔和吸收。

---

## 6. 纯鼠标网游操作规范、零惯性大范围右键视角与怪物实体优先拾取

- **需求与问题**：
  - 误残留 WASD 键盘移动、Babylon 默认相机 `0.9` 惯性滑行偏软且俯仰/缩放区间局促、左键点击偏小且移动中的怪物立方体经常穿透打到背面地面导致只走路不自动攻击。
- **演进注记（重刀定版阶段升级）**：
  - M6 阶段后，全角色管线已全面升级为 **Tripo HD v3.5 + Mixamo 标准 53 骨纯静态绑骨 GLB（`animations: 0`）+ 100% 外部动作 JSON + 左右手骨骼轴自动检测朝向**；详见下方第 `8–10` 条与 [tripo-model-prompts-and-pipeline.md](./tripo-model-prompts-and-pipeline.md)。
- **修复方案（M6 初版记录）**：
  - 在 [EngineHost.ts](../apps/client/src/game/EngineHost.ts) 彻底移除 WASD / 方向键移动，保留 `KeyA` / `Space` 原地普通斩击，左键点击/长按地面自动寻路移动（生成青色波纹落点圈），左键点击怪物锁定目标并开启持续自动普攻（`autoAttackTarget`）直到怪物阵亡或点击地面/其他动作取消；
  - 将相机惯性归零（`inertia = 0`、`panningInertia = 0`、`panningSensibility = 0`），扩大视角范围（`lowerRadiusLimit = 5`、`upperRadiusLimit = 70`、`lowerBetaLimit = 0.08`、`upperBetaLimit = Math.PI / 2 - 0.03`、`angularSensibilityX = 165`、`angularSensibilityY = 185`）并禁用右键菜单；
  - 在 [EntityVisualAdapter.ts](../apps/client/src/game/EntityVisualAdapter.ts) 为怪物添加透明大尺寸拾取圆柱 `mon_pick_${id}`（`visibility = 0`、`isPickable = true`），配合 [EngineHost.ts](../apps/client/src/game/EngineHost.ts) 实体优先拾取与地面落点 `1.25m` 就近吸附，显著提高点怪命中率与近战自动普攻稳定性。

---

## 7. 周围物品范围一键全拾（8m）与一键挂机自动寻路拾取

- **需求与问题**：
  - 原先 `pickup_loot` 每次只能拾取单个 `lootId`，面对击杀掉落的碎银+多件物品需反复按 `G` 或逐个点击；开启「一键挂机」后只打怪不拾取战利品。
- **演进注记（重刀定版阶段升级）**：
  - M6 阶段后，全角色管线已全面升级为 **Tripo HD v3.5 + Mixamo 标准 53 骨纯静态绑骨 GLB（`animations: 0`）+ 100% 外部动作 JSON + 左右手骨骼轴自动检测朝向**；详见下方第 `8–10` 条与 [tripo-model-prompts-and-pipeline.md](./tripo-model-prompts-and-pipeline.md)。
- **修复方案（M6 初版记录）**：
  - 服务端 [ZoneRoom.ts](../apps/server/src/rooms/ZoneRoom.ts) 将拾取逻辑升级为半径 `8.0m` 的范围全拾 `pickupNearbyLoot(player, targetLootId?)`：一次校验归属与背包空间后批量收取所有碎银与可入包物品，汇总提示并在单次同步客户端状态（`apps/server/src/m2.test.ts` 已新增自动化集成测试覆盖）；
  - 服务端 [CombatSystem.ts](../apps/server/src/systems/CombatSystem.ts) 在 `autoHunt` 循环中自动扫拾 `8.0m` 内战利品，在击杀间隙优先走向 `18m` 内有归属权的可拾掉落，并通过 `lastAutoLootFullAt` `5s` 冷却防止满包后反复寻路死锁或刷屏；
  - 客户端 [GameHud.tsx](../apps/client/src/ui/GameHud.tsx)、[EngineHost.ts](../apps/client/src/game/EngineHost.ts) 与 [colyseusClient.ts](../apps/client/src/net/colyseusClient.ts) 同步匹配 `8.0m` 半径、支持空参数 `KeyG` 全拾并将按钮文案更新为 `一键拾取附近 (G)`。

---

## 8. Tripo MCP 模型 `+X` 朝向与网页导出 `+Z` 朝向混存，及 Three.js / Babylon `mixamorig:` 冒号差异

- **现象**：
  - 将 Tripo Studio MCP 自动生成的 `t1–t5` 角色放进创角展示台或世界场景后，人物集体侧向站立 `90°`（不看镜头/不朝前走）；而旧版网页导出 `t0` 面对 `+Z`，直接硬编码 `rotation.y = -Math.PI / 2` 会顾此失彼。
  - 同时同一套外部动作 JSON 经 Three.js 离线脚本生成后，直接按精确字符串查 Babylon 骨骼节点偶尔匹配失败。
- **根因**：
  - Tripo MCP 管道导出的 Mixamo 骨架默认朝 `+X` 站立（`LeftHand.z < 0`、`RightHand.z > 0`），而网页手动调整后可能输出 `+Z`；
  - Three.js `GLTFLoader` 在解析节点名时会自动剥离冒号（`mixamorigHips`），而 Babylon.js 8 与 glTF 原始 JSON 保留冒号（`mixamorig:Hips`）。
- **修复方案**：
  - 在 [BladeAnimLoader.ts](../apps/client/src/game/BladeAnimLoader.ts) 新增 `resolveHumanoidFacingYaw(modelRoot, prefix)`，依据运行时 `LeftHand` 与 `RightHand` 的全局水平差向量通过叉积动态判定角色正前方向，并接入 [EntityVisualAdapter.ts](../apps/client/src/game/EntityVisualAdapter.ts) 与 [CharacterPreviewHost.ts](../apps/client/src/game/CharacterPreviewHost.ts)（在挂载父节点前计算 `modelRoot.rotation.y`），同时移除针对文件名的 `isMixamoRig` 硬编码分支；
  - 在 [import-mixamo-anim.mjs](../scripts/import-mixamo-anim.mjs) 新增 `detectWrapperYawToPlusZ(scene, isMixamoTarget)` 自动同步离线接地与武器朝向检验的容器偏航角；
  - 所有骨骼查表（运行期 `collectBoneNodeMap` 与离线脚本 `nodeMap`）统一按 `.replace(/:/g, '')` 忽略冒号匹配。
- **防复发红线**：
  - **严禁**再按文件名或 `isMixamoRig` 写死旋转角；所有人形模型统一交给 `resolveHumanoidFacingYaw` 与 `detectWrapperYawToPlusZ` 自动对齐 `+Z`。

---

## 9. 纯外部动作重定向下的姿势偏差（待机低头含胸、跑步鸭子腿、行走武器斜偏）与 `gltf-transform --prune false` 防剥骨红线

- **现象**：
  - 早期使用静态绑骨 GLB 直接跑 `@gltf-transform/cli optimize` 时，未参与蒙皮或仅作为挂点的末端骨骼被当作孤立节点剪除；
  - 重定向后的外部基础动作出现三大体感瑕疵：`idle` 待机角色低头含胸、`walk`/`run` 从背后看腿部明显外撇（鸭子腿）、`sit` 超长动画 JSON 超出 `512 KB` 上限、行走时右手重刀斜向左前方。
- **根因**：
  - 无内嵌动画的静态绑骨 GLB 在 `gltf-transform optimize` 默认 `--prune` 策略下容易丢失静态末梢骨骼引用；
  - Mixamo 原始动作本身带有低头俯视与股骨自然外旋角，若仅做绝对骨角重定向会直接放大在 4.5 头身 Q 版大头上；而右手重刀未对齐 `RightHand` 局部骨轴偏置时，摆臂会把刀尖甩向外侧。
- **修复方案**：
  - **压包防剥骨**：所有角色 GLB 压缩命令强制携带 **`--prune false`**（优先 `2K WebP + Meshopt`，仅超 `1.5 MB` 时降级 `1024`）；
  - **动作脚本参数定版**：在 [import-mixamo-anim.mjs](../scripts/import-mixamo-anim.mjs) 中，为 `idle.json` 固定传入 **`--upright-deg 16`**（使新版 `t0` 头部俯仰保持 `-1.14°` 正视前方），为 `walk.json` 与 `run.json` 固定传入 **`--align-legs`**，为超长动画 `sit.json` 传入 **`--fps 20`**（控制产出 `381.2 KB < 512 KB`）；
  - **双态武器校准**：在 [EntityVisualAdapter.ts](../apps/client/src/game/EntityVisualAdapter.ts) 为 Mixamo 右手重刀挂点设定旋转 `(0, 35°, -90°)` 与缩放 `0.72`，并在重导后用 Node 脚本采样 `walk.json` 验证右手武器世界偏航角随摆臂向前对齐。
- **防复发红线**：
  - 全局 `anims/humanoid/shared/*.json` 7 个通用动作已面向标准 Mixamo 53 骨定版，**后续新门派直接共用，不要推翻重导**；每次生成新兵器或修改右手挂点后，必须在 `idle` 与 `walk` 双态下同时核验刀/剑/枪尖朝向。

---

## 10. 纯文生 3D 跨档位头身比漂移（大头短腿）与 Windows 下 Tripo S3 预签名 PUT `403` 踩坑

- **现象**：
  - 早先裸跑提示词或网页生成的旧版 `blade_male_t0` 虽同标榜“4.5 头身”，但实测骨架 `hipsY = 0.385`、`neckY = 0.557`、`approxHeadRatio = 2.26`，放进选角台与 `t4_righteous`（`hipsY = 0.412`、`neckY = 0.600`、`approxHeadRatio = 5.54`）同台切换时明显“大头短腿、体型塌缩”；
  - 使用 Tripo MCP 上传垫图时，Windows 下直接用 `curl.exe --upload-file` 向 S3 预签名 `upload_url` 提交返回 HTTP `403`。
- **根因**：
  - 仅靠中文文字描述头身比无法约束扩散模型对头部占高的随机性；一旦没有同比例标尺图做 2D Reference，Tripo 图生 3D 只能原样继承大头立绘的比例；
  - Tripo 签发的 S3 预签名上传 URL 对 HTTP 头签名极其严格，`curl.exe` 自动附加 `Expect: 100-continue` 等默认头会破坏签名校验（且 Windows `curl.exe` 不支持 `--http2` 参数下载）。
- **修复方案**：
  - **比例锁死工作流**：先下载 `blade_male_t4_righteous` 官图作垫图 Reference，生成高度、头肩比完全对齐的正面 T-Pose `concept.jpg`，再经 **HD `v3.5`（`v3.5-20261108`）`tripo_image_to_model`** + `tripo_rig_model(biped, mixamo)` + `2048` 导出，重铸后的 `blade_male_t0.glb`（`359.13 KB`、`13,796` 面）实现 `neckY: 0.604`、`headTopY: 0.736`、`approxHeadRatio: 5.57`，与 `t4_righteous`（`neckY: 0.600`、`headTopY: 0.732`、`approxHeadRatio: 5.54`）误差 `< 1%`；
  - **安全上传与下载**：统一使用 Node `fetch(upload_url, { method: 'PUT', headers, body: buf })` 上传图片，且**严禁在任何命令行输出、日志或文档中回显带签名 URL**。
- **防复发红线**：
  - 后续制作重刀女侠及剑/枪/医/弓/刃五大门派的每一转外观，**必须先过“垫图参照 `blade_male_t4_righteous` + `hipsY / neckY / approxHeadRatio` 数值自检”关**，不合格的 2D 立绘直接重画，绝不送进 Tripo。
