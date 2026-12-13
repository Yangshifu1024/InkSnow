import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  GlowLayer,
  HemisphericLight,
  LoadAssetContainerAsync,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  type AnimationGroup,
  type AssetContainer,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import {
  ASSET_PATHS,
  BASE_MOVE_SPEED,
  WORLD_MAPS,
  clampToMap,
  getTerrainHeight,
  type MapId,
  type MoveInputMessage,
} from '@inksnow/shared';
import type { ZoneStateLike } from '../net/colyseusClient.js';

interface EntityVisual {
  sessionId: string;
  root: TransformNode;
  fallbackMesh: TransformNode;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  x: number;
  z: number;
  yaw: number;
  isMoving: boolean;
  animGroups: AnimationGroup[];
  activeAnim: 'idle' | 'run' | null;
}

export class EngineHost {
  private readonly canvas: HTMLCanvasElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private readonly mapId: MapId;
  private readonly localSessionId: string;
  private readonly onMoveInput: (input: MoveInputMessage) => void;
  private readonly onHudTick: (
    coords: { x: number; z: number },
    visibleCount: number,
  ) => void;

  private readonly keys = new Set<string>();
  private readonly visuals = new Map<string, EntityVisual>();
  private bladeContainer: AssetContainer | null = null;
  private inputSeq = 0;
  private lastInputSentAt = 0;
  private lastHudSyncAt = 0;
  private disposed = false;

  constructor(params: {
    canvas: HTMLCanvasElement;
    mapId: MapId;
    localSessionId: string;
    initialX: number;
    initialZ: number;
    onMoveInput: (input: MoveInputMessage) => void;
    onHudTick: (coords: { x: number; z: number }, visibleCount: number) => void;
  }) {
    this.canvas = params.canvas;
    this.mapId = params.mapId;
    this.localSessionId = params.localSessionId;
    this.onMoveInput = params.onMoveInput;
    this.onHudTick = params.onHudTick;

    this.engine = new Engine(this.canvas, true, {
      preserveDrawingBuffer: false,
      stencil: true,
    });

    this.scene = new Scene(this.engine);
    this.scene.useRightHandedSystem = true;
    this.scene.clearColor = new Color4(0.76, 0.88, 0.96, 1.0);

    const spawnY = getTerrainHeight(this.mapId, params.initialX, params.initialZ);
    this.camera = new ArcRotateCamera(
      'mainCamera',
      Math.PI / 2,
      Math.PI / 3.1,
      20,
      new Vector3(params.initialX, spawnY + 1.4, params.initialZ),
      this.scene,
    );
    this.camera.lowerRadiusLimit = 8;
    this.camera.upperRadiusLimit = 42;
    this.camera.lowerBetaLimit = 0.35;
    this.camera.upperBetaLimit = Math.PI / 2.2;
    this.camera.attachControl(this.canvas, true);

    this.buildLightsAndEnvironment();
    this.ensureVisual(
      this.localSessionId,
      params.initialX,
      params.initialZ,
      0,
      true,
    );

    void this.loadBladeTemplate();

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('resize', this.handleResize);

    this.engine.runRenderLoop(() => {
      if (this.disposed) return;
      const dt = Math.min(0.05, this.engine.getDeltaTime() / 1000);
      this.updateFrame(dt);
      this.scene.render();
    });
  }

  private buildLightsAndEnvironment(): void {
    const hemi = new HemisphericLight(
      'skyLight',
      new Vector3(0, 1, 0),
      this.scene,
    );
    hemi.intensity = 0.88;
    hemi.diffuse = new Color3(1, 0.98, 0.94);
    hemi.groundColor = new Color3(0.45, 0.56, 0.48);

    const sun = new DirectionalLight(
      'sunLight',
      new Vector3(-0.45, -0.85, -0.35),
      this.scene,
    );
    sun.intensity = 0.92;
    sun.diffuse = new Color3(1.0, 0.96, 0.88);

    const glow = new GlowLayer('weaponGlow', this.scene);
    glow.intensity = 0.65;

    const mapCfg = WORLD_MAPS[this.mapId];
    const groundSize = mapCfg.halfExtent * 2;
    const ground = MeshBuilder.CreateGround(
      'worldGround',
      { width: groundSize, height: groundSize, subdivisions: 2 },
      this.scene,
    );
    const groundMat = new StandardMaterial('groundMat', this.scene);
    groundMat.diffuseColor =
      this.mapId === 'starter_village'
        ? new Color3(0.42, 0.66, 0.44)
        : new Color3(0.48, 0.62, 0.41);
    groundMat.specularColor = Color3.Black();
    ground.material = groundMat;

    const plaza = MeshBuilder.CreateDisc(
      'safePlaza',
      { radius: mapCfg.safeZone.radius, tessellation: 64 },
      this.scene,
    );
    plaza.rotation.x = Math.PI / 2;
    plaza.position.y = 0.03;
    const plazaMat = new StandardMaterial('plazaMat', this.scene);
    plazaMat.diffuseColor = new Color3(0.84, 0.81, 0.75);
    plazaMat.specularColor = Color3.Black();
    plaza.material = plazaMat;
  }

  private async loadBladeTemplate(): Promise<void> {
    try {
      const container = await LoadAssetContainerAsync(
        ASSET_PATHS.characters.blade,
        this.scene,
      );
      if (this.disposed) {
        container.dispose();
        return;
      }
      this.bladeContainer = container;
      for (const visual of this.visuals.values()) {
        this.attachBladeModel(visual);
      }
    } catch (err) {
      console.warn('[InkSnow] 加载 blade.glb 失败，暂用程序化占位:', err);
    }
  }

  private attachBladeModel(visual: EntityVisual): void {
    if (!this.bladeContainer || visual.animGroups.length > 0) return;
    const instantiated = this.bladeContainer.instantiateModelsToScene(
      (name) => `${visual.sessionId}_${name}`,
      false,
    );
    for (const rootNode of instantiated.rootNodes) {
      rootNode.parent = visual.root;
      if ('scaling' in rootNode) {
        (rootNode as TransformNode).scaling.setAll(1.45);
      }
    }
    visual.fallbackMesh.setEnabled(false);
    visual.animGroups = instantiated.animationGroups;
    this.playVisualAnim(visual, visual.isMoving ? 'run' : 'idle');
  }

  private playVisualAnim(visual: EntityVisual, next: 'idle' | 'run'): void {
    if (visual.activeAnim === next || visual.animGroups.length === 0) return;
    visual.activeAnim = next;
    const targetName = next === 'run' ? 'run' : 'idle';
    let matched = visual.animGroups.find((g) =>
      g.name.toLowerCase().includes(targetName),
    );
    if (!matched && next === 'run') {
      matched = visual.animGroups.find((g) =>
        g.name.toLowerCase().includes('walk'),
      );
    }
    if (!matched) {
      matched = visual.animGroups[0];
    }
    for (const g of visual.animGroups) {
      if (g === matched) {
        g.start(true, next === 'run' ? 1.15 : 1.0);
      } else {
        g.stop();
      }
    }
  }

  private ensureVisual(
    sessionId: string,
    x: number,
    z: number,
    yaw: number,
    isLocal: boolean,
  ): EntityVisual {
    let visual = this.visuals.get(sessionId);
    if (visual) return visual;

    const root = new TransformNode(`player_${sessionId}`, this.scene);
    const body = MeshBuilder.CreateCapsule(
      `fallback_${sessionId}`,
      { height: 1.9, radius: 0.42 },
      this.scene,
    );
    body.parent = root;
    body.position.y = 0.95;
    const mat = new StandardMaterial(`mat_${sessionId}`, this.scene);
    mat.diffuseColor = isLocal
      ? new Color3(0.24, 0.65, 0.94)
      : new Color3(0.92, 0.44, 0.25);
    body.material = mat;

    const y = getTerrainHeight(this.mapId, x, z);
    root.position.set(x, y, z);

    visual = {
      sessionId,
      root,
      fallbackMesh: body,
      targetX: x,
      targetZ: z,
      targetYaw: yaw,
      x,
      z,
      yaw,
      isMoving: false,
      animGroups: [],
      activeAnim: null,
    };
    this.visuals.set(sessionId, visual);

    if (this.bladeContainer) {
      this.attachBladeModel(visual);
    }
    return visual;
  }

  syncZoneState(state: ZoneStateLike): void {
    const activeIds = new Set<string>();
    state.players.forEach((p, sessionId) => {
      activeIds.add(sessionId);
      const isLocal = sessionId === this.localSessionId;
      const visual = this.ensureVisual(sessionId, p.x, p.z, p.yaw, isLocal);
      visual.targetX = p.x;
      visual.targetZ = p.z;
      visual.targetYaw = p.yaw;

      if (isLocal) {
        const err = Math.hypot(p.x - visual.x, p.z - visual.z);
        if (err > 3.0) {
          visual.x = p.x;
          visual.z = p.z;
        } else if (err > 0.3) {
          visual.x += (p.x - visual.x) * 0.25;
          visual.z += (p.z - visual.z) * 0.25;
        }
      }
    });

    for (const [sessionId, visual] of this.visuals.entries()) {
      if (sessionId !== this.localSessionId && !activeIds.has(sessionId)) {
        for (const ag of visual.animGroups) {
          ag.dispose();
        }
        visual.root.dispose(false, true);
        this.visuals.delete(sessionId);
      }
    }
  }

  private updateFrame(dt: number): void {
    const local = this.visuals.get(this.localSessionId);
    const now = performance.now();

    if (local) {
      let forward = 0;
      let strafe = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;

      const hasInput = forward !== 0 || strafe !== 0;
      local.isMoving = hasInput;

      let moveDx = 0;
      let moveDz = 0;
      if (hasInput) {
        const camForward = this.camera.target.subtract(this.camera.position);
        camForward.y = 0;
        if (camForward.lengthSquared() < 0.0001) {
          camForward.set(0, 0, -1);
        } else {
          camForward.normalize();
        }
        const camRight = new Vector3(-camForward.z, 0, camForward.x);
        const dir = camForward.scale(forward).add(camRight.scale(strafe));
        if (dir.lengthSquared() > 0.0001) {
          dir.normalize();
          moveDx = dir.x;
          moveDz = dir.z;
          local.yaw = Math.atan2(moveDx, moveDz);
          const next = clampToMap(
            this.mapId,
            local.x + moveDx * BASE_MOVE_SPEED * dt,
            local.z + moveDz * BASE_MOVE_SPEED * dt,
          );
          local.x = next.x;
          local.z = next.z;
        }
      }

      if (now - this.lastInputSentAt >= 50) {
        this.lastInputSentAt = now;
        this.onMoveInput({
          dx: moveDx,
          dz: moveDz,
          yaw: local.yaw,
          seq: ++this.inputSeq,
        });
      }

      const y = getTerrainHeight(this.mapId, local.x, local.z);
      local.root.position.set(local.x, y, local.z);
      local.root.rotation.y = local.yaw;
      this.camera.target.set(local.x, y + 1.4, local.z);
      this.playVisualAnim(local, hasInput ? 'run' : 'idle');

      if (now - this.lastHudSyncAt >= 100) {
        this.lastHudSyncAt = now;
        this.onHudTick(
          { x: Number(local.x.toFixed(1)), z: Number(local.z.toFixed(1)) },
          this.visuals.size,
        );
      }
    }

    // 远端玩家平滑插值
    const alpha = Math.min(1, dt * 10);
    for (const [sessionId, visual] of this.visuals.entries()) {
      if (sessionId === this.localSessionId) continue;
      const dist = Math.hypot(visual.targetX - visual.x, visual.targetZ - visual.z);
      visual.isMoving = dist > 0.08;
      visual.x += (visual.targetX - visual.x) * alpha;
      visual.z += (visual.targetZ - visual.z) * alpha;
      const y = getTerrainHeight(this.mapId, visual.x, visual.z);
      visual.root.position.set(visual.x, y, visual.z);
      visual.root.rotation.y = visual.targetYaw;
      this.playVisualAnim(visual, visual.isMoving ? 'run' : 'idle');
    }
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleResize = (): void => {
    this.engine.resize();
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.handleResize);
    for (const visual of this.visuals.values()) {
      for (const ag of visual.animGroups) {
        ag.dispose();
      }
      visual.root.dispose(false, true);
    }
    this.visuals.clear();
    this.bladeContainer?.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
