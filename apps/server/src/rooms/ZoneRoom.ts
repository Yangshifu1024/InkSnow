import { Room, type Client } from '@colyseus/core';
import { StateView } from '@colyseus/schema';
import {
  AOI_RADIUS,
  DEFAULT_MAP_ID,
  ITEM_TEMPLATES,
  LOOT_EXPIRE_MS,
  LOOT_PROTECT_MS,
  MONSTER_TEMPLATES,
  OUT_OF_COMBAT_DELAY_MS,
  PK_COOLDOWN_MS,
  RECALL_SKILL_CAST_MS,
  SERVER_PATCH_MS,
  SERVER_SIM_MS,
  WORLD_MAPS,
  WORLD_NPCS,
  clampToMap,
  createDefaultHotbar,
  distance2D,
  expRequiredForParagon,
  expToNextLevel,
  hasAnyAutoDisposeRule,
  isAutoLootItemAllowed,
  isInsideSafeZone,
  isLevelLockedByTier,
  parsePersistedAutoSettings,
  resolveMapMovement,
  sanitizeAutoSettingsPatch,
  sanitizeHotbarConfig,
  scaleMonsterTemplateForParagonTier,
  type AnyQigongId,
  type AnySkillId,
  type AttackRequestMessage,
  type AutoSettings,
  type BatchSalvageMaxRarity,
  type CloakDye,
  type CombatEvent,
  type CosmeticOverrides,
  type EquipmentSlot,
  type Faction,
  type Gender,
  type GuildRank,
  type HotbarConfig,
  type ItemInstance,
  type LeaderboardCategory,
  type MapId,
  type MoveInputMessage,
  type ParagonAllocation,
  type PlayerInspectDTO,
  type PlayerSelfSnapshot,
  type SectId,
  type ZoneJoinOptions,
  ALL_SKILLS,
  SECT_CONFIGS,
} from '@inksnow/shared';
import { verifyToken } from '../auth/jwt.js';
import type { GameRepository } from '../db/repository.js';
import { LootSchema, MonsterSchema, PlayerSchema, ZoneState } from '../schema/ZoneState.js';
import type { ChatBus } from '../services/chatBus.js';
import type { EndgameService } from '../services/endgameService.js';
import type { PartyManager } from '../services/partyManager.js';
import {
  SlidingWindowRateLimiter,
  sanitizeMoveInput,
} from '../services/rateLimiter.js';
import type { SessionRegistry } from '../services/sessionRegistry.js';
import type { SocialService } from '../services/socialService.js';
import {
  collectActiveQuestItemIds,
  processAutoDisposeItem,
} from '../systems/AutoHuntSystem.js';
import {
  activatePlayerRage,
  clearPlayerAutoHunt,
  executePlayerAttack,
  handleMonsterHitPlayer,
  tickPlayerBuffsAndAuto,
  toggleQinggong,
} from '../systems/CombatSystem.js';
import {
  batchSalvageEquipment,
  craftEnhanceStoneFromFragments,
  enhanceEquipment,
  inheritEnhancement,
  persistFullPlayer,
  rerollEquipmentAffix,
  salvageEquipment,
} from '../systems/ForgeSystem.js';
import { executeGmCommand } from '../systems/GmCommandSystem.js';
import { addInventoryById } from '../systems/InventoryHelper.js';
import { distributeMonsterKillRewards } from '../systems/LootSystem.js';
import {
  killMonster,
  spawnMonstersForMap,
  tickMonsters,
} from '../systems/MonsterAISystem.js';
import { togglePkMode } from '../systems/PkSystem.js';
import {
  allocateParagon,
  recalculatePlayerStats,
  resetParagon,
  resetQigong,
  respawnPlayerAtSafeZone,
  upgradeQigong,
} from '../systems/ProgressionSystem.js';
import {
  acceptQuest,
  advanceTalkQuest,
  chooseFaction,
  completeQuest,
} from '../systems/QuestSystem.js';
import {
  buyShopItem,
  canStartRecallSkill,
  canSwitchToMap,
  completeRecallSkill,
  dyeCloak,
  equipInventoryItem,
  healAtNpc,
  isPlayerInCombat,
  sellInventoryItem,
  sellJunkInventoryItems,
  setHideCloak,
  tickMeditationAndSafeRegen,
  toggleItemLock,
  unequipSlot,
  useConsumableItem,
} from '../systems/ShopAndDyeSystem.js';
import {
  addStallItem,
  buildStallSnapshot,
  buyStallItem,
  closeStall,
  listActiveStalls,
  openStall,
  removeStallItem,
} from '../systems/StallSystem.js';
import { SpatialGrid } from '../systems/SpatialGrid.js';
import type {
  RoomActionContext,
  ServerLootRuntime,
  ServerMonsterRuntime,
  ServerPlayerRuntime,
} from '../systems/types.js';

export interface ZoneRoomDeps {
  repo: GameRepository;
  jwtSecret: string;
  sessions: SessionRegistry;
  parties: PartyManager;
  chat: ChatBus;
  social: SocialService;
  endgame: EndgameService;
  enableGmCommands?: boolean;
  onRoomTickSample?: (
    roomId: string,
    mapId: string,
    paragonTier: number,
    tickMs: number,
    playerCount: number,
  ) => void;
  onRoomDisposed?: (roomId: string) => void;
}

let roomDeps: ZoneRoomDeps | null = null;

export function bindZoneRoomDeps(deps: ZoneRoomDeps): void {
  roomDeps = deps;
}

export class ZoneRoom extends Room<ZoneState, { mapId: MapId; paragonTier?: number }> {
  private mapId: MapId = DEFAULT_MAP_ID;
  private paragonTier = 0;
  private runtimes = new Map<string, ServerPlayerRuntime>();
  private monsters = new Map<string, ServerMonsterRuntime>();
  private loots = new Map<string, ServerLootRuntime>();
  private grid = new SpatialGrid();
  private combatEventBuffer: CombatEvent[] = [];
  private visibleEntitiesBySession = new Map<string, Set<string>>();
  private wsRateLimiter = new SlidingWindowRateLimiter();
  private aoiCursor = 0;
  private lastFlushedAtBySession = new Map<string, number>();

  private get deps(): ZoneRoomDeps {
    if (!roomDeps) {
      throw new Error('ZoneRoom dependencies are not initialized');
    }
    return roomDeps;
  }

  onCreate(options: { mapId?: MapId; paragonTier?: number }): void {
    const requestedMap = options?.mapId;
    this.mapId =
      requestedMap && WORLD_MAPS[requestedMap] ? requestedMap : DEFAULT_MAP_ID;
    this.paragonTier =
      this.mapId === 'paragon_realm'
        ? Math.max(1, Math.min(999, Math.floor(Number(options?.paragonTier ?? 1))))
        : 0;
    this.autoDispose = false;
    this.maxClients = 300;
    this.patchRate = SERVER_PATCH_MS;

    const state = new ZoneState();
    state.mapId = this.mapId;
    state.paragonTier = this.paragonTier;
    state.serverTime = Date.now();
    this.setState(state);

    const spawned = spawnMonstersForMap(this.mapId, Math.random, this.paragonTier);
    this.monsters = spawned.runtimes;
    for (const [id, mSchema] of spawned.schemas.entries()) {
      state.monsters.set(id, mSchema);
      this.grid.upsert({ id, kind: 'monster', x: mSchema.x, z: mSchema.z });
    }

    this.registerMessageHandlers();

    this.setSimulationInterval((deltaTime) => {
      this.simulationTick(deltaTime);
    }, SERVER_SIM_MS);
  }

  onAuth(_client: Client, options: Partial<ZoneJoinOptions>) {
    const token = String(options?.token ?? '');
    const characterId = String(options?.characterId ?? '');
    const claims = token ? verifyToken(token, this.deps.jwtSecret) : null;
    if (!claims) {
      throw new Error('登录凭证无效或已过期');
    }

    const full = this.deps.repo.loadFullCharacter(characterId);
    if (!full || full.row.accountId !== claims.accountId) {
      throw new Error('角色不存在或无权使用');
    }
    return full;
  }

  async onJoin(
    client: Client,
    _options: unknown,
    auth: NonNullable<ReturnType<GameRepository['loadFullCharacter']>>,
  ): Promise<void> {
    await this.deps.sessions.register({
      accountId: auth.row.accountId,
      characterId: auth.row.id,
      sessionId: client.sessionId,
      disconnect: (code, reason) => {
        client.leave(code, reason);
      },
      flushSave: () => {
        this.detachRuntime(client.sessionId);
      },
    });

    if (!this.deps.sessions.isActive(client.sessionId)) {
      return;
    }

    const fresh = this.deps.repo.loadFullCharacter(auth.row.id);
    if (!fresh || fresh.row.accountId !== auth.row.accountId) {
      this.deps.sessions.unregister(client.sessionId);
      client.leave(4002, '角色不存在或无权使用');
      return;
    }

    const { row, paragon, qigong, items, quests } = fresh;
    const equipped: Partial<Record<EquipmentSlot, ItemInstance>> = {};
    const inventory: ItemInstance[] = [];
    for (const item of items) {
      if (item.equippedSlot) {
        equipped[item.equippedSlot] = item;
      } else {
        inventory.push(item);
      }
    }

    const spawn = WORLD_MAPS[this.mapId].spawnPoint;
    const rawPos =
      row.mapId === this.mapId ? clampToMap(this.mapId, row.x, row.z) : spawn;
    const clamped = resolveMapMovement(this.mapId, rawPos.x, rawPos.z, rawPos.x, rawPos.z);

    let cosmeticOverrides: CosmeticOverrides = {};
    try {
      cosmeticOverrides = JSON.parse(row.cosmeticOverridesJson || '{}') as CosmeticOverrides;
    } catch {
      cosmeticOverrides = {};
    }

    const sectId = (row.sect as SectId) || 'blade';
    let parsedHotbar: unknown = null;
    if (row.hotbarJson) {
      try {
        parsedHotbar = JSON.parse(row.hotbarJson);
      } catch {
        parsedHotbar = null;
      }
    }
    const hotbar = sanitizeHotbarConfig(
      parsedHotbar,
      sectId,
      row.level,
      row.jobTier,
    );
    if (!row.hotbarJson) {
      this.deps.repo.saveCharacterHotbar(row.id, hotbar);
    }

    const runtime: ServerPlayerRuntime = {
      sessionId: client.sessionId,
      client,
      accountId: row.accountId,
      characterId: row.id,
      name: row.name,
      sect: sectId,
      gender: (row.gender === 'female' ? 'female' : 'male') as Gender,
      faction: (row.faction as Faction) || 'none',
      jobTier: row.jobTier,
      level: row.level,
      exp: row.exp,
      paragonLevel: row.paragonLevel,
      paragonExp: row.paragonExp,
      paragonPoints: row.paragonPoints,
      paragon,
      qigongPoints: row.qigongPoints,
      qigong,
      gold: row.gold,
      mapId: this.mapId,
      x: clamped.x,
      z: clamped.z,
      yaw: 0,
      hp: Math.max(1, row.hp),
      mp: Math.max(0, row.mp),
      rage: row.rage,
      isRageActive: false,
      rageEndsAt: 0,
      isQinggongActive: false,
      lastQinggongDrainAt: 0,
      isMeditating: false,
      isDancing: false,
      lastMeditateTickAt: 0,
      lastCombatAt: 0,
      battleShoutBuffEndsAt: 0,
      shieldHp: 0,
      shieldEndsAt: 0,
      guaranteedCritEndsAt: 0,
      dodgeCounterEndsAt: 0,
      pkMode: row.pkMode === 1,
      pkEnabledAt: row.pkEnabledAt,
      cloakDye: (row.cloakDye as CloakDye) || 'default',
      hideCloak: row.hideCloak === 1,
      cosmeticOverrides,
      activeTitle: row.activeTitle || '初入青墨',
      equipped,
      inventory,
      quests,
      cooldowns: {},
      stats: null as never,
      hotbar,
      autoSettings: parsePersistedAutoSettings(row.autoSettingsJson),
      autoTargetMonsterId: null,
      lastAutoAttackAt: 0,
      lastAutoPotionAt: 0,
      partyId: null,
      pendingMove: null,
      stall: null,
      activeCast: null,
      recallCooldownEndsAt: 0,
      dirty: row.mapId !== this.mapId,
      isDead: false,
    };

    recalculatePlayerStats(runtime);
    runtime.hp = Math.min(runtime.stats.maxHp, Math.max(1, row.hp));
    runtime.mp = Math.min(runtime.stats.maxMp, Math.max(0, row.mp));

    this.deps.chat.registerClient(runtime.characterId, client);
    this.deps.parties.registerOnlinePlayer({
      characterId: runtime.characterId,
      name: runtime.name,
      sect: runtime.sect,
      level: runtime.level,
      paragonLevel: runtime.paragonLevel,
      faction: runtime.faction,
      mapId: runtime.mapId,
      hp: runtime.hp,
      maxHp: runtime.stats.maxHp,
      mp: runtime.mp,
      maxMp: runtime.stats.maxMp,
      x: Number(runtime.x.toFixed(1)),
      z: Number(runtime.z.toFixed(1)),
      client,
      onPartyChanged: (pid) => {
        runtime.partyId = pid;
        const playerSchema = this.state.players.get(client.sessionId);
        if (playerSchema) playerSchema.partyId = pid ?? '';
      },
    });

    const schema = new PlayerSchema();
    this.applyRuntimeToPlayerSchema(runtime, schema);

    client.view = new StateView();
    this.visibleEntitiesBySession.set(client.sessionId, new Set());
    this.runtimes.set(client.sessionId, runtime);
    this.state.players.set(client.sessionId, schema);
    this.grid.upsert({
      id: runtime.characterId,
      kind: 'player',
      x: runtime.x,
      z: runtime.z,
    });

    this.refreshAoiForAllClients();
    this.sendSelfSnapshot(runtime);
  }

  onLeave(client: Client): void {
    this.detachRuntime(client.sessionId);
  }

  onDispose(): void {
    for (const sessionId of Array.from(this.runtimes.keys())) {
      this.detachRuntime(sessionId, true);
    }
    this.runtimes.clear();
    this.visibleEntitiesBySession.clear();
    this.lastFlushedAtBySession.clear();
    this.deps.onRoomDisposed?.(this.roomId);
  }

  private createActionContext(): RoomActionContext {
    return {
      mapId: this.mapId,
      paragonTier: this.paragonTier,
      now: () => Date.now(),
      players: this.runtimes,
      monsters: this.monsters,
      loots: this.loots,
      emitCombatEvent: (ev) => {
        this.combatEventBuffer.push(ev);
      },
      sendNotice: (player, message) => {
        player.client.send('system_notice', { level: 'info', message });
      },
      sendError: (player, message) => {
        player.client.send('system_notice', { level: 'error', message });
      },
      syncPlayerState: (player, flushImmediate) => {
        const schema = this.state.players.get(player.sessionId);
        if (schema) this.applyRuntimeToPlayerSchema(player, schema);
        this.deps.parties.updateMemberStats(player.characterId, {
          sect: player.sect,
          level: player.level,
          paragonLevel: player.paragonLevel,
          faction: player.faction,
          mapId: player.mapId,
          hp: player.hp,
          maxHp: player.stats.maxHp,
          mp: player.mp,
          maxMp: player.stats.maxMp,
          x: Number(player.x.toFixed(1)),
          z: Number(player.z.toFixed(1)),
        });
        this.sendSelfSnapshot(player);
        if (flushImmediate) {
          persistFullPlayer(this.deps.repo, player);
        }
      },
    };
  }

  private registerMessageHandlers(): void {
    const handle = <T>(
      type: string,
      fn: (player: ServerPlayerRuntime, payload: T, ctx: RoomActionContext) => void,
    ) => {
      this.onMessage(type, (client, payload: T) => {
        const player = this.runtimes.get(client.sessionId);
        if (!player) return;
        fn(player, payload, this.createActionContext());
      });
    };

    handle<MoveInputMessage>('move_input', (player, payload, ctx) => {
      if (!payload || player.isDead) return;
      if (!this.wsRateLimiter.consume(`move:${player.characterId}`, 50, 1000).allowed) {
        return;
      }
      const clean = sanitizeMoveInput(payload);
      if (!clean.ok) {
        this.deps.repo.writeAuditLog(player.characterId, 'anticheat_malformed_move', {
          raw: payload,
        });
        return;
      }
      const { dx, dz, yaw } = clean;
      const len = Math.hypot(dx, dz);
      if (player.stall) {
        player.pendingMove = null;
        if (len > 0.05) {
          const now = Date.now();
          if (now - (player.lastStallMoveWarnAt ?? 0) > 2000) {
            player.lastStallMoveWarnAt = now;
            ctx.sendError(player, '摆摊中无法移动，请先收摊');
          }
        }
        return;
      }
      if (len > 0.05 && player.autoSettings.autoHunt) {
        clearPlayerAutoHunt(player);
        this.sendSelfSnapshot(player);
      }
      if (len > 0.05) {
        if (player.activeCast) {
          this.cancelActiveCast(player, ctx);
        }
        player.isMeditating = false;
        player.isDancing = false;
      }
      if (len <= 0.001) {
        player.pendingMove = null;
        player.yaw = yaw;
        return;
      }
      player.pendingMove = {
        dx,
        dz,
        yaw,
        updatedAt: Date.now(),
      };
    });

    handle<AttackRequestMessage>('attack', (player, payload, ctx) => {
      if (!payload) return;
      if (player.stall) {
        ctx.sendError(player, '摆摊中无法出招，请先收摊');
        return;
      }
      if (player.activeCast) {
        this.cancelActiveCast(player, ctx);
      }
      player.isDancing = false;
      const res = executePlayerAttack({
        ctx,
        monsterSchemas: this.state.monsters,
        attacker: player,
        targetType: payload.targetType,
        targetId: payload.targetId,
        skillId: payload.skillId,
        hooks: {
          onMonsterKilled: (m, killer) => this.handleMonsterKilled(m, killer, ctx),
        },
      });
      if (!res.ok && res.message) {
        ctx.sendError(player, res.message);
      }
    });

    handle<{ skillId?: AnySkillId }>('toggle_skill', (player, payload, ctx) => {
      if (!payload?.skillId || ALL_SKILLS[payload.skillId]?.isToggle) {
        const res = toggleQinggong(player);
        ctx.syncPlayerState(player);
        if (res.message) ctx.sendNotice(player, res.message);
      }
    });

    handle('activate_rage', (player, _p, ctx) => {
      const res = activatePlayerRage(ctx, player);
      if (res.message) {
        if (res.ok) ctx.sendNotice(player, res.message);
        else ctx.sendError(player, res.message);
      }
    });

    handle('meditate', (player, _p, ctx) => {
      if (player.isDead) return;
      if (player.stall) {
        ctx.sendError(player, '摆摊中请先收摊');
        return;
      }
      if (player.activeCast) {
        this.cancelActiveCast(player, ctx);
      }
      if (!player.isMeditating && isPlayerInCombat(player, Date.now(), this.monsters.values())) {
        ctx.sendError(player, '战斗中无法打坐调息，请先脱离战斗');
        return;
      }
      player.isMeditating = !player.isMeditating;
      if (player.isMeditating) {
        player.isDancing = false;
        clearPlayerAutoHunt(player);
      }
      ctx.syncPlayerState(player);
      ctx.sendNotice(
        player,
        player.isMeditating ? '开始打坐调息，气血与内力快速回复中' : '结束打坐调息',
      );
    });

    handle('dance', (player, _p, ctx) => {
      if (player.isDead) return;
      if (player.stall) {
        ctx.sendError(player, '摆摊中请先收摊');
        return;
      }
      if (player.activeCast) {
        this.cancelActiveCast(player, ctx);
      }
      player.isDancing = !player.isDancing;
      if (player.isDancing) {
        player.isMeditating = false;
        clearPlayerAutoHunt(player);
      }
      ctx.syncPlayerState(player);
      ctx.sendNotice(
        player,
        player.isDancing ? '翩翩起舞，尽显江湖风采' : '收势停舞',
      );
    });

    handle<{ npcId: string }>('npc_interact', (player, payload, ctx) => {
      const npc = WORLD_NPCS[payload?.npcId];
      if (!npc || npc.mapId !== this.mapId) {
        ctx.sendError(player, '未找到该 NPC');
        return;
      }
      const changed = advanceTalkQuest(player, npc.id);
      if (changed) {
        ctx.syncPlayerState(player);
      }
      player.client.send('npc_dialogue', {
        npcId: npc.id,
        name: npc.name,
        title: npc.title,
        greeting: npc.greeting,
        services: npc.services,
      });
    });

    handle<{ questId: string }>('accept_quest', (player, payload, ctx) => {
      const res = acceptQuest(this.deps.repo, player, payload?.questId);
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ questId: string; npcId: string }>('complete_quest', (player, payload, ctx) => {
      const prevJobTier = player.jobTier;
      const res = completeQuest({
        repo: this.deps.repo,
        player,
        questId: payload?.questId,
        npcId: payload?.npcId,
        emitLevelUp: (lv, isParagon) => {
          ctx.emitCombatEvent({
            id: crypto.randomUUID(),
            mapId: this.mapId,
            kind: 'levelup',
            sourceId: player.characterId,
            x: player.x,
            z: player.z,
            label: isParagon ? `巅峰 Lv.${lv}` : `Lv.${lv}!`,
          });
        },
      });
      if (res.ok && player.jobTier > prevJobTier) {
        ctx.emitCombatEvent({
          id: crypto.randomUUID(),
          mapId: this.mapId,
          kind: 'levelup',
          sourceId: player.characterId,
          x: player.x,
          z: player.z,
          label: '转职突破 · 战袍焕新！',
        });
      }
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ faction: 'righteous' | 'evil' }>('choose_faction', (player, payload, ctx) => {
      if (payload?.faction !== 'righteous' && payload?.faction !== 'evil') return;
      const res = chooseFaction(this.deps.repo, player, payload.faction);
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ qigongId: AnyQigongId }>('upgrade_qigong', (player, payload, ctx) => {
      const res = upgradeQigong(player, payload?.qigongId);
      ctx.syncPlayerState(player, true);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle('reset_qigong', (player, _p, ctx) => {
      const res = resetQigong(player);
      ctx.syncPlayerState(player, true);
      ctx.sendNotice(player, res.message);
    });

    handle<{ stat: keyof ParagonAllocation; points?: number }>(
      'allocate_paragon',
      (player, payload, ctx) => {
        if (!payload?.stat) return;
        const res = allocateParagon(player, payload.stat, payload.points);
        ctx.syncPlayerState(player, true);
        if (res.ok) ctx.sendNotice(player, res.message);
        else ctx.sendError(player, res.message);
      },
    );

    handle('reset_paragon', (player, _p, ctx) => {
      const res = resetParagon(player);
      ctx.syncPlayerState(player, true);
      ctx.sendNotice(player, res.message);
    });

    handle<{
      itemUid: string;
      useProtectCharm?: boolean;
      luckCharmItemId?: 'luck_charm_small' | 'luck_charm_mid' | 'luck_charm_large' | null;
    }>('enhance', (player, payload, ctx) => {
      const res = enhanceEquipment({
        repo: this.deps.repo,
        player,
        itemUid: payload?.itemUid,
        useProtectCharm: payload?.useProtectCharm,
        luckCharmItemId: payload?.luckCharmItemId,
      });
      player.client.send('enhance_result', {
        itemUid: payload?.itemUid,
        ...res,
      });
      ctx.syncPlayerState(player);
    });

    handle<Partial<HotbarConfig>>('update_hotbar', (player, payload, ctx) => {
      const candidate = {
        skills: Array.isArray(payload?.skills) ? payload.skills : player.hotbar.skills,
        mpPotionId: payload?.mpPotionId ?? player.hotbar.mpPotionId,
        hpPotionId: payload?.hpPotionId ?? player.hotbar.hpPotionId,
      };
      const nextHotbar = sanitizeHotbarConfig(
        candidate,
        player.sect,
        player.level,
        player.jobTier,
      );
      player.hotbar = nextHotbar;
      this.deps.repo.saveCharacterHotbar(player.characterId, nextHotbar);
      ctx.syncPlayerState(player);
    });

    handle<{ sourceUid: string; targetUid: string }>('inherit', (player, payload, ctx) => {
      const res = inheritEnhancement({
        repo: this.deps.repo,
        player,
        sourceUid: payload?.sourceUid,
        targetUid: payload?.targetUid,
      });
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ itemUid: string }>('salvage', (player, payload, ctx) => {
      const res = salvageEquipment({
        repo: this.deps.repo,
        player,
        itemUid: payload?.itemUid,
      });
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ maxRarity?: BatchSalvageMaxRarity; otherSectOnly?: boolean }>(
      'batch_salvage',
      (player, payload, ctx) => {
        const res = batchSalvageEquipment({
          repo: this.deps.repo,
          player,
          maxRarity: payload?.maxRarity,
          otherSectOnly: payload?.otherSectOnly,
        });
        ctx.syncPlayerState(player);
        if (res.ok) ctx.sendNotice(player, res.message);
        else ctx.sendError(player, res.message);
      },
    );

    handle<{ count?: number }>('craft_stone', (player, payload, ctx) => {
      const count =
        typeof payload?.count === 'number' && Number.isFinite(payload.count)
          ? Math.max(1, Math.min(999, Math.floor(payload.count)))
          : 1;
      const res = craftEnhanceStoneFromFragments(this.deps.repo, player, count);
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ itemUid: string; slotIndex: number }>(
      'reroll_affix',
      (player, payload, ctx) => {
        const res = rerollEquipmentAffix({
          repo: this.deps.repo,
          player,
          itemUid: payload?.itemUid,
          slotIndex: payload?.slotIndex,
        });
        ctx.syncPlayerState(player);
        if (res.ok) ctx.sendNotice(player, res.message);
        else ctx.sendError(player, res.message);
      },
    );

    handle<{ npcId: string; itemId: string; quantity?: number }>(
      'buy_item',
      (player, payload, ctx) => {
        const res = buyShopItem({
          repo: this.deps.repo,
          player,
          npcId: payload?.npcId,
          itemId: payload?.itemId,
          quantity: payload?.quantity,
        });
        ctx.syncPlayerState(player);
        if (res.ok) ctx.sendNotice(player, res.message);
        else ctx.sendError(player, res.message);
      },
    );

    handle<{ itemUid: string; locked?: boolean }>(
      'toggle_item_lock',
      (player, payload, ctx) => {
        const res = toggleItemLock({
          repo: this.deps.repo,
          player,
          itemUid: payload?.itemUid,
          locked: payload?.locked,
        });
        ctx.syncPlayerState(player);
        if (res.ok) ctx.sendNotice(player, res.message);
        else ctx.sendError(player, res.message);
      },
    );

    handle<{ itemUid: string; quantity?: number }>('sell_item', (player, payload, ctx) => {
      const res = sellInventoryItem({
        repo: this.deps.repo,
        player,
        itemUid: payload?.itemUid,
        quantity: payload?.quantity,
      });
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle('sell_junk_items', (player, _payload, ctx) => {
      const res = sellJunkInventoryItems({
        repo: this.deps.repo,
        player,
      });
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ itemUid: string }>('equip_item', (player, payload, ctx) => {
      const res = equipInventoryItem({
        repo: this.deps.repo,
        player,
        itemUid: payload?.itemUid,
      });
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ slot: EquipmentSlot }>('unequip_slot', (player, payload, ctx) => {
      const res = unequipSlot({
        repo: this.deps.repo,
        player,
        slot: payload?.slot,
      });
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle('cast_recall', (player, _payload, ctx) => {
      if (player.activeCast?.kind === 'recall') {
        ctx.sendNotice(player, '正在吟唱回城，请保持原地不动');
        return;
      }
      const now = Date.now();
      const check = canStartRecallSkill(player, now, this.monsters.values());
      if (!check.ok) {
        ctx.sendError(player, check.message ?? '无法施展回城');
        return;
      }
      player.pendingMove = null;
      player.isMeditating = false;
      player.isDancing = false;
      clearPlayerAutoHunt(player);
      player.activeCast = {
        kind: 'recall',
        label: '回城吟唱中',
        startedAt: now,
        endsAt: now + RECALL_SKILL_CAST_MS,
      };
      ctx.syncPlayerState(player);
      ctx.sendNotice(player, '开始施展回城（5秒），移动、出招或进入战斗将打断');
    });

    handle<{ itemId: string }>('use_item', (player, payload, ctx) => {
      const itemId = String(payload?.itemId ?? '');
      const res = useConsumableItem({
        repo: this.deps.repo,
        player,
        itemId,
      });
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ dye: CloakDye }>('dye_cloak', (player, payload, ctx) => {
      const res = dyeCloak({
        repo: this.deps.repo,
        player,
        dye: payload?.dye,
      });
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ hide: boolean }>('set_hide_cloak', (player, payload, ctx) => {
      const res = setHideCloak({
        repo: this.deps.repo,
        player,
        hide: Boolean(payload?.hide),
      });
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ npcId: string }>('heal_at_npc', (player, payload, ctx) => {
      const res = healAtNpc(player, payload?.npcId);
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ targetMapId: MapId; paragonTier?: number }>('switch_map', (player, payload, ctx) => {
      if (player.stall) {
        ctx.sendError(player, '摆摊中无法跨图传送，请先收摊');
        return;
      }
      const check = canSwitchToMap(player, payload?.targetMapId);
      if (!check.ok) {
        ctx.sendError(player, check.reason ?? '无法前往目标地图');
        return;
      }
      this.performMapTransfer(player, payload.targetMapId, payload?.paragonTier);
    });

    handle('respawn', (player, _p, ctx) => {
      if (!player.isDead) return;
      respawnPlayerAtSafeZone(player);
      this.grid.upsert({ id: player.characterId, kind: 'player', x: player.x, z: player.z });
      ctx.syncPlayerState(player, true);
      ctx.sendNotice(player, '已在安全广场调息复原，气血内力全满');
    });

    handle('client_ready', (player) => {
      this.deps.endgame.ensureWelcomeMail(player.characterId);
      this.sendSelfSnapshot(player);
      this.pushSocialAndGuildSnapshot(player.characterId);
      this.pushEndgameSnapshot(player);
      this.refreshAoiForAllClients();
    });

    handle<{ lootId?: string }>('pickup_loot', (player, payload, ctx) => {
      const res = this.pickupNearbyLoot(player, payload?.lootId);
      if (res.ok) {
        ctx.syncPlayerState(player, true);
        if (res.message) ctx.sendNotice(player, res.message);
      } else if (res.message) {
        ctx.sendError(player, res.message);
      }
    });

    handle<Partial<AutoSettings>>('update_auto_settings', (player, payload, ctx) => {
      const sanitized = sanitizeAutoSettingsPatch(player.autoSettings, payload);
      player.autoSettings = {
        ...sanitized,
        autoHunt: player.autoSettings.autoHunt,
      };
      if (typeof payload?.autoHunt === 'boolean') {
        if (payload.autoHunt && player.stall) {
          ctx.sendError(player, '摆摊中无法开启挂机，请先收摊');
        } else if (payload.autoHunt && isInsideSafeZone(this.mapId, player.x, player.z)) {
          ctx.sendError(player, '安全区内无法开启自动打怪，请先离开广场安全区');
        } else {
          if (payload.autoHunt) {
            if (player.activeCast) {
              this.cancelActiveCast(player, ctx);
            }
            if (!player.autoSettings.autoHunt || !player.autoHuntOrigin) {
              player.autoHuntOrigin = { x: player.x, z: player.z };
            }
            player.autoHuntReturning = false;
            player.autoSettings.autoHunt = true;
          } else {
            clearPlayerAutoHunt(player);
          }
        }
      }
      persistFullPlayer(this.deps.repo, player);
      ctx.syncPlayerState(player);
    });

    handle<Partial<HotbarConfig>>('update_hotbar', (player, payload, ctx) => {
      const candidate = {
        skills: Array.isArray(payload?.skills) ? payload.skills : player.hotbar.skills,
        mpPotionId: payload?.mpPotionId ?? player.hotbar.mpPotionId,
        hpPotionId: payload?.hpPotionId ?? player.hotbar.hpPotionId,
      };
      const nextHotbar = sanitizeHotbarConfig(
        candidate,
        player.sect,
        player.level,
        player.jobTier,
      );
      player.hotbar = nextHotbar;
      this.deps.repo.saveCharacterHotbar(player.characterId, nextHotbar);
      ctx.syncPlayerState(player);
    });

    handle<{ channel?: 'world' | 'party' | 'guild'; content: string }>(
      'chat',
      (player, payload, ctx) => {
        const text = String(payload?.content ?? '').trim();
        if (!text) return;

        if (text === '/dance' || text === '/跳舞') {
          if (player.isDead) return;
          if (player.stall) {
            ctx.sendError(player, '摆摊中请先收摊');
            return;
          }
          player.isDancing = !player.isDancing;
          if (player.isDancing) {
            player.isMeditating = false;
            clearPlayerAutoHunt(player);
          }
          ctx.syncPlayerState(player);
          ctx.sendNotice(
            player,
            player.isDancing ? '翩翩起舞，尽显江湖风采' : '收势停舞',
          );
          return;
        }

        if (text.startsWith('/gm')) {
          const gmRes = executeGmCommand({
            enabled: this.deps.enableGmCommands ?? true,
            repo: this.deps.repo,
            player,
            rawText: text,
          });
          if (gmRes.switchMapTo) {
            this.performMapTransfer(player, gmRes.switchMapTo, gmRes.switchParagonTier);
          } else {
            this.grid.upsert({
              id: player.characterId,
              kind: 'player',
              x: player.x,
              z: player.z,
            });
            ctx.syncPlayerState(player);
            this.refreshAoiForAllClients();
          }
          if (gmRes.chatLines && gmRes.chatLines.length > 0) {
            player.client.send('chat_message', {
              message: {
                id: `gm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                channel: 'system',
                senderId: 'gm_system',
                senderName: 'GM帮助',
                content: `\n${gmRes.chatLines.join('\n')}`,
                timestamp: Date.now(),
              },
            });
          }
          const toastText = gmRes.noticeMessage ?? gmRes.message;
          if (gmRes.ok) ctx.sendNotice(player, toastText);
          else ctx.sendError(player, toastText);
          return;
        }

        if (!this.wsRateLimiter.consume(`chat:${player.characterId}`, 12, 5000).allowed) {
          ctx.sendError(player, '发言过于频繁，请稍后再试');
          return;
        }
        const safeText = text.slice(0, 200);
        if (payload?.channel === 'party') {
          const partyRes = this.deps.chat.sendParty({
            parties: this.deps.parties,
            partyId: player.partyId,
            senderId: player.characterId,
            senderName: player.name,
            faction: player.faction,
            content: safeText,
          });
          if (!partyRes.ok && partyRes.error) {
            ctx.sendError(player, partyRes.error);
          }
        } else if (payload?.channel === 'guild') {
          const guildRef = this.deps.social.getGuildMemberIdsForCharacter(
            player.characterId,
          );
          if (!guildRef) {
            ctx.sendError(player, '当前未加入任何帮派，无法发送帮派频道消息');
            return;
          }
          this.deps.chat.sendGuild({
            memberIds: guildRef.memberIds,
            senderId: player.characterId,
            senderName: player.name,
            faction: player.faction,
            content: safeText,
          });
        } else {
          this.deps.chat.sendWorld({
            senderId: player.characterId,
            senderName: player.name,
            faction: player.faction,
            content: safeText,
            shouldSkipRecipient: (recipientId) =>
              this.deps.social.isBlockedBy(recipientId, player.characterId),
          });
        }
      },
    );

    handle<{ enable: boolean }>('toggle_pk', (player, payload, ctx) => {
      const res = togglePkMode({
        repo: this.deps.repo,
        player,
        enable: Boolean(payload?.enable),
        now: ctx.now(),
      });
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle('party_create', (player, _p, ctx) => {
      const res = this.deps.parties.createParty(player.characterId);
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ target: string }>('party_invite', (player, payload, ctx) => {
      const res = this.deps.parties.invitePlayer(
        player.characterId,
        String(payload?.target ?? '').trim(),
      );
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ partyId?: string }>('party_accept', (player, payload, ctx) => {
      const res = this.deps.parties.acceptInvite(player.characterId, payload?.partyId);
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle('party_decline', (player, _p, ctx) => {
      const res = this.deps.parties.declineInvite(player.characterId);
      ctx.sendNotice(player, res.message);
    });

    handle('party_leave', (player, _p, ctx) => {
      const res = this.deps.parties.leaveParty(player.characterId);
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ characterId: string }>('party_kick', (player, payload, ctx) => {
      const res = this.deps.parties.kickMember(player.characterId, payload?.characterId);
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ characterId: string }>('party_transfer', (player, payload, ctx) => {
      const res = this.deps.parties.transferLeader(player.characterId, payload?.characterId);
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ title?: string }>('stall_open', (player, payload, ctx) => {
      if (player.activeCast) {
        this.cancelActiveCast(player, ctx);
      }
      const res = openStall(player, payload?.title);
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle('stall_close', (player, _p, ctx) => {
      const res = closeStall(this.deps.repo, player);
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle<{ itemUid: string; price: number; quantity?: number }>(
      'stall_add_item',
      (player, payload, ctx) => {
        const res = addStallItem({
          repo: this.deps.repo,
          player,
          itemUid: String(payload?.itemUid ?? ''),
          price: Number(payload?.price ?? 0),
          quantity: payload?.quantity,
        });
        ctx.syncPlayerState(player);
        if (res.ok) ctx.sendNotice(player, res.message);
        else ctx.sendError(player, res.message);
      },
    );

    handle<{ slotIndex: number }>('stall_remove_item', (player, payload, ctx) => {
      const res = removeStallItem({
        repo: this.deps.repo,
        player,
        slotIndex: Number(payload?.slotIndex ?? -1),
      });
      ctx.syncPlayerState(player);
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
    });

    handle('stall_list', (player) => {
      player.client.send('stall_list', {
        stalls: listActiveStalls(this.runtimes.values()),
      });
    });

    handle<{ ownerCharacterId: string }>('stall_inspect', (player, payload, ctx) => {
      const ownerId = String(payload?.ownerCharacterId ?? '');
      let seller: ServerPlayerRuntime | undefined;
      for (const p of this.runtimes.values()) {
        if (p.characterId === ownerId) {
          seller = p;
          break;
        }
      }
      const stall = seller ? buildStallSnapshot(seller) : null;
      if (!stall) {
        ctx.sendError(player, '未找到该摊位或摊主已收摊');
      }
      player.client.send('stall_data', { stall });
    });

    handle<{ characterId: string }>('inspect_player', (player, payload, ctx) => {
      const targetCharId = String(payload?.characterId ?? '').trim();
      if (!targetCharId) {
        ctx.sendError(player, '请选择要查看的侠客');
        return;
      }
      let target: ServerPlayerRuntime | undefined;
      for (const p of this.runtimes.values()) {
        if (p.characterId === targetCharId) {
          target = p;
          break;
        }
      }
      if (!target) {
        ctx.sendError(player, '目标侠客不在附近或已离开当前场景');
        return;
      }
      const equipped: Partial<Record<EquipmentSlot, ItemInstance>> = {};
      for (const [slot, item] of Object.entries(target.equipped)) {
        if (item) {
          equipped[slot as EquipmentSlot] = {
            ...item,
            affixes: item.affixes.map((a) => ({ ...a })),
          };
        }
      }
      const profile: PlayerInspectDTO = {
        characterId: target.characterId,
        name: target.name,
        sect: target.sect,
        gender: target.gender,
        faction: target.faction,
        jobTier: target.jobTier,
        level: target.level,
        paragonLevel: target.paragonLevel,
        activeTitle: target.activeTitle,
        guildName: this.deps.social.getCharacterGuildName(target.characterId),
        hp: target.hp,
        maxHp: target.stats.maxHp,
        mp: target.mp,
        maxMp: target.stats.maxMp,
        pkMode: target.pkMode,
        hideCloak: target.hideCloak,
        cloakDye: target.cloakDye,
        partyId: target.partyId,
        stallTitle: target.stall?.title ?? null,
        equipped,
        stats: { ...target.stats },
      };
      player.client.send('player_inspect', { profile });
    });

    handle<{ ownerCharacterId: string; slotIndex: number }>(
      'stall_buy',
      (player, payload, ctx) => {
        const ownerId = String(payload?.ownerCharacterId ?? '');
        let seller: ServerPlayerRuntime | undefined;
        for (const p of this.runtimes.values()) {
          if (p.characterId === ownerId) {
            seller = p;
            break;
          }
        }
        if (!seller) {
          ctx.sendError(player, '摊主已离线或已收摊');
          player.client.send('stall_data', { stall: null });
          return;
        }
        const res = buyStallItem({
          repo: this.deps.repo,
          buyer: player,
          seller,
          slotIndex: Number(payload?.slotIndex ?? -1),
        });
        if (!res.ok) {
          ctx.sendError(player, res.message);
          player.client.send('stall_data', { stall: buildStallSnapshot(seller) });
          return;
        }
        ctx.syncPlayerState(player);
        ctx.syncPlayerState(seller);
        player.client.send('stall_data', { stall: buildStallSnapshot(seller) });
        ctx.sendNotice(player, res.message);
        if (res.sellerNotice) {
          ctx.sendNotice(seller, res.sellerNotice);
        }
      },
    );

    // ===== 好友、私聊、黑名单与帮派门庭 =====
    handle('social_sync', (player) => {
      this.pushSocialAndGuildSnapshot(player.characterId);
    });

    handle<{ targetName: string }>('friend_add', (player, payload, ctx) => {
      const res = this.deps.social.addFriend(
        player.characterId,
        String(payload?.targetName ?? ''),
      );
      if (res.ok) {
        ctx.sendNotice(player, res.message);
        this.pushSocialAndGuildSnapshot(player.characterId);
        if (res.targetId) {
          this.pushSocialAndGuildSnapshot(res.targetId);
          this.deps.chat.sendToCharacter(res.targetId, 'system_notice', {
            level: 'info',
            message: `「${player.name}」与你结为江湖好友`,
          });
        }
      } else {
        ctx.sendError(player, res.message);
      }
    });

    handle<{ characterId: string }>('friend_remove', (player, payload, ctx) => {
      const targetId = String(payload?.characterId ?? '');
      const res = this.deps.social.removeFriend(player.characterId, targetId);
      ctx.sendNotice(player, res.message);
      this.pushSocialAndGuildSnapshot(player.characterId);
      if (targetId) this.pushSocialAndGuildSnapshot(targetId);
    });

    handle<{ targetName: string }>('blacklist_add', (player, payload, ctx) => {
      const res = this.deps.social.addBlacklist(
        player.characterId,
        String(payload?.targetName ?? ''),
      );
      if (res.ok) {
        ctx.sendNotice(player, res.message);
        this.pushSocialAndGuildSnapshot(player.characterId);
        if (res.targetId) this.pushSocialAndGuildSnapshot(res.targetId);
      } else {
        ctx.sendError(player, res.message);
      }
    });

    handle<{ characterId: string }>('blacklist_remove', (player, payload, ctx) => {
      const res = this.deps.social.removeBlacklist(
        player.characterId,
        String(payload?.characterId ?? ''),
      );
      ctx.sendNotice(player, res.message);
      this.pushSocialAndGuildSnapshot(player.characterId);
    });

    handle<{ targetName: string; content: string }>(
      'whisper_send',
      (player, payload, ctx) => {
        if (!this.wsRateLimiter.consume(`chat:${player.characterId}`, 12, 5000).allowed) {
          ctx.sendError(player, '传音过于频繁，请稍后再试');
          return;
        }
        const cleanTarget = String(payload?.targetName ?? '').trim();
        const safeText = String(payload?.content ?? '').trim().slice(0, 200);
        if (!cleanTarget || !safeText) {
          ctx.sendError(player, '请填写收信人与私聊内容');
          return;
        }
        const target = this.deps.repo.findCharacterByName(cleanTarget);
        if (!target) {
          ctx.sendError(player, `未找到角色「${cleanTarget}」`);
          return;
        }
        if (
          this.deps.social.isBlockedBy(target.id, player.characterId) ||
          this.deps.social.isBlockedBy(player.characterId, target.id)
        ) {
          ctx.sendError(player, '存在黑名单屏蔽关系，私聊未能送达');
          return;
        }
        const res = this.deps.chat.sendWhisper({
          senderId: player.characterId,
          senderName: player.name,
          faction: player.faction,
          recipientId: target.id,
          recipientName: target.name,
          content: safeText,
        });
        if (!res.ok && res.error) {
          ctx.sendError(player, res.error);
        }
      },
    );

    handle('guild_list', (player) => {
      player.client.send('guild_list_data', {
        guilds: this.deps.social.listGuilds(),
      });
    });

    handle<{ name: string }>('guild_create', (player, payload, ctx) => {
      const res = this.deps.social.createGuild(player, String(payload?.name ?? ''));
      if (res.ok) {
        ctx.syncPlayerState(player);
        ctx.sendNotice(player, res.message);
        this.pushSocialAndGuildSnapshot(player.characterId);
      } else {
        ctx.sendError(player, res.message);
      }
    });

    handle<{ guildId: string }>('guild_join', (player, payload, ctx) => {
      const res = this.deps.social.joinGuild(
        player.characterId,
        player.faction,
        String(payload?.guildId ?? ''),
      );
      if (res.ok) {
        ctx.sendNotice(player, res.message);
        this.pushGuildToAllMembers(String(payload?.guildId ?? ''));
      } else {
        ctx.sendError(player, res.message);
      }
    });

    handle('guild_leave', (player, _p, ctx) => {
      const res = this.deps.social.leaveGuild(player.characterId);
      if (res.ok) {
        ctx.sendNotice(player, res.message);
        this.pushSocialAndGuildSnapshot(player.characterId);
        if (res.guildId) this.pushGuildToAllMembers(res.guildId);
      } else {
        ctx.sendError(player, res.message);
      }
    });

    handle<{ characterId: string }>('guild_kick', (player, payload, ctx) => {
      const targetId = String(payload?.characterId ?? '');
      const res = this.deps.social.kickMember(player.characterId, targetId);
      if (res.ok) {
        ctx.sendNotice(player, res.message);
        this.pushSocialAndGuildSnapshot(targetId);
        this.deps.chat.sendToCharacter(targetId, 'system_notice', {
          level: 'info',
          message: '你已被请离当前帮派',
        });
        if (res.guildId) this.pushGuildToAllMembers(res.guildId);
      } else {
        ctx.sendError(player, res.message);
      }
    });

    handle<{ characterId: string; rank: GuildRank }>(
      'guild_rank',
      (player, payload, ctx) => {
        const res = this.deps.social.setRank(
          player.characterId,
          String(payload?.characterId ?? ''),
          (payload?.rank as GuildRank) ?? 'member',
        );
        if (res.ok) {
          ctx.sendNotice(player, res.message);
          if (res.guildId) this.pushGuildToAllMembers(res.guildId);
        } else {
          ctx.sendError(player, res.message);
        }
      },
    );

    handle<{ notice: string }>('guild_notice', (player, payload, ctx) => {
      const res = this.deps.social.updateNotice(
        player.characterId,
        String(payload?.notice ?? ''),
      );
      if (res.ok) {
        ctx.sendNotice(player, res.message);
        if (res.guildId) this.pushGuildToAllMembers(res.guildId);
      } else {
        ctx.sendError(player, res.message);
      }
    });

    handle('guild_checkin', (player, _p, ctx) => {
      const res = this.deps.social.dailyCheckin(player);
      if (res.ok) {
        ctx.syncPlayerState(player);
        ctx.sendNotice(player, res.message);
        if (res.guildId) this.pushGuildToAllMembers(res.guildId);
      } else {
        ctx.sendError(player, res.message);
      }
    });

    // ===== 排行榜、称号图鉴与邮件系统 =====
    handle<{ category?: LeaderboardCategory; forceRefresh?: boolean }>(
      'leaderboard_get',
      (player, payload) => {
        const cat = payload?.category ?? 'level';
        const data = this.deps.endgame.getLeaderboard(cat, Boolean(payload?.forceRefresh));
        player.client.send('leaderboard_data', data);
      },
    );

    handle('title_list', (player) => {
      player.client.send('titles_data', {
        unlocked: this.deps.endgame.getUnlockedTitles(player),
        activeTitle: player.activeTitle,
      });
    });

    handle<{ title: string }>('title_equip', (player, payload, ctx) => {
      const res = this.deps.endgame.equipTitle(player, String(payload?.title ?? ''));
      if (res.ok) {
        ctx.syncPlayerState(player);
        ctx.sendNotice(player, res.message);
        player.client.send('titles_data', {
          unlocked: this.deps.endgame.getUnlockedTitles(player),
          activeTitle: player.activeTitle,
        });
      } else {
        ctx.sendError(player, res.message);
      }
    });

    handle('mail_list', (player) => {
      player.client.send('mail_list_data', {
        mails: this.deps.endgame.listMails(player.characterId),
      });
    });

    handle<{ mailId: string }>('mail_claim', (player, payload, ctx) => {
      const res = this.deps.endgame.claimMail(player, String(payload?.mailId ?? ''));
      if (res.ok) {
        ctx.syncPlayerState(player);
        ctx.sendNotice(player, res.message);
      } else {
        ctx.sendError(player, res.message);
      }
      player.client.send('mail_list_data', {
        mails: this.deps.endgame.listMails(player.characterId),
      });
    });

    handle<{ mailId: string }>('mail_delete', (player, payload, ctx) => {
      const res = this.deps.endgame.deleteClaimedMail(
        player.characterId,
        String(payload?.mailId ?? ''),
      );
      if (res.ok) ctx.sendNotice(player, res.message);
      else ctx.sendError(player, res.message);
      player.client.send('mail_list_data', {
        mails: this.deps.endgame.listMails(player.characterId),
      });
    });
  }

  private pushEndgameSnapshot(player: ServerPlayerRuntime): void {
    player.client.send('titles_data', {
      unlocked: this.deps.endgame.getUnlockedTitles(player),
      activeTitle: player.activeTitle,
    });
    player.client.send('mail_list_data', {
      mails: this.deps.endgame.listMails(player.characterId),
    });
  }

  private pushSocialAndGuildSnapshot(characterId: string): void {
    const online = this.deps.chat.getOnlineCharacterIds();
    const snap = this.deps.social.getSocialSnapshot(characterId, online);
    const guild = this.deps.social.getCharacterGuild(characterId, online);
    this.deps.chat.sendToCharacter(characterId, 'social_state', snap);
    this.deps.chat.sendToCharacter(characterId, 'guild_state', { guild });
    this.deps.chat.sendToCharacter(characterId, 'guild_list_data', {
      guilds: this.deps.social.listGuilds(),
    });
  }

  private pushGuildToAllMembers(guildId: string): void {
    const online = this.deps.chat.getOnlineCharacterIds();
    const memberIds = this.deps.social.getGuildMemberIds(guildId);
    for (const cid of memberIds) {
      if (!online.has(cid)) continue;
      const guild = this.deps.social.getCharacterGuild(cid, online);
      this.deps.chat.sendToCharacter(cid, 'guild_state', { guild });
    }
  }

  private performMapTransfer(
    player: ServerPlayerRuntime,
    targetMapId: MapId,
    paragonTier?: number,
  ): void {
    if (player.stall) {
      closeStall(this.deps.repo, player);
    }
    const dest = WORLD_MAPS[targetMapId].spawnPoint;
    const targetTier =
      targetMapId === 'paragon_realm'
        ? Math.max(1, Math.min(999, Math.floor(Number(paragonTier ?? 1))))
        : undefined;
    player.mapId = targetMapId;
    player.x = dest.x;
    player.z = dest.z;
    clearPlayerAutoHunt(player);
    if (targetMapId === 'starter_village') {
      player.pkMode = false;
    }
    persistFullPlayer(this.deps.repo, player);
    player.client.send('map_transfer', {
      mapId: targetMapId,
      x: dest.x,
      z: dest.z,
      ...(targetTier ? { paragonTier: targetTier } : {}),
    });
  }

  private handleMonsterKilled(
    monster: ServerMonsterRuntime,
    killer: ServerPlayerRuntime,
    ctx: RoomActionContext,
  ): void {
    const schema = this.state.monsters.get(monster.id);
    if (!schema) return;
    const baseTpl = MONSTER_TEMPLATES[monster.templateId];
    if (!baseTpl) return;
    const tpl =
      this.mapId === 'paragon_realm'
        ? scaleMonsterTemplateForParagonTier(baseTpl, Math.max(1, this.paragonTier))
        : baseTpl;

    let aliveCount = 0;
    for (const p of this.runtimes.values()) {
      if (!p.isDead) aliveCount++;
    }
    killMonster(monster, schema, ctx.now(), aliveCount, this.monsters);

    distributeMonsterKillRewards({
      ctx,
      repo: this.deps.repo,
      parties: this.deps.parties,
      monster,
      tpl,
      killer,
      spawnLootDrop: (drop) => this.spawnLootDrop(drop),
    });
  }

  private spawnLootDrop(params: {
    x: number;
    z: number;
    gold: number;
    itemInstance: ItemInstance | null;
    ownerIds: string[];
  }): void {
    const pos = clampToMap(this.mapId, params.x, params.z);
    const id = `loot_${crypto.randomUUID()}`;
    const now = Date.now();
    const runtime: ServerLootRuntime = {
      id,
      mapId: this.mapId,
      itemInstance: params.itemInstance,
      gold: params.gold,
      x: pos.x,
      z: pos.z,
      ownerIds: params.ownerIds,
      protectUntil: now + LOOT_PROTECT_MS,
      expiresAt: now + LOOT_EXPIRE_MS,
      isPublic: false,
    };

    const schema = new LootSchema();
    schema.id = id;
    schema.itemId = params.itemInstance?.itemId ?? '';
    schema.quantity = params.itemInstance?.quantity ?? 0;
    schema.gold = params.gold;
    schema.rarity = params.itemInstance?.rarity ?? 'common';
    schema.x = pos.x;
    schema.z = pos.z;
    schema.isPublic = false;
    schema.ownerIdsJson = JSON.stringify(params.ownerIds);

    this.loots.set(id, runtime);
    this.state.loots.set(id, schema);
    this.grid.upsert({ id, kind: 'loot', x: pos.x, z: pos.z });
    this.refreshAoiForAllClients();
  }

  private static readonly LOOT_PICKUP_RADIUS = 8.0;

  private canPlayerClaimLoot(
    player: ServerPlayerRuntime,
    loot: ServerLootRuntime,
    now: number,
  ): boolean {
    return loot.isPublic || now >= loot.protectUntil || loot.ownerIds.includes(player.characterId);
  }

  private findNearestAutoLoot(
    player: ServerPlayerRuntime,
    now: number,
    maxRadius: number,
  ): ServerLootRuntime | undefined {
    if (!player.autoSettings.autoLootEnabled) return undefined;
    const skipItemsForFullBag =
      typeof player.lastAutoLootFullAt === 'number' && now - player.lastAutoLootFullAt < 5000;
    const activeCollect = collectActiveQuestItemIds(player);
    let best: ServerLootRuntime | undefined;
    let bestDist = maxRadius;
    for (const loot of this.loots.values()) {
      if (!this.canPlayerClaimLoot(player, loot, now)) continue;
      if (loot.itemInstance) {
        if (skipItemsForFullBag) continue;
        if (
          !isAutoLootItemAllowed(
            loot.itemInstance.itemId,
            loot.itemInstance.rarity,
            player.autoSettings,
            activeCollect,
          )
        ) {
          continue;
        }
      }
      const d = distance2D(player, loot);
      if (d <= bestDist) {
        bestDist = d;
        best = loot;
      }
    }
    return best;
  }

  private pickupNearbyLoot(
    player: ServerPlayerRuntime,
    targetLootId?: string,
    radius = ZoneRoom.LOOT_PICKUP_RADIUS,
    isAutoMode = false,
  ): { ok: boolean; pickedCount: number; bagFull: boolean; message?: string } {
    const now = Date.now();
    const activeCollect = collectActiveQuestItemIds(player);
    const shouldAutoDispose = hasAnyAutoDisposeRule(player.autoSettings);
    const candidates: Array<{ loot: ServerLootRuntime; dist: number; isTarget: boolean }> = [];
    for (const loot of this.loots.values()) {
      if (
        isAutoMode &&
        loot.itemInstance &&
        !isAutoLootItemAllowed(
          loot.itemInstance.itemId,
          loot.itemInstance.rarity,
          player.autoSettings,
          activeCollect,
        )
      ) {
        continue;
      }
      const d = distance2D(player, loot);
      if (d <= radius) {
        candidates.push({
          loot,
          dist: d,
          isTarget: Boolean(targetLootId && loot.id === targetLootId),
        });
      }
    }

    if (candidates.length === 0) {
      if (targetLootId) {
        return {
          ok: false,
          pickedCount: 0,
          bagFull: false,
          message: this.loots.has(targetLootId)
            ? '距离太远，请走近再拾取'
            : '战利品已消失或已被拾取',
        };
      }
      return { ok: false, pickedCount: 0, bagFull: false, message: '附近没有可拾取的战利品' };
    }

    candidates.sort((a, b) => {
      if (a.isTarget !== b.isTarget) return a.isTarget ? -1 : 1;
      return a.dist - b.dist;
    });

    const targetCandidate = candidates.find((c) => c.isTarget);
    const anyClaimable = candidates.some((c) => this.canPlayerClaimLoot(player, c.loot, now));
    if (targetCandidate && !this.canPlayerClaimLoot(player, targetCandidate.loot, now) && !anyClaimable) {
      return { ok: false, pickedCount: 0, bagFull: false, message: '该战利品仍在归属保护期内' };
    }

    let pickedCount = 0;
    let totalGold = 0;
    let bagFull = false;
    let autoSalvagedCount = 0;
    let autoSalvagedFragments = 0;
    let autoSoldCount = 0;
    let autoSoldGold = 0;
    const itemCounts = new Map<string, number>();

    for (const { loot } of candidates) {
      if (!this.canPlayerClaimLoot(player, loot, now)) continue;
      if (loot.itemInstance) {
        const tpl = ITEM_TEMPLATES[loot.itemInstance.itemId];
        const prevQtyByUid = shouldAutoDispose
          ? new Map(player.inventory.map((it) => [it.uid, it.quantity]))
          : null;
        const added = addInventoryById(
          player,
          loot.itemInstance.itemId,
          loot.itemInstance.quantity,
          loot.itemInstance.rarity,
        );
        if (!added) {
          bagFull = true;
          continue;
        }
        const label = tpl ? tpl.name : loot.itemInstance.itemId;
        itemCounts.set(label, (itemCounts.get(label) ?? 0) + loot.itemInstance.quantity);

        if (prevQtyByUid) {
          const targets: Array<{ uid: string; maxQty?: number }> = [];
          for (const entry of player.inventory) {
            const prevQty = prevQtyByUid.get(entry.uid);
            if (prevQty === undefined) {
              targets.push({ uid: entry.uid });
            } else if (entry.quantity > prevQty) {
              targets.push({ uid: entry.uid, maxQty: entry.quantity - prevQty });
            }
          }
          for (const target of targets) {
            const disposeRes = processAutoDisposeItem({
              player,
              itemUid: target.uid,
              activeCollectItemIds: activeCollect,
              ...(target.maxQty !== undefined ? { maxQty: target.maxQty } : {}),
            });
            if (disposeRes.action === 'salvage') {
              autoSalvagedCount++;
              autoSalvagedFragments += disposeRes.fragmentsGained;
              totalGold += disposeRes.goldGained;
            } else if (disposeRes.action === 'sell') {
              autoSoldCount += Math.max(1, disposeRes.soldQty);
              autoSoldGold += disposeRes.goldGained;
              totalGold += disposeRes.goldGained;
            }
          }
        }
      }
      if (loot.gold > 0) {
        player.gold += loot.gold;
        totalGold += loot.gold;
      }

      this.loots.delete(loot.id);
      this.state.loots.delete(loot.id);
      this.grid.remove(loot.id);
      pickedCount++;
    }

    if (pickedCount > 0) {
      player.dirty = true;
      this.refreshAoiForAllClients();
      const parts: string[] = [];
      if (totalGold > 0) parts.push(`${totalGold}两碎银`);
      const entries = Array.from(itemCounts.entries());
      for (const [name, qty] of entries.slice(0, 3)) {
        parts.push(`${name}×${qty}`);
      }
      if (entries.length > 3) {
        parts.push(`等${entries.length}项物品`);
      }
      let msg = parts.length > 0 ? `拾取「${parts.join('、')}」` : `拾取 ${pickedCount} 份战利品`;
      const autoNotes: string[] = [];
      if (autoSalvagedCount > 0) {
        autoNotes.push(`自动分解${autoSalvagedCount}件${autoSalvagedFragments > 0 ? `+${autoSalvagedFragments}碎片` : ''}`);
      }
      if (autoSoldCount > 0) {
        autoNotes.push(`自动卖出${autoSoldCount}件+${autoSoldGold}两`);
      }
      if (autoNotes.length > 0) {
        msg += `（${autoNotes.join('；')}）`;
        persistFullPlayer(this.deps.repo, player);
      }
      if (bagFull) {
        msg += '（背包已满，部分物品未拾取）';
      }
      return { ok: true, pickedCount, bagFull, message: msg };
    }

    if (bagFull) {
      return { ok: false, pickedCount: 0, bagFull: true, message: '背包已满，无法拾取物品' };
    }
    return { ok: false, pickedCount: 0, bagFull: false, message: '附近没有可拾取的战利品' };
  }

  private simulationTick(deltaTimeMs: number): void {
    const t0 = performance.now();
    const dt = Math.min(0.1, deltaTimeMs / 1000);
    const now = Date.now();
    this.state.serverTime = now;

    const ctx = this.createActionContext();

    // 1. 玩家移动、打坐、自动喝药与挂机
    for (const [sessionId, player] of this.runtimes.entries()) {
      const schema = this.state.players.get(sessionId);
      if (!schema) continue;

      if (player.pendingMove && !player.isDead) {
        const { dx, dz, yaw } = player.pendingMove;
        if (Math.abs(dx) > 0.001 || Math.abs(dz) > 0.001) {
          const prevX = player.x;
          const prevZ = player.z;
          const next = resolveMapMovement(
            this.mapId,
            prevX,
            prevZ,
            prevX + dx * player.stats.moveSpeed * dt,
            prevZ + dz * player.stats.moveSpeed * dt,
          );
          const stepDist = Math.hypot(next.x - prevX, next.z - prevZ);
          if (!player.moveWindowStartAt || now - player.moveWindowStartAt >= 2000) {
            player.moveWindowStartAt = now;
            player.moveWindowDist = 0;
          }
          const nextWindowDist = (player.moveWindowDist ?? 0) + stepDist;
          const maxWindowDist = player.stats.moveSpeed * 2.25 * 2 + 4;
          if (nextWindowDist > maxWindowDist) {
            player.pendingMove = null;
            this.deps.repo.writeAuditLog(player.characterId, 'anticheat_move', {
              dist: nextWindowDist,
              limit: maxWindowDist,
            });
          } else {
            player.moveWindowDist = nextWindowDist;
            player.x = next.x;
            player.z = next.z;
            player.yaw = yaw;
            player.dirty = true;
            this.grid.upsert({
              id: player.characterId,
              kind: 'player',
              x: player.x,
              z: player.z,
            });
          }
        }
        // 保持移动意图直到客户端发送停止包或超过 180ms 未续帧，消除 20Hz tick 空洞导致的回退抖动
        if (player.pendingMove && Date.now() - player.pendingMove.updatedAt > 180) {
          player.pendingMove = null;
        }
      }

      if (player.activeCast && now >= player.activeCast.endsAt) {
        player.activeCast = null;
        const res = completeRecallSkill({
          repo: this.deps.repo,
          player,
          now,
          monsters: this.monsters.values(),
        });
        if (res.ok) {
          this.grid.upsert({
            id: player.characterId,
            kind: 'player',
            x: player.x,
            z: player.z,
          });
          ctx.syncPlayerState(player, true);
          this.refreshAoiForAllClients();
          ctx.sendNotice(player, res.message);
        } else {
          ctx.syncPlayerState(player);
          ctx.sendError(player, res.message);
        }
      }

      if (tickMeditationAndSafeRegen(player, now)) {
        ctx.syncPlayerState(player);
      }
      tickPlayerBuffsAndAuto({
        ctx,
        repo: this.deps.repo,
        monsterSchemas: this.state.monsters,
        player,
        dt,
        now,
        hooks: {
          onMonsterKilled: (m, killer) => this.handleMonsterKilled(m, killer, ctx),
        },
        autoLoot: {
          sweepInRange: () => {
            if (!player.autoSettings.autoLootEnabled) return;
            if (!this.findNearestAutoLoot(player, now, ZoneRoom.LOOT_PICKUP_RADIUS)) return;
            const res = this.pickupNearbyLoot(player, undefined, ZoneRoom.LOOT_PICKUP_RADIUS, true);
            if (res.bagFull && res.pickedCount === 0) {
              player.lastAutoLootFullAt = now;
            }
            if (res.ok) {
              ctx.syncPlayerState(player, true);
              if (res.message) ctx.sendNotice(player, res.message);
            }
          },
          findNearbyLoot: (maxRadius) => this.findNearestAutoLoot(player, now, maxRadius),
          onPlayerMoved: () => {
            this.grid.upsert({
              id: player.characterId,
              kind: 'player',
              x: player.x,
              z: player.z,
            });
          },
        },
        onOutOfSupplyRecall: () => {
          if (player.activeCast || player.isDead || player.stall) return;
          if (now < (player.recallCooldownEndsAt ?? 0)) {
            ctx.sendError(player, '补给耗尽且回城调息冷却中，已停止挂机');
            return;
          }
          player.activeCast = {
            kind: 'recall',
            label: '回城（补给耗尽）',
            startedAt: now,
            endsAt: now + RECALL_SKILL_CAST_MS,
          };
          ctx.sendNotice(player, '补给耗尽，已停止挂机并开始 5 秒安全回城');
        },
      });

      this.applyRuntimeToPlayerSchema(player, schema);
      if (player.partyId) {
        this.deps.parties.updateMemberStats(player.characterId, {
          sect: player.sect,
          level: player.level,
          paragonLevel: player.paragonLevel,
          faction: player.faction,
          mapId: player.mapId,
          hp: player.hp,
          maxHp: player.stats.maxHp,
          mp: player.mp,
          maxMp: player.stats.maxMp,
          x: Number(player.x.toFixed(1)),
          z: Number(player.z.toFixed(1)),
        });
      }
    }

    this.deps.parties.flushDirtyPartyBroadcasts(now, 1000);

    // 2. 怪物 AI 巡逻 / 追击 / 反击 / 回巢 / 刷新
    tickMonsters({
      mapId: this.mapId,
      paragonTier: this.paragonTier,
      dt,
      now,
      players: this.runtimes,
      monsters: this.monsters,
      monsterSchemas: this.state.monsters,
      grid: this.grid,
      onMonsterAttackPlayer: (monster, tpl, target) => {
        handleMonsterHitPlayer({ ctx, monster, tpl, target });
      },
    });

    // 3. 地面战利品解保与过期清理
    let lootRemoved = false;
    for (const [lootId, loot] of this.loots.entries()) {
      if (now >= loot.expiresAt) {
        this.loots.delete(lootId);
        this.state.loots.delete(lootId);
        this.grid.remove(lootId);
        lootRemoved = true;
      } else if (!loot.isPublic && now >= loot.protectUntil) {
        loot.isPublic = true;
        const schema = this.state.loots.get(lootId);
        if (schema) schema.isPublic = true;
      }
    }
    if (lootRemoved) {
      this.refreshAoiForAllClients();
    }

    // 4. 分发 120m 范围内战斗浮字与技能特效事件
    if (this.combatEventBuffer.length > 0) {
      for (const player of this.runtimes.values()) {
        let scoped: CombatEvent[] | null = null;
        for (const ev of this.combatEventBuffer) {
          if (distance2D(player, ev) <= AOI_RADIUS + 15) {
            (scoped ??= []).push(ev);
          }
        }
        if (scoped) {
          player.client.send('combat_events', { events: scoped });
        }
      }
      this.combatEventBuffer.length = 0;
    }

    // 5. 按 10 帧滑窗切片更新 StateView 120m AOI（全量成员仍 <=500ms 完成一轮，平滑消除帧尖峰）
    if (this.runtimes.size > 0) {
      const sessionIds = Array.from(this.runtimes.keys());
      const sliceSize = Math.max(4, Math.ceil(sessionIds.length / 10));
      const start = this.aoiCursor % sessionIds.length;
      const slice: string[] = [];
      for (let i = 0; i < Math.min(sliceSize, sessionIds.length); i++) {
        slice.push(sessionIds[(start + i) % sessionIds.length]);
      }
      this.aoiCursor = (start + slice.length) % sessionIds.length;
      this.refreshAoiForSessions(slice);
    }

    // 6. 分时限额异步周期落盘（单帧最多 2 名玩家脏数据写库并推送 snapshot，消除 5s 同步写库尖峰）
    let flushedCount = 0;
    for (const [sessionId, player] of this.runtimes.entries()) {
      if (!player.dirty) continue;
      const lastFlushed = this.lastFlushedAtBySession.get(sessionId) ?? 0;
      if (now - lastFlushed < 5000) continue;
      persistFullPlayer(this.deps.repo, player);
      this.sendSelfSnapshot(player);
      this.lastFlushedAtBySession.set(sessionId, now);
      flushedCount += 1;
      if (flushedCount >= 2) break;
    }

    this.deps.onRoomTickSample?.(
      this.roomId,
      this.mapId,
      this.paragonTier,
      performance.now() - t0,
      this.runtimes.size,
    );
  }

  private refreshAoiForAllClients(): void {
    if (this.runtimes.size === 0) return;
    this.refreshAoiForSessions(this.runtimes.keys());
  }

  private refreshAoiForSessions(targetSessions: Iterable<string>): void {
    const clientBySession = new Map<string, Client>();
    for (const c of this.clients) {
      clientBySession.set(c.sessionId, c);
    }

    const sessionByCharId = new Map<string, string>();
    for (const [sid, p] of this.runtimes.entries()) {
      sessionByCharId.set(p.characterId, sid);
    }

    for (const viewerSession of targetSessions) {
      const viewerRuntime = this.runtimes.get(viewerSession);
      const viewerClient = clientBySession.get(viewerSession);
      if (!viewerRuntime || !viewerClient?.view) continue;

      const nearby = this.grid.queryRadius(viewerRuntime.x, viewerRuntime.z, AOI_RADIUS);
      const nextVisibleKeys = new Set<string>();
      nextVisibleKeys.add(`p:${viewerSession}`);

      for (const entry of nearby) {
        if (entry.kind === 'player') {
          const targetSession = sessionByCharId.get(entry.id);
          if (targetSession) nextVisibleKeys.add(`p:${targetSession}`);
        } else if (entry.kind === 'monster') {
          nextVisibleKeys.add(`m:${entry.id}`);
        } else if (entry.kind === 'loot') {
          nextVisibleKeys.add(`l:${entry.id}`);
        }
      }

      const prevVisibleKeys =
        this.visibleEntitiesBySession.get(viewerSession) ?? new Set<string>();

      for (const key of nextVisibleKeys) {
        if (prevVisibleKeys.has(key)) continue;
        const schema = this.resolveSchemaByKey(key);
        if (schema) viewerClient.view.add(schema);
      }

      for (const key of prevVisibleKeys) {
        if (nextVisibleKeys.has(key)) continue;
        const schema = this.resolveSchemaByKey(key);
        if (schema) viewerClient.view.remove(schema);
      }

      this.visibleEntitiesBySession.set(viewerSession, nextVisibleKeys);
    }
  }

  private resolveSchemaByKey(key: string) {
    if (key.startsWith('p:')) {
      return this.state.players.get(key.slice(2));
    }
    if (key.startsWith('m:')) {
      return this.state.monsters.get(key.slice(2));
    }
    if (key.startsWith('l:')) {
      return this.state.loots.get(key.slice(2));
    }
    return undefined;
  }

  private detachRuntime(sessionId: string, skipAoiRefresh = false): void {
    const runtime = this.runtimes.get(sessionId);
    this.lastFlushedAtBySession.delete(sessionId);
    if (!runtime) {
      this.deps.sessions.unregister(sessionId);
      this.visibleEntitiesBySession.delete(sessionId);
      this.state.players.delete(sessionId);
      return;
    }

    if (runtime.stall) {
      closeStall(this.deps.repo, runtime);
    }
    persistFullPlayer(this.deps.repo, runtime);

    this.runtimes.delete(sessionId);
    this.visibleEntitiesBySession.delete(sessionId);
    this.state.players.delete(sessionId);
    this.deps.sessions.unregister(sessionId);

    let hasOtherRuntimeForChar = false;
    for (const other of this.runtimes.values()) {
      if (other.characterId === runtime.characterId) {
        hasOtherRuntimeForChar = true;
        break;
      }
    }
    if (!hasOtherRuntimeForChar) {
      this.grid.remove(runtime.characterId);
    }
    this.deps.chat.unregisterClient(runtime.characterId, runtime.client);
    this.deps.parties.unregisterOnlinePlayer(runtime.characterId, runtime.client);
    if (!skipAoiRefresh) {
      this.refreshAoiForAllClients();
    }
  }

  private applyRuntimeToPlayerSchema(
    player: ServerPlayerRuntime,
    schema: PlayerSchema,
  ): void {
    schema.id = player.characterId;
    schema.name = player.name;
    schema.sect = player.sect;
    schema.gender = player.gender;
    schema.faction = player.faction;
    schema.jobTier = player.jobTier;
    schema.level = player.level;
    schema.paragonLevel = player.paragonLevel;
    schema.x = player.x;
    schema.z = player.z;
    schema.yaw = player.yaw;
    schema.hp = player.hp;
    schema.maxHp = player.stats.maxHp;
    schema.mp = player.mp;
    schema.maxMp = player.stats.maxMp;
    schema.pkMode = player.pkMode;
    schema.cloakId = player.equipped.cloak?.itemId ?? '';
    schema.cloakDye = player.cloakDye;
    schema.hideCloak = player.hideCloak;
    schema.weaponItemId =
      player.equipped.weapon?.itemId ?? SECT_CONFIGS[player.sect].starterWeaponId;
    schema.weaponEnhance = player.equipped.weapon?.enhanceLevel ?? 0;
    schema.armorEnhance = Math.max(
      player.equipped.armor?.enhanceLevel ?? 0,
      player.equipped.gloves?.enhanceLevel ?? 0,
      player.equipped.boots?.enhanceLevel ?? 0,
      player.equipped.accessory?.enhanceLevel ?? 0,
    );
    schema.isQinggong = player.isQinggongActive;
    schema.isRage = player.isRageActive;
    schema.isMeditating = player.isMeditating;
    schema.isDancing = player.isDancing;
    schema.partyId = player.partyId ?? '';
    schema.activeTitle = player.activeTitle;
    schema.stallTitle = player.stall?.title ?? '';
  }

  private cancelActiveCast(
    player: ServerPlayerRuntime,
    ctx: RoomActionContext,
    reason = '回城吟唱被打断',
  ): void {
    if (!player.activeCast) return;
    player.activeCast = null;
    ctx.syncPlayerState(player);
    ctx.sendError(player, reason);
  }

  private sendSelfSnapshot(player: ServerPlayerRuntime): void {
    const now = Date.now();
    const pkCooldownRemainingMs = player.pkMode
      ? Math.max(0, PK_COOLDOWN_MS - (now - player.pkEnabledAt))
      : 0;
    const snapshot: PlayerSelfSnapshot = {
      id: player.characterId,
      name: player.name,
      sect: player.sect,
      gender: player.gender,
      faction: player.faction,
      jobTier: player.jobTier,
      level: player.level,
      exp: player.exp,
      expToNext: expToNextLevel(player.level),
      isLevelLocked: isLevelLockedByTier(player.level, player.jobTier),
      paragonLevel: player.paragonLevel,
      paragonExp: player.paragonExp,
      paragonExpToNext: expRequiredForParagon(player.paragonLevel),
      paragonPoints: player.paragonPoints,
      paragon: player.paragon,
      qigongPoints: player.qigongPoints,
      qigong: player.qigong,
      gold: player.gold,
      mapId: player.mapId,
      paragonTier: this.paragonTier,
      x: player.x,
      z: player.z,
      hp: player.hp,
      maxHp: player.stats.maxHp,
      mp: player.mp,
      maxMp: player.stats.maxMp,
      rage: player.rage,
      isRageActive: player.isRageActive,
      isQinggongActive: player.isQinggongActive,
      isMeditating: player.isMeditating,
      isDancing: player.isDancing,
      activeCast: player.activeCast
        ? {
            kind: player.activeCast.kind,
            label: player.activeCast.label,
            startedAt: player.activeCast.startedAt,
            endsAt: player.activeCast.endsAt,
          }
        : null,
      recallCooldownEndsAt: player.recallCooldownEndsAt ?? 0,
      combatEndsAt:
        (player.lastCombatAt ?? 0) > 0
          ? (player.lastCombatAt ?? 0) + OUT_OF_COMBAT_DELAY_MS
          : 0,
      pkMode: player.pkMode,
      pkCooldownRemainingMs,
      cloakDye: player.cloakDye,
      hideCloak: player.hideCloak,
      cosmeticOverrides: player.cosmeticOverrides,
      activeTitle: player.activeTitle,
      equipped: player.equipped,
      inventory: player.inventory,
      quests: player.quests,
      cooldowns: player.cooldowns,
      stats: player.stats,
      shieldHp: player.shieldEndsAt > now ? player.shieldHp : 0,
      hotbar: player.hotbar,
      autoSettings: player.autoSettings,
      autoTargetMonsterId: player.autoTargetMonsterId,
      party: this.deps.parties.getPartyDTOForCharacter(player.characterId),
      stall: buildStallSnapshot(player),
    };
    player.client.send('player_self', snapshot);
  }
}
