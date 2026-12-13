import { Room, type Client } from '@colyseus/core';
import { StateView } from '@colyseus/schema';
import {
  AOI_RADIUS,
  BASE_MOVE_SPEED,
  DEFAULT_MAP_ID,
  SERVER_PATCH_MS,
  SERVER_SIM_MS,
  WORLD_MAPS,
  clampToMap,
  computeDerivedStats,
  createDefaultParagon,
  createDefaultQigong,
  distance2D,
  expRequiredForParagon,
  expToNextLevel,
  isLevelLockedByTier,
  type CloakDye,
  type Faction,
  type MapId,
  type MoveInputMessage,
  type PlayerSelfSnapshot,
  type ZoneJoinOptions,
} from '@inksnow/shared';
import { verifyToken } from '../auth/jwt.js';
import type { GameRepository } from '../db/repository.js';
import type { CharacterRow } from '../db/schema.js';
import { PlayerSchema, ZoneState } from '../schema/ZoneState.js';
import type { SessionRegistry } from '../services/sessionRegistry.js';

export interface ZoneRoomDeps {
  repo: GameRepository;
  jwtSecret: string;
  sessions: SessionRegistry;
}

interface PendingMoveInput {
  dx: number;
  dz: number;
  yaw: number;
}

interface PlayerRuntime {
  character: CharacterRow;
  pendingMove: PendingMoveInput | null;
  dirty: boolean;
}

let roomDeps: ZoneRoomDeps | null = null;

export function bindZoneRoomDeps(deps: ZoneRoomDeps): void {
  roomDeps = deps;
}

export class ZoneRoom extends Room<ZoneState, { mapId: MapId }> {
  private mapId: MapId = DEFAULT_MAP_ID;
  private runtimes = new Map<string, PlayerRuntime>();
  private lastAoiRefreshAt = 0;
  private lastDirtyFlushAt = 0;

  private get deps(): ZoneRoomDeps {
    if (!roomDeps) {
      throw new Error('ZoneRoom dependencies are not initialized');
    }
    return roomDeps;
  }

  onCreate(options: { mapId?: MapId }): void {
    const requestedMap = options?.mapId;
    this.mapId =
      requestedMap && WORLD_MAPS[requestedMap] ? requestedMap : DEFAULT_MAP_ID;
    this.autoDispose = false;
    this.maxClients = 300;
    this.patchRate = SERVER_PATCH_MS;

    const state = new ZoneState();
    state.mapId = this.mapId;
    state.serverTime = Date.now();
    this.setState(state);

    this.onMessage('move_input', (client, payload: MoveInputMessage) => {
      const runtime = this.runtimes.get(client.sessionId);
      if (!runtime || !payload) return;
      const dx = Number.isFinite(payload.dx) ? payload.dx : 0;
      const dz = Number.isFinite(payload.dz) ? payload.dz : 0;
      const len = Math.hypot(dx, dz);
      runtime.pendingMove = {
        dx: len > 1 ? dx / len : dx,
        dz: len > 1 ? dz / len : dz,
        yaw: Number.isFinite(payload.yaw) ? payload.yaw : 0,
      };
    });

    this.setSimulationInterval((deltaTime) => {
      this.simulationTick(deltaTime);
    }, SERVER_SIM_MS);
  }

  onAuth(_client: Client, options: Partial<ZoneJoinOptions>): CharacterRow {
    const token = String(options?.token ?? '');
    const characterId = String(options?.characterId ?? '');
    const claims = token ? verifyToken(token, this.deps.jwtSecret) : null;
    if (!claims) {
      throw new Error('登录凭证无效或已过期');
    }

    const character = this.deps.repo.findCharacterById(characterId);
    if (!character || character.accountId !== claims.accountId) {
      throw new Error('角色不存在或无权使用');
    }

    return character;
  }

  async onJoin(client: Client, _options: unknown, auth: CharacterRow): Promise<void> {
    const schema = new PlayerSchema();
    schema.id = auth.id;
    schema.name = auth.name;
    schema.sect = auth.sect;
    schema.faction = auth.faction;
    schema.jobTier = auth.jobTier;
    schema.level = auth.level;
    schema.paragonLevel = auth.paragonLevel;

    const spawn = WORLD_MAPS[this.mapId].spawnPoint;
    const clamped =
      auth.mapId === this.mapId
        ? clampToMap(this.mapId, auth.x, auth.z)
        : spawn;
    schema.x = clamped.x;
    schema.z = clamped.z;
    schema.hp = auth.hp;
    schema.maxHp = 130 + (auth.level - 1) * 32;
    schema.pkMode = auth.pkMode === 1;
    schema.cloakDye = auth.cloakDye;

    const runtime: PlayerRuntime = {
      character: {
        ...auth,
        mapId: this.mapId,
        x: schema.x,
        z: schema.z,
      },
      pendingMove: null,
      dirty: auth.mapId !== this.mapId,
    };

    await this.deps.sessions.register({
      accountId: auth.accountId,
      characterId: auth.id,
      sessionId: client.sessionId,
      disconnect: (code, reason) => {
        client.leave(code, reason);
      },
      flushSave: () => {
        this.flushSingleRuntime(client.sessionId);
      },
    });

    client.view = new StateView();
    this.runtimes.set(client.sessionId, runtime);
    this.state.players.set(client.sessionId, schema);

    this.refreshAoiForAllClients();
    this.sendSelfSnapshot(client, runtime, schema);
  }

  onLeave(client: Client): void {
    this.flushSingleRuntime(client.sessionId);
    this.deps.sessions.unregister(client.sessionId);
    this.runtimes.delete(client.sessionId);
    this.state.players.delete(client.sessionId);
    this.refreshAoiForAllClients();
  }

  onDispose(): void {
    for (const sessionId of this.runtimes.keys()) {
      this.flushSingleRuntime(sessionId);
      this.deps.sessions.unregister(sessionId);
    }
    this.runtimes.clear();
  }

  private simulationTick(deltaTimeMs: number): void {
    const dt = Math.min(0.1, deltaTimeMs / 1000);
    const now = Date.now();
    this.state.serverTime = now;

    for (const [sessionId, runtime] of this.runtimes.entries()) {
      const schema = this.state.players.get(sessionId);
      if (!schema || !runtime.pendingMove) continue;
      const { dx, dz, yaw } = runtime.pendingMove;
      if (Math.abs(dx) > 0.001 || Math.abs(dz) > 0.001) {
        const next = clampToMap(
          this.mapId,
          schema.x + dx * BASE_MOVE_SPEED * dt,
          schema.z + dz * BASE_MOVE_SPEED * dt,
        );
        schema.x = next.x;
        schema.z = next.z;
        schema.yaw = yaw;
        runtime.character.x = next.x;
        runtime.character.z = next.z;
        runtime.dirty = true;
      }
      runtime.pendingMove = null;
    }

    if (now - this.lastAoiRefreshAt >= 200) {
      this.lastAoiRefreshAt = now;
      this.refreshAoiForAllClients();
    }

    if (now - this.lastDirtyFlushAt >= 30_000) {
      this.lastDirtyFlushAt = now;
      for (const sessionId of this.runtimes.keys()) {
        this.flushSingleRuntime(sessionId);
      }
    }
  }

  private refreshAoiForAllClients(): void {
    for (const viewer of this.clients) {
      const viewerSchema = this.state.players.get(viewer.sessionId);
      if (!viewerSchema || !viewer.view) continue;

      for (const [, otherSchema] of this.state.players.entries()) {
        const visible =
          otherSchema.id === viewerSchema.id ||
          distance2D(viewerSchema, otherSchema) <= AOI_RADIUS;
        if (visible) {
          viewer.view.add(otherSchema);
        } else {
          viewer.view.remove(otherSchema);
        }
      }
    }
  }

  private sendSelfSnapshot(
    client: Client,
    runtime: PlayerRuntime,
    schema: PlayerSchema,
  ): void {
    const c = runtime.character;
    const paragon = createDefaultParagon();
    const qigong = createDefaultQigong();
    const stats = computeDerivedStats({
      level: c.level,
      jobTier: c.jobTier,
      qigong,
      paragon,
      equipped: {},
    });
    const snapshot: PlayerSelfSnapshot = {
      id: c.id,
      name: c.name,
      sect: 'blade',
      faction: c.faction as Faction,
      jobTier: c.jobTier,
      level: c.level,
      exp: c.exp,
      expToNext: expToNextLevel(c.level),
      isLevelLocked: isLevelLockedByTier(c.level, c.jobTier),
      paragonLevel: c.paragonLevel,
      paragonExp: c.paragonExp,
      paragonExpToNext: expRequiredForParagon(c.paragonLevel),
      paragonPoints: c.paragonPoints,
      paragon,
      qigongPoints: c.qigongPoints,
      qigong,
      gold: c.gold,
      mapId: this.mapId,
      x: schema.x,
      z: schema.z,
      hp: schema.hp,
      maxHp: stats.maxHp,
      mp: c.mp,
      maxMp: stats.maxMp,
      rage: c.rage,
      isRageActive: false,
      isQinggongActive: false,
      isMeditating: false,
      pkMode: schema.pkMode,
      pkCooldownRemainingMs: 0,
      cloakDye: c.cloakDye as CloakDye,
      activeTitle: c.activeTitle,
      equipped: {},
      inventory: [],
      quests: [],
      cooldowns: {},
      stats,
      autoSettings: { autoPotionHpPct: 50, autoPotionMpPct: 50, autoHunt: false },
      party: null,
    };
    client.send('player_self', snapshot);
  }

  private flushSingleRuntime(sessionId: string): void {
    const runtime = this.runtimes.get(sessionId);
    const schema = this.state.players.get(sessionId);
    if (!runtime || !runtime.dirty) return;

    this.deps.repo.saveCharacterRuntimeState(runtime.character.id, {
      mapId: this.mapId,
      x: schema ? schema.x : runtime.character.x,
      z: schema ? schema.z : runtime.character.z,
      hp: schema ? schema.hp : runtime.character.hp,
      mp: runtime.character.mp,
      rage: runtime.character.rage,
    });
    runtime.dirty = false;
  }
}
